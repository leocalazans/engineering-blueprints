import assert from "node:assert/strict";
import test from "node:test";

import type { StreamEvent } from "@blueprints/ai-sdk/types";
import { AppError } from "@blueprints/kernel/errors";

import type { ProviderAdapter } from "../src/providers/types.ts";
import { backoffDelayMs, withRetry } from "../src/retry.ts";
import {
  CHAT_BODY,
  memoryLedgerOf,
  postJson,
  startGateway,
  testConfig,
  DAY,
} from "./harness.ts";

const POLICY = { max_attempts: 3, base_delay_ms: 100, max_delay_ms: 5_000 };

test("retry: backoff dobra a cada tentativa, com teto e jitter controlado", () => {
  const full = () => 1;
  assert.equal(
    backoffDelayMs(POLICY, 1, new AppError("upstream_error", "x"), full),
    100,
  );
  assert.equal(
    backoffDelayMs(POLICY, 2, new AppError("upstream_error", "x"), full),
    200,
  );
  assert.equal(
    backoffDelayMs(POLICY, 3, new AppError("upstream_error", "x"), full),
    400,
  );
  assert.equal(
    backoffDelayMs(
      { ...POLICY, max_delay_ms: 250 },
      5,
      new AppError("upstream_error", "x"),
      full,
    ),
    250,
  );
  // Equal jitter: random 0 = metade do atraso.
  assert.equal(
    backoffDelayMs(POLICY, 2, new AppError("upstream_error", "x"), () => 0),
    100,
  );
});

test("retry: retry-after do provider manda no atraso (com teto)", () => {
  const error = new AppError("rate_limited", "x", {
    headers: { "retry-after": "2" },
  });
  assert.equal(
    backoffDelayMs(POLICY, 1, error, () => 0),
    2_000,
  );
  const huge = new AppError("rate_limited", "x", {
    headers: { "retry-after": "9999" },
  });
  assert.equal(
    backoffDelayMs(POLICY, 1, huge, () => 0),
    5_000,
  );
});

test("retry: só falha transitória repete; bad_request não", async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(
      async () => {
        calls += 1;
        throw new AppError("bad_request", "não adianta repetir");
      },
      POLICY,
      { sleep: () => Promise.resolve() },
    ),
    (error: unknown) =>
      error instanceof AppError && error.code === "bad_request",
  );
  assert.equal(calls, 1);
});

