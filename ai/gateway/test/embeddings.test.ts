import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "@blueprints/kernel/errors";

import { createFakeLocalProvider } from "../src/providers/fake-local.ts";
import { createOpenAiCompatibleProvider } from "../src/providers/openai-compatible.ts";
import type { ProviderAdapter } from "../src/providers/types.ts";
import {
  DAY,
  memoryLedgerOf,
  postJson,
  startGateway,
  testConfig,
} from "./harness.ts";

function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += (a[i] ?? 0) * (b[i] ?? 0);
  return dot;
}

test("embeddings fake: determinístico, normalizado e vizinhança por palavras", async () => {
  const provider = createFakeLocalProvider();
  const result = await provider.embed?.({
    model: "fake-hash-384",
    input: [
      "oficina troca de óleo",
      "oficina troca de óleo",
      "receita de bolo de cenoura",
    ],
  });
  assert.ok(result !== undefined);
  const [a, b, c] = result.embeddings as [number[], number[], number[]];
  assert.equal(a.length, 384);
  assert.deepEqual(a, b);
  assert.ok(Math.abs(cosine(a, a) - 1) < 1e-9);
  assert.ok(cosine(a, c) < cosine(a, b));
  assert.equal(result.usage.cost_usd, 0);
});

test("http: POST /v1/embeddings com provider fake contabiliza no ledger (task embed)", async () => {
  const cfg = testConfig({
    embedding_routes: [{ provider: "fake", model: "fake-hash-384" }],
  });
  const harness = await startGateway([createFakeLocalProvider()], { cfg });
  try {
    const response = await postJson(
      harness.url,
      "/v1/embeddings",
      "app_key_with_scope_0001",
      {
        model: "auto",
        input: ["primeiro texto", "segundo texto"],
      },
    );
    const payload = (await response.json()) as {
      object: string;
      provider: string;
      data: { index: number; embedding: number[] }[];
      usage: { cost_usd: number };
      request_id: string;
    };
    assert.equal(response.status, 200);
    assert.equal(payload.object, "list");
    assert.equal(payload.provider, "fake");
    assert.equal(payload.data.length, 2);
    assert.equal(payload.data[0]?.index, 0);
    assert.equal(payload.data[0]?.embedding.length, 384);
    assert.equal(payload.usage.cost_usd, 0);

    const entries = memoryLedgerOf(harness).entries;
    assert.equal(entries.length, 1);
    assert.equal(entries[0]?.task, "embed");
    assert.equal(entries[0]?.provider, "fake");
    assert.equal(
      harness.ledger.summary("tenant_a", DAY).by_task["embed"]?.requests,
      1,
    );
  } finally {
    await harness.close();
  }
});

test("http: embeddings explícito provider:model e dimensions repassados", async () => {
  const cfg = testConfig({ embedding_routes: [] });
  const harness = await startGateway([createFakeLocalProvider()], { cfg });
  try {
    const response = await postJson(
      harness.url,
      "/v1/embeddings",
      "app_key_with_scope_0001",
      {
        model: "fake:fake-hash-384",
        input: "texto único",
        dimensions: 64,
      },
    );
    const payload = (await response.json()) as {
      data: { embedding: number[] }[];
    };
    assert.equal(response.status, 200);
    assert.equal(payload.data[0]?.embedding.length, 64);
  } finally {
    await harness.close();
  }
});

test("http: embeddings sem provider configurado é 502 no envelope, não 500", async () => {
  const cfg = testConfig({ embedding_routes: [] });
  const harness = await startGateway([], { cfg });
  try {
    const response = await postJson(
      harness.url,
      "/v1/embeddings",
      "app_key_with_scope_0001",
      {
        model: "auto",
        input: "oi",
      },
    );
    const payload = (await response.json()) as { error: { code: string } };
    assert.equal(response.status, 502);
    assert.equal(payload.error.code, "upstream_error");
  } finally {
    await harness.close();
  }
});

