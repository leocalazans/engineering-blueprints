import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "@blueprints/kernel/errors";

import { loadConfig, parseAppKeys } from "../src/config.ts";
import {
  byokPreset,
  ollamaPreset,
  openRouterFreePreset,
} from "../src/presets.ts";
import type {
  ProviderAdapter,
  ProviderRequest,
} from "../src/providers/types.ts";
import { CHAT_BODY, postJson, startGateway, testConfig } from "./harness.ts";

const KEYS = JSON.stringify([
  {
    key: "dev_app_key_change_me_0001",
    app_id: "web",
    tenant_id: "tenant_dev",
    scopes: ["chat", "usage:read", "embeddings"],
    budget_usd: 0,
  },
]);

test("preset openrouter-free: só modelo gratuito (router), sem rota de embedding inventada", () => {
  const preset = openRouterFreePreset("sk-or-teste");
  assert.equal(
    preset.providers["openrouter"]?.base_url,
    "https://openrouter.ai/api/v1",
  );
  for (const chain of Object.values(preset.routes)) {
    for (const route of chain) assert.equal(route.model, "openrouter/free");
  }
  assert.deepEqual(preset.embedding_routes, []);
});

test("preset ollama: local sem chave, chat + embeddings na mesma máquina", () => {
  const preset = ollamaPreset();
  assert.equal(
    preset.providers["ollama"]?.base_url,
    "http://127.0.0.1:11434/v1",
  );
  assert.equal(preset.providers["ollama"]?.api_key, "");
  assert.equal(preset.routes["chat"]?.[0]?.model, "qwen2.5:7b");
  assert.equal(preset.embedding_routes[0]?.model, "nomic-embed-text");
});

test("preset byok: endpoint e modelo de quem opera", () => {
  const preset = byokPreset({
    base_url: "https://api.exemplo.com/v1",
    api_key: "sk-teste",
    model: "modelo-x",
    embedding_model: "embed-x",
  });
  assert.equal(
    preset.providers["byok"]?.base_url,
    "https://api.exemplo.com/v1",
  );
  assert.equal(preset.routes["chat"]?.[0]?.provider, "byok");
  assert.equal(preset.embedding_routes[0]?.model, "embed-x");
});

test("config: PROVIDER_PRESET=ollama sobe sem nenhuma chave de provider", () => {
  const config = loadConfig({ GATEWAY_KEYS: KEYS, PROVIDER_PRESET: "ollama" });
  assert.deepEqual(Object.keys(config.providers), ["ollama"]);
  assert.equal(config.routes["chat"]?.[0]?.provider, "ollama");
  assert.equal(config.embedding_routes?.[0]?.provider, "ollama");
  assert.equal(config.ledger_path, "data/usage-ledger.sqlite");
  assert.equal(config.rate_limit?.max_requests, 120);
  assert.equal(config.retry?.max_attempts, 3);
});

test("config: openrouter-free sem chave reprova no boot dizendo o que falta", () => {
  assert.throws(
    () =>
      loadConfig({ GATEWAY_KEYS: KEYS, PROVIDER_PRESET: "openrouter-free" }),
    /OPENROUTER_API_KEY/,
  );
  const config = loadConfig({
    GATEWAY_KEYS: KEYS,
    PROVIDER_PRESET: "openrouter-free",
    OPENROUTER_API_KEY: "sk-or-teste",
    FAKE_EMBEDDINGS: "1",
  });
  assert.equal(config.routes["chat"]?.[0]?.model, "openrouter/free");
  // Fake explícito vira a rota de embeddings (último recurso, custo zero em dev).
  assert.deepEqual(config.embedding_routes, [
    { provider: "fake", model: "fake-hash-384" },
  ]);
  assert.equal(config.fake_embeddings, true);
});

