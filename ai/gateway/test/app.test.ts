import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

import type { StreamEvent } from "@blueprints/ai-sdk/types";
import { silentLogger } from "@blueprints/kernel/logger";

import { createGateway } from "../src/app.ts";
import type { GatewayConfig } from "../src/config.ts";
import type { ProviderAdapter } from "../src/providers/types.ts";
import { createMemoryLedger } from "../src/usage.ts";
import type { MemoryLedger } from "../src/usage.ts";

const DAY = new Date("2026-11-30T12:00:00.000Z");

function config(overrides: Partial<GatewayConfig> = {}): GatewayConfig {
  return {
    port: 0,
    host: "127.0.0.1",
    log_level: "error",
    request_timeout_ms: 5_000,
    service_version: "0.1.0",
    keys: [
      {
        key: "app_key_with_scope_0001",
        app_id: "web",
        tenant_id: "tenant_a",
        scopes: ["chat", "usage:read"],
        budget_usd: 0,
      },
      {
        key: "app_key_without_usage_scope",
        app_id: "web",
        tenant_id: "tenant_a",
        scopes: ["chat"],
        budget_usd: 0,
      },
      {
        key: "app_key_with_budget_00001",
        app_id: "web",
        tenant_id: "tenant_b",
        scopes: ["chat"],
        budget_usd: 0.01,
      },
      {
        key: "app_key_local_only_000001",
        app_id: "mobile",
        tenant_id: "tenant_c",
        scopes: ["chat"],
        budget_usd: 0,
        providers: ["local"],
      },
    ],
    routes: {
      chat: [
        { provider: "openrouter", model: "deepseek/deepseek-chat-v3" },
        { provider: "local", model: "qwen2.5:7b-instruct" },
      ],
      classify: [{ provider: "local", model: "qwen2.5:7b-instruct" }],
    },
    providers: {},
    ...overrides,
  };
}

interface Harness {
  readonly url: string;
  readonly ledger: MemoryLedger;
  readonly calls: { provider: string; model: string }[];
  close(): Promise<void>;
}

function okAdapter(
  id: string,
  calls: Harness["calls"],
  costUsd = 0.001,
): ProviderAdapter {
  return {
    id,
    supports_streaming: true,
    async chat(request) {
      calls.push({ provider: id, model: request.model });
      return {
        model: request.model,
        message: {
          role: "assistant",
          content: [{ type: "text", text: `resposta de ${id}` }],
        },
        finish_reason: "stop",
        usage: { input_tokens: 10, output_tokens: 5, cost_usd: costUsd },
        latency_ms: 3,
      };
    },
    async *stream(request) {
      calls.push({ provider: id, model: request.model });
      await Promise.resolve();
      yield { type: "delta", text: `resposta de ${id}` } satisfies StreamEvent;
      yield {
        type: "usage",
        usage: { input_tokens: 10, output_tokens: 5, cost_usd: costUsd },
      } satisfies StreamEvent;
      yield {
        type: "done",
        id: "chatcmpl_fake",
        model: request.model,
      } satisfies StreamEvent;
    },
  };
}

function failingAdapter(
  id: string,
  code: "rate_limited" | "upstream_error",
): ProviderAdapter {
  const adapter: ProviderAdapter = {
    id,
    supports_streaming: true,
    async chat() {
      const { AppError } = await import("@blueprints/kernel/errors");
      throw new AppError(code, `falha simulada em ${id}`);
    },
    async *stream() {
      const { AppError } = await import("@blueprints/kernel/errors");
      throw new AppError(code, `falha simulada em ${id}`);
      // Nunca alcançado: o throw acima interrompe o generator.
      yield { type: "done", id: "x", model: "x" } satisfies StreamEvent;
    },
  };
  return adapter;
}