function flakyAdapter(
  id: string,
  failures: number,
  counter: { calls: number },
): ProviderAdapter {
  return {
    id,
    supports_streaming: true,
    async chat(request) {
      counter.calls += 1;
      if (counter.calls <= failures)
        throw new AppError(
          "upstream_error",
          `falha transitória ${counter.calls}`,
        );
      return {
        model: request.model,
        message: {
          role: "assistant",
          content: [{ type: "text", text: "recuperou" }],
        },
        finish_reason: "stop",
        usage: { input_tokens: 10, output_tokens: 5, cost_usd: 0.001 },
        latency_ms: 1,
      };
    },
    async *stream(request) {
      counter.calls += 1;
      if (counter.calls <= failures)
        throw new AppError("rate_limited", "sem cota agora");
      yield { type: "delta", text: "recuperou" } satisfies StreamEvent;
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
}

test("http: provider falha 2× e recupera — usage cobrado uma vez só", async () => {
  const counter = { calls: 0 };
  const delays: number[] = [];
  const cfg = testConfig({
    retry: { max_attempts: 3, base_delay_ms: 100, max_delay_ms: 5_000 },
  });
  const harness = await startGateway([flakyAdapter("openrouter", 2, counter)], {
    cfg,
    deps: {
      sleep: (ms) => {
        delays.push(ms);
        return Promise.resolve();
      },
      random: () => 1,
    },
  });
  try {
    const response = await postJson(
      harness.url,
      "/v1/chat",
      "app_key_with_scope_0001",
      CHAT_BODY,
    );
    assert.equal(response.status, 200);
    await response.text();
    assert.equal(counter.calls, 3);
    assert.deepEqual(delays, [100, 200]);
    // Três tentativas, um lançamento: retry não duplica cobrança.
    assert.equal(memoryLedgerOf(harness).entries.length, 1);
    assert.equal(harness.ledger.spent("tenant_a", DAY), 0.001);
  } finally {
    await harness.close();
  }
});

test("http: esgotou o retry no primário, fallback assume", async () => {
  const primary = { calls: 0 };
  const secondary = { calls: 0 };
  const harness = await startGateway(
    [
      flakyAdapter("openrouter", 99, primary),
      flakyAdapter("local", 0, secondary),
    ],
    {
      cfg: testConfig({
        retry: { max_attempts: 2, base_delay_ms: 1, max_delay_ms: 2 },
      }),
    },
  );
  try {
    const response = await postJson(
      harness.url,
      "/v1/chat",
      "app_key_with_scope_0001",
      CHAT_BODY,
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-provider"), "local");
    await response.text();
    assert.equal(primary.calls, 2);
    assert.equal(secondary.calls, 1);
    assert.equal(memoryLedgerOf(harness).entries.length, 1);
  } finally {
    await harness.close();
  }
});

test("http: stream faz retry antes do primeiro delta, sem duplicar usage", async () => {
  const counter = { calls: 0 };
  const harness = await startGateway([flakyAdapter("openrouter", 2, counter)]);
  try {
    const response = await postJson(
      harness.url,
      "/v1/chat",
      "app_key_with_scope_0001",
      {
        ...CHAT_BODY,
        stream: true,
      },
    );
    const text = await response.text();
    assert.equal(response.status, 200);
    assert.match(text, /recuperou/);
    assert.equal(counter.calls, 3);
    assert.equal(memoryLedgerOf(harness).entries.length, 1);
  } finally {
    await harness.close();
  }
});

test("http: stream que já entregou delta NÃO repete (resposta comprometida)", async () => {
  const counter = { calls: 0 };
  const adapter: ProviderAdapter = {
    id: "openrouter",
    supports_streaming: true,
    async chat() {
      throw new Error("não usado");
    },
    async *stream() {
      counter.calls += 1;
      yield { type: "delta", text: "começou" } satisfies StreamEvent;
      throw new AppError("upstream_error", "caiu no meio");
    },
  };
  const harness = await startGateway([adapter]);
  try {
    const response = await postJson(
      harness.url,
      "/v1/chat",
      "app_key_with_scope_0001",
      {
        ...CHAT_BODY,
        stream: true,
      },
    );
    const text = await response.text();
    assert.match(text, /começou/);
    assert.match(text, /"type":"error"/);
    assert.equal(counter.calls, 1);
    assert.equal(memoryLedgerOf(harness).entries.length, 0);
  } finally {
    await harness.close();
  }
});

test("http: SSE entrega evento tool_call do contrato ai-sdk e contabiliza uma vez", async () => {
  const adapter: ProviderAdapter = {
    id: "openrouter",
    supports_streaming: true,
    async chat() {
      throw new Error("não usado");
    },
    async *stream(request) {
      yield {
        type: "tool_call",
        call: {
          type: "tool_call",
          id: "call_1",
          name: "buscar_peca",
          arguments: { placa: "ABC1D23" },
        },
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
  const harness = await startGateway([adapter]);
  try {
    const response = await postJson(
      harness.url,
      "/v1/chat",
      "app_key_with_scope_0001",
      {
        ...CHAT_BODY,
        stream: true,
        tools: [
          {
            name: "buscar_peca",
            description: "busca peça",
            parameters: { type: "object" },
          },
        ],
      },
    );
    const text = await response.text();
    const events = text
      .split("\n\n")
      .filter((frame) => frame.startsWith("data: "))
      .map((frame) => frame.slice(6))
      .filter((data) => data !== "[DONE]")
      .map((data) => JSON.parse(data) as StreamEvent);
    assert.deepEqual(
      events.map((event) => event.type),
      ["tool_call", "usage", "done"],
    );
    const call = events[0];
    assert.equal(
      call?.type === "tool_call" ? call.call.name : "",
      "buscar_peca",
    );
    assert.equal(memoryLedgerOf(harness).entries.length, 1);
  } finally {
    await harness.close();
  }
});