test("config: byok incompleto reprova no boot; completo monta provider e rotas", () => {
  assert.throws(
    () =>
      loadConfig({
        GATEWAY_KEYS: KEYS,
        PROVIDER_PRESET: "byok",
        BYOK_MODEL: "m",
      }),
    /BYOK_BASE_URL, BYOK_API_KEY/,
  );
  const config = loadConfig({
    GATEWAY_KEYS: KEYS,
    PROVIDER_PRESET: "byok",
    BYOK_BASE_URL: "https://api.exemplo.com/v1",
    BYOK_API_KEY: "sk-teste",
    BYOK_MODEL: "modelo-x",
  });
  assert.equal(
    config.providers["byok"]?.base_url,
    "https://api.exemplo.com/v1",
  );
  assert.equal(config.routes["chat"]?.[0]?.model, "modelo-x");
});

test("config: ROUTES explícito vence o preset; env de ledger/rate/retry é lida", () => {
  const config = loadConfig({
    GATEWAY_KEYS: KEYS,
    PROVIDER_PRESET: "ollama",
    ROUTES: '{"chat":[{"provider":"ollama","model":"llama3.1:8b"}]}',
    LEDGER_PATH: ":memory:",
    RATE_LIMIT_MAX_REQUESTS: "10",
    RATE_LIMIT_WINDOW_MS: "30000",
    RETRY_MAX_ATTEMPTS: "5",
  });
  assert.equal(config.routes["chat"]?.[0]?.model, "llama3.1:8b");
  assert.equal(config.ledger_path, ":memory:");
  assert.deepEqual(config.rate_limit, { max_requests: 10, window_ms: 30_000 });
  assert.equal(config.retry?.max_attempts, 5);
});

test("config: provider_keys (BYOK por tenant) e rate_limit por chave são validados", () => {
  const keys = parseAppKeys(
    JSON.stringify([
      {
        key: "dev_app_key_change_me_0001",
        app_id: "web",
        tenant_id: "tenant_dev",
        scopes: ["chat"],
        budget_usd: 5,
        provider_keys: { openrouter: "sk-or-do-tenant" },
        rate_limit: { max_requests: 5, window_ms: 60_000 },
      },
    ]),
  );
  assert.equal(keys[0]?.provider_keys?.["openrouter"], "sk-or-do-tenant");
  assert.equal(keys[0]?.rate_limit?.max_requests, 5);

  assert.throws(
    () =>
      parseAppKeys(
        JSON.stringify([
          {
            key: "dev_app_key_change_me_0001",
            app_id: "web",
            tenant_id: "t",
            scopes: ["chat"],
            budget_usd: 5,
            provider_keys: { openrouter: "" },
          },
        ]),
      ),
    /provider_keys/,
  );
});

test("http: BYOK por tenant chega ao provider e nunca vaza em erro", async () => {
  const seen: (string | undefined)[] = [];
  const adapter: ProviderAdapter = {
    id: "openrouter",
    supports_streaming: true,
    async chat(request: ProviderRequest) {
      seen.push(request.api_key);
      throw new AppError("bad_request", "provider rejeitou", {
        publicMessage: "Requisição inválida para o modelo selecionado.",
      });
    },
    async *stream() {
      yield { type: "done", id: "x", model: "m" };
    },
  };
  const cfg = testConfig({
    keys: [
      {
        key: "app_key_byok_tenant_00001",
        app_id: "web",
        tenant_id: "tenant_byok",
        scopes: ["chat"],
        budget_usd: 0,
        provider_keys: { openrouter: "sk-or-segredo-do-tenant" },
      },
    ],
  });
  const harness = await startGateway([adapter], { cfg });
  try {
    const response = await postJson(
      harness.url,
      "/v1/chat",
      "app_key_byok_tenant_00001",
      CHAT_BODY,
    );
    const text = await response.text();
    assert.equal(response.status, 400);
    assert.deepEqual(seen, ["sk-or-segredo-do-tenant"]);
    assert.ok(
      !text.includes("sk-or-segredo-do-tenant"),
      "segredo BYOK vazou na resposta de erro",
    );
  } finally {
    await harness.close();
  }
});