test("http: embeddings valida input e exige scope chat/embeddings", async () => {
  const cfg = testConfig({
    embedding_routes: [{ provider: "fake", model: "fake-hash-384" }],
    keys: [
      {
        key: "app_key_sem_scope_000001",
        app_id: "web",
        tenant_id: "tenant_a",
        scopes: ["usage:read"],
        budget_usd: 0,
      },
      {
        key: "app_key_with_scope_0001",
        app_id: "web",
        tenant_id: "tenant_a",
        scopes: ["chat"],
        budget_usd: 0,
      },
    ],
  });
  const harness = await startGateway([createFakeLocalProvider()], { cfg });
  try {
    const denied = await postJson(
      harness.url,
      "/v1/embeddings",
      "app_key_sem_scope_000001",
      {
        model: "auto",
        input: "oi",
      },
    );
    assert.equal(denied.status, 403);
    await denied.text();

    const invalid = await postJson(
      harness.url,
      "/v1/embeddings",
      "app_key_with_scope_0001",
      {
        model: "auto",
        input: [],
      },
    );
    assert.equal(invalid.status, 422);
    const payload = (await invalid.json()) as {
      error: { code: string; details: { field: string }[] };
    };
    assert.equal(payload.error.code, "validation_failed");
    assert.equal(payload.error.details[0]?.field, "input");
  } finally {
    await harness.close();
  }
});

test("http: embeddings faz retry/fallback e cobra uma vez", async () => {
  let calls = 0;
  const flaky: ProviderAdapter = {
    id: "openrouter",
    supports_streaming: false,
    async chat() {
      throw new Error("não usado");
    },
    async *stream() {
      yield { type: "done", id: "x", model: "m" };
    },
    async embed() {
      calls += 1;
      throw new AppError("upstream_error", "provider fora do ar");
    },
  };
  const cfg = testConfig({
    embedding_routes: [
      { provider: "openrouter", model: "openai/text-embedding-3-small" },
      { provider: "fake", model: "fake-hash-384" },
    ],
    retry: { max_attempts: 2, base_delay_ms: 1, max_delay_ms: 2 },
  });
  const harness = await startGateway([flaky, createFakeLocalProvider()], {
    cfg,
  });
  try {
    const response = await postJson(
      harness.url,
      "/v1/embeddings",
      "app_key_with_scope_0001",
      {
        model: "auto",
        input: "texto",
      },
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-provider"), "fake");
    await response.text();
    assert.equal(calls, 2);
    assert.equal(memoryLedgerOf(harness).entries.length, 1);
  } finally {
    await harness.close();
  }
});

test("provider: embed OpenAI-compatible ordena por index, mapeia usage e usa BYOK", async () => {
  let seenAuth: string | null = null;
  let seenUrl = "";
  const provider = createOpenAiCompatibleProvider({
    id: "openrouter",
    base_url: "https://provider.example/v1",
    api_key: "chave-do-operador",
    fetch: (async (url: string, init: RequestInit) => {
      seenUrl = url;
      seenAuth = new Headers(init.headers).get("authorization");
      return new Response(
        JSON.stringify({
          model: "text-embedding-3-small",
          data: [
            { index: 1, embedding: [0, 1] },
            { index: 0, embedding: [1, 0] },
          ],
          usage: { prompt_tokens: 7, total_tokens: 7, cost: 0.00001 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch,
  });

  const result = await provider.embed?.({
    model: "openai/text-embedding-3-small",
    input: ["a", "b"],
    api_key: "chave-byok-do-tenant",
  });
  assert.equal(seenUrl, "https://provider.example/v1/embeddings");
  assert.equal(seenAuth, "Bearer chave-byok-do-tenant");
  assert.deepEqual(result?.embeddings, [
    [1, 0],
    [0, 1],
  ]);
  assert.equal(result?.usage.input_tokens, 7);
  assert.equal(result?.usage.cost_usd, 0.00001);
});