async function start(
  adapters: readonly ProviderAdapter[],
  options: { readonly cfg?: GatewayConfig; readonly spent?: number } = {},
): Promise<Harness> {
  const calls: Harness["calls"] = [];
  const ledger = createMemoryLedger(() => DAY);
  const cfg = options.cfg ?? config();

  if (options.spent !== undefined) {
    ledger.record({
      at: DAY.toISOString(),
      tenant_id: "tenant_b",
      app_id: "web",
      task: "chat",
      provider: "openrouter",
      model: "deepseek/deepseek-chat-v3",
      input_tokens: 1000,
      output_tokens: 500,
      cost_usd: options.spent,
    });
  }

  const providers = new Map<string, ProviderAdapter>();
  for (const adapter of adapters) {
    // Envolve para registrar chamadas sem perder o adapter real.
    providers.set(adapter.id, {
      id: adapter.id,
      supports_streaming: adapter.supports_streaming,
      chat: (request) => {
        if (!calls.some((call) => call.provider === adapter.id))
          calls.push({ provider: adapter.id, model: request.model });
        return adapter.chat(request);
      },
      stream: (request) => adapter.stream(request),
    });
  }

  const handler = createGateway({
    config: cfg,
    providers,
    ledger,
    logger: silentLogger(),
    now: () => DAY,
  });
  const server = createServer((req, res) => void handler(req, res));

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    ledger,
    calls,
    async close() {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

function body(
  messages: readonly unknown[] = [
    { role: "user", content: [{ type: "text", text: "oi" }] },
  ],
) {
  return { model: "auto", messages, stream: false };
}

async function post(
  url: string,
  key: string | null,
  payload: unknown,
): Promise<Response> {
  return fetch(`${url}/v1/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(key === null ? {} : { authorization: `Bearer ${key}` }),
    },
    body: JSON.stringify(payload),
  });
}

test("http: sem Authorization é 401 com o envelope canônico do kernel", async () => {
  const harness = await start([okAdapter("openrouter", [])]);
  try {
    const response = await post(harness.url, null, body());
    const payload = (await response.json()) as {
      error: { code: string; request_id: string };
      meta: { service: string };
    };

    assert.equal(response.status, 401);
    assert.equal(payload.error.code, "unauthorized");
    assert.equal(payload.meta.service, "ai-gateway");
    assert.match(payload.error.request_id, /^req_/);
  } finally {
    await harness.close();
  }
});

test("http: chave inválida é 401 e não chama provider", async () => {
  const harness = await start([okAdapter("openrouter", [])]);
  try {
    const response = await post(
      harness.url,
      "chave-errada-mas-com-16-chars",
      body(),
    );

    assert.equal(response.status, 401);
    assert.equal(harness.calls.length, 0);
  } finally {
    await harness.close();
  }
});

test("http: chat feliz devolve provider, usage e contabiliza custo do tenant", async () => {
  const harness = await start([okAdapter("openrouter", [])]);
  try {
    const response = await post(harness.url, "app_key_with_scope_0001", body());
    const payload = (await response.json()) as {
      provider: string;
      message: { content: { type: string; text?: string }[] };
      usage: { cost_usd: number };
      request_id: string;
    };

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-provider"), "openrouter");
    assert.equal(payload.provider, "openrouter");
    assert.equal(payload.message.content[0]?.text, "resposta de openrouter");
    assert.equal(payload.usage.cost_usd, 0.001);
    assert.equal(harness.ledger.spent("tenant_a", DAY), 0.001);
  } finally {
    await harness.close();
  }
});

test("http: fallback só troca de provider em rate_limited/upstream_error", async () => {
  const calls: Harness["calls"] = [];
  const harness = await start([
    failingAdapter("openrouter", "rate_limited"),
    okAdapter("local", calls),
  ]);
  try {
    const response = await post(harness.url, "app_key_with_scope_0001", body());

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-provider"), "local");
    assert.equal(
      ((await response.json()) as { provider: string }).provider,
      "local",
    );
  } finally {
    await harness.close();
  }
});

test("http: 400 do cliente não faz fallback (falharia igual em todo provider)", async () => {
  const harness = await start([
    failingAdapter("openrouter", "upstream_error"),
    okAdapter("local", []),
  ]);
  try {
    const response = await post(harness.url, "app_key_with_scope_0001", {
      model: "auto",
      messages: [],
    });

    assert.equal(response.status, 422);
    assert.equal(
      ((await response.json()) as { error: { code: string } }).error.code,
      "validation_failed",
    );
  } finally {
    await harness.close();
  }
});

test("http: orçamento estourado é 402 antes de chamar o provider", async () => {
  const harness = await start([okAdapter("openrouter", [])], { spent: 0.5 });
  try {
    const response = await post(
      harness.url,
      "app_key_with_budget_00001",
      body(),
    );
    const payload = (await response.json()) as {
      error: { code: string; message: string };
    };

    assert.equal(response.status, 402);
    assert.equal(payload.error.code, "quota_exceeded");
    // Mensagem pública não expõe valores internos de gasto/teto.
    assert.equal(
      payload.error.message,
      "Limite de uso de IA atingido para este período.",
    );
    assert.equal(harness.calls.length, 0);
  } finally {
    await harness.close();
  }
});

test("http: allowlist de provider da chave é respeitada (403, não 500)", async () => {
  const harness = await start([
    okAdapter("openrouter", []),
    okAdapter("local", []),
  ]);
  try {
    const response = await post(harness.url, "app_key_local_only_000001", {
      ...body(),
      model: "openrouter:deepseek/deepseek-chat-v3",
    });

    assert.equal(response.status, 403);
    assert.equal(
      ((await response.json()) as { error: { code: string } }).error.code,
      "forbidden",
    );
  } finally {
    await harness.close();
  }
});

test("http: streaming responde SSE com delta, usage, done e [DONE] final", async () => {
  const harness = await start([okAdapter("openrouter", [])]);
  try {
    const response = await post(harness.url, "app_key_with_scope_0001", {
      ...body(),
      stream: true,
    });
    const text = await response.text();
    const events = text
      .split("\n\n")
      .filter((frame) => frame.startsWith("data: "))
      .map((frame) => frame.slice(6))
      .filter((data) => data !== "[DONE]")
      .map((data) => JSON.parse(data) as StreamEvent);

    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("content-type"),
      "text/event-stream; charset=utf-8",
    );
    assert.deepEqual(
      events.map((event) => event.type),
      ["delta", "usage", "done"],
    );
    assert.ok(text.trimEnd().endsWith("data: [DONE]"));
    assert.equal(harness.ledger.spent("tenant_a", DAY), 0.001);
  } finally {
    await harness.close();
  }
});

test("http: stream faz fallback quando o provider falha antes do primeiro byte", async () => {
  const harness = await start([
    failingAdapter("openrouter", "upstream_error"),
    okAdapter("local", []),
  ]);
  try {
    const response = await post(harness.url, "app_key_with_scope_0001", {
      ...body(),
      stream: true,
    });
    const text = await response.text();

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-provider"), "local");
    assert.match(text, /resposta de local/);
  } finally {
    await harness.close();
  }
});

test("http: /v1/models lista rotas com provider:model e marca as configuradas", async () => {
  const harness = await start([okAdapter("local", [])]);
  try {
    const response = await fetch(`${harness.url}/v1/models`, {
      headers: { authorization: "Bearer app_key_with_scope_0001" },
    });
    const payload = (await response.json()) as {
      data: { id: string; tasks: string[]; configured: boolean }[];
    };

    const local = payload.data.find(
      (item) => item.id === "local:qwen2.5:7b-instruct",
    );
    assert.ok(local !== undefined);
    assert.deepEqual(local.tasks, ["chat", "classify"]);
    assert.equal(local.configured, true);

    const openrouter = payload.data.find((item) =>
      item.id.startsWith("openrouter:"),
    );
    assert.equal(openrouter?.configured, false);
  } finally {
    await harness.close();
  }
});

test("http: /v1/usage exige o scope usage:read", async () => {
  const harness = await start([okAdapter("openrouter", [])]);
  try {
    const denied = await fetch(`${harness.url}/v1/usage`, {
      headers: { authorization: "Bearer app_key_without_usage_scope" },
    });
    assert.equal(denied.status, 403);

    const allowed = await fetch(`${harness.url}/v1/usage`, {
      headers: { authorization: "Bearer app_key_with_scope_0001" },
    });
    assert.equal(allowed.status, 200);
    const payload = (await allowed.json()) as {
      object: string;
      tenant_id: string;
      period: string;
    };
    assert.equal(payload.object, "usage");
    assert.equal(payload.tenant_id, "tenant_a");
    assert.equal(payload.period, "2026-11");
  } finally {
    await harness.close();
  }
});

test("http: rastreia request_id do cliente e propaga no erro", async () => {
  const harness = await start([okAdapter("openrouter", [])]);
  try {
    const response = await fetch(`${harness.url}/v1/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-request-id": "req_do_cliente_123",
      },
      body: JSON.stringify(body()),
    });
    const payload = (await response.json()) as {
      error: { request_id: string };
    };

    assert.equal(response.status, 401);
    assert.equal(payload.error.request_id, "req_do_cliente_123");
  } finally {
    await harness.close();
  }
});

