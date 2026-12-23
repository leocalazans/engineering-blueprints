import assert from "node:assert/strict";
import test from "node:test";

import type { StreamEvent } from "@blueprints/ai-sdk/types";

import type { ProviderAdapter } from "../src/providers/types.ts";
import { createRateLimiter } from "../src/rate-limit.ts";
import { CHAT_BODY, postJson, startGateway, testConfig } from "./harness.ts";

function okAdapter(id: string): ProviderAdapter {
  return {
    id,
    supports_streaming: true,
    async chat(request) {
      return {
        model: request.model,
        message: { role: "assistant", content: [{ type: "text", text: "ok" }] },
        finish_reason: "stop",
        usage: { input_tokens: 1, output_tokens: 1, cost_usd: 0 },
        latency_ms: 1,
      };
    },
    async *stream(request) {
      yield { type: "delta", text: "ok" } satisfies StreamEvent;
      yield {
        type: "done",
        id: "x",
        model: request.model,
      } satisfies StreamEvent;
    },
  };
}

test("rate-limit: janela fixa bloqueia, informa retry-after e libera na virada", () => {
  let now = 1_000_000;
  const limiter = createRateLimiter(
    { max_requests: 2, window_ms: 60_000 },
    () => now,
  );

  assert.equal(limiter.check("tenant_a").remaining, 1);
  assert.equal(limiter.check("tenant_a").remaining, 0);
  const blocked = limiter.check("tenant_a");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retry_after_s, 60);
  // Outro tenant não paga pela rajada do vizinho.
  assert.equal(limiter.check("tenant_b").allowed, true);

  now += 59_000;
  assert.equal(limiter.check("tenant_a").retry_after_s, 1);
  now += 1_000;
  assert.equal(limiter.check("tenant_a").allowed, true);
});

test("rate-limit: max_requests 0 desliga; override por chave não mistura janelas", () => {
  const limiter = createRateLimiter(
    { max_requests: 1, window_ms: 60_000 },
    () => 0,
  );
  assert.equal(
    limiter.check("t", { max_requests: 0, window_ms: 60_000 }).allowed,
    true,
  );
  assert.equal(
    limiter.check("t", { max_requests: 0, window_ms: 60_000 }).allowed,
    true,
  );
  assert.equal(limiter.check("t").allowed, true);
  assert.equal(limiter.check("t").allowed, false);
  // Override maior do mesmo tenant tem janela própria.
  assert.equal(
    limiter.check("t", { max_requests: 5, window_ms: 60_000 }).allowed,
    true,
  );
});

test("http: rajada do tenant vira 429 no envelope do kernel, com retry-after", async () => {
  const cfg = testConfig({
    rate_limit: { max_requests: 2, window_ms: 60_000 },
  });
  const harness = await startGateway([okAdapter("openrouter")], { cfg });
  try {
    const first = await postJson(
      harness.url,
      "/v1/chat",
      "app_key_with_scope_0001",
      CHAT_BODY,
    );
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("x-ratelimit-limit"), "2");
    assert.equal(first.headers.get("x-ratelimit-remaining"), "1");
    await first.text();

    const second = await postJson(
      harness.url,
      "/v1/chat",
      "app_key_with_scope_0001",
      CHAT_BODY,
    );
    assert.equal(second.status, 200);
    await second.text();

    const third = await postJson(
      harness.url,
      "/v1/chat",
      "app_key_with_scope_0001",
      CHAT_BODY,
    );
    const payload = (await third.json()) as {
      error: { code: string; retryable: boolean; request_id: string };
      meta: { service: string };
    };
    assert.equal(third.status, 429);
    assert.equal(payload.error.code, "rate_limited");
    assert.equal(payload.error.retryable, true);
    assert.equal(payload.meta.service, "ai-gateway");
    assert.ok(Number(third.headers.get("retry-after")) >= 1);
    assert.equal(third.headers.get("x-ratelimit-remaining"), "0");

    // Tenant B continua atendido na mesma janela.
    const other = await postJson(
      harness.url,
      "/v1/chat",
      "app_key_tenant_b_000001",
      CHAT_BODY,
    );
    assert.equal(other.status, 200);
    await other.text();
  } finally {
    await harness.close();
  }
});

test("http: rate-limit também vale para embeddings (mesma janela do tenant)", async () => {
  const cfg = testConfig({
    rate_limit: { max_requests: 1, window_ms: 60_000 },
    embedding_routes: [{ provider: "fake", model: "fake-hash-384" }],
  });
  const { createFakeLocalProvider } =
    await import("../src/providers/fake-local.ts");
  const harness = await startGateway(
    [okAdapter("openrouter"), createFakeLocalProvider()],
    { cfg },
  );
  try {
    const chat = await postJson(
      harness.url,
      "/v1/chat",
      "app_key_with_scope_0001",
      CHAT_BODY,
    );
    assert.equal(chat.status, 200);
    await chat.text();
    const embeddings = await postJson(
      harness.url,
      "/v1/embeddings",
      "app_key_with_scope_0001",
      {
        model: "auto",
        input: "oi",
      },
    );
    assert.equal(embeddings.status, 429);
    await embeddings.text();
  } finally {
    await harness.close();
  }
});