test("http: método errado em rota conhecida é 405 com Allow", async () => {
  const harness = await start([okAdapter("openrouter", [])]);
  try {
    const response = await fetch(`${harness.url}/v1/chat`);

    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "POST");
  } finally {
    await harness.close();
  }
});

test("http: healthz é liveness; readyz reprova sem provider configurado", async () => {
  const harness = await start([]);
  try {
    const live = await fetch(`${harness.url}/healthz`);
    assert.equal(live.status, 200);
    assert.equal(((await live.json()) as { status: string }).status, "ok");

    const ready = await fetch(`${harness.url}/readyz`);
    assert.equal(ready.status, 503);
  } finally {
    await harness.close();
  }
});

test("http: rota desconhecida é 404 no envelope padrão", async () => {
  const harness = await start([okAdapter("openrouter", [])]);
  try {
    const response = await fetch(`${harness.url}/v2/chat`);
    const payload = (await response.json()) as { error: { code: string } };

    assert.equal(response.status, 404);
    assert.equal(payload.error.code, "not_found");
  } finally {
    await harness.close();
  }
});

test("http: 405 usa code method_not_allowed (code e status concordam)", async () => {
  const harness = await start([okAdapter("openrouter", [])]);
  try {
    const response = await fetch(`${harness.url}/v1/chat`);
    const payload = (await response.json()) as { error: { code: string } };
    assert.equal(response.status, 405);
    assert.equal(payload.error.code, "method_not_allowed");
  } finally {
    await harness.close();
  }
});

test("http: readyz reporta uptime real do processo do gateway", async () => {
  const harness = await start([okAdapter("openrouter", [])]);
  try {
    await new Promise((resolve) => setTimeout(resolve, 600));
    const ready = await fetch(`${harness.url}/readyz`);
    const payload = (await ready.json()) as {
      status: string;
      uptime_s: number;
    };
    assert.equal(payload.status, "ok");
    assert.ok(payload.uptime_s >= 1, `uptime_s=${payload.uptime_s}`);
  } finally {
    await harness.close();
  }
});

test("http: stream com usage repetido contabiliza uma vez só", async () => {
  const adapter: ProviderAdapter = {
    id: "openrouter",
    supports_streaming: true,
    async chat() {
      throw new Error("não usado");
    },
    async *stream(request) {
      yield { type: "delta", text: "oi" } satisfies StreamEvent;
      yield {
        type: "usage",
        usage: { input_tokens: 10, output_tokens: 5, cost_usd: 0.001 },
      } satisfies StreamEvent;
      yield {
        type: "usage",
        usage: { input_tokens: 10, output_tokens: 5, cost_usd: 0.001 },
      } satisfies StreamEvent;
      yield {
        type: "done",
        id: "x",
        model: request.model,
      } satisfies StreamEvent;
    },
  };
  const harness = await start([adapter]);
  try {
    const response = await post(harness.url, "app_key_with_scope_0001", {
      ...body(),
      stream: true,
    });
    await response.text();
    assert.equal(harness.ledger.spent("tenant_a", DAY), 0.001);
  } finally {
    await harness.close();
  }
});

test("http: erro como primeiro evento do stream preserva o code do provider", async () => {
  const adapter: ProviderAdapter = {
    id: "openrouter",
    supports_streaming: true,
    async chat() {
      throw new Error("não usado");
    },
    async *stream() {
      yield {
        type: "error",
        code: "rate_limited",
        message: "sem cota",
      } satisfies StreamEvent;
    },
  };
  // Só openrouter na rota: sem fallback, o cliente deve ver rate_limited (retryable).
  const cfg = config({
    routes: { chat: [{ provider: "openrouter", model: "m" }] },
  });
  const harness = await start([adapter], { cfg });
  try {
    const response = await post(harness.url, "app_key_with_scope_0001", {
      ...body(),
      stream: true,
    });
    const payload = (await response.json()) as {
      error: { code: string; retryable: boolean };
    };
    assert.equal(response.status, 429);
    assert.equal(payload.error.code, "rate_limited");
    assert.equal(payload.error.retryable, true);
  } finally {
    await harness.close();
  }
});

test("http: request_id do corpo é devolvido quando não há header", async () => {
  const harness = await start([okAdapter("openrouter", [])]);
  try {
    const response = await post(harness.url, "app_key_with_scope_0001", {
      ...body(),
      request_id: "req_do_corpo_1",
    });
    const payload = (await response.json()) as { request_id: string };
    assert.equal(payload.request_id, "req_do_corpo_1");
    assert.equal(response.headers.get("x-request-id"), "req_do_corpo_1");
  } finally {
    await harness.close();
  }
});
