import assert from "node:assert/strict";
import test from "node:test";

import { createGatewayClient } from "../src/client.ts";
import { messageText, textMessage } from "../src/types.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function sseResponse(frames: readonly string[]): Response {
  const body = frames.map((frame) => `data: ${frame}\n\n`).join("");
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

const request = {
  model: "auto",
  messages: [textMessage("user", "resuma este contrato")],
  task: "summarize",
  metadata: { tenant_id: "t1" },
} as const;

test("chat: devolve resposta tipada com uso e custo", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const client = createGatewayClient({
    base_url: "https://ai.internal/v1/",
    api_key: "app_key",
    fetch: async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return jsonResponse({
        id: "cmpl_1",
        model: "deepseek/v4",
        provider: "openrouter",
        message: textMessage("assistant", "Resumo curto."),
        finish_reason: "stop",
        usage: { input_tokens: 120, output_tokens: 30, cost_usd: 0.00042 },
        latency_ms: 812,
        request_id: "req_1",
      });
    },
  });

  const response = await client.chat(request);

  assert.equal(calls[0]?.url, "https://ai.internal/v1/chat");
  assert.equal(response.message.role, "assistant");
  assert.equal(messageText(response.message), "Resumo curto.");
  assert.equal(response.usage.cost_usd, 0.00042);

  const sentHeaders = new Headers(calls[0]?.init.headers);
  assert.equal(sentHeaders.get("authorization"), "Bearer app_key");
});

test("chat: envelope de erro do kernel vira AppError com o mesmo code", async () => {
  const client = createGatewayClient({
    base_url: "http://localhost:8787/v1",
    api_key: "k",
    fetch: async () =>
      jsonResponse(
        {
          error: {
            code: "rate_limited",
            message: "consome cota do tenant",
            request_id: "req_2",
            retryable: true,
            details: [],
          },
          meta: {
            service: "gateway",
            version: "0.1.0",
            at: "2026-11-30T12:00:00.000Z",
          },
        },
        429,
      ),
  });

  await assert.rejects(
    () => client.chat(request),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal((error as { code?: string }).code, "rate_limited");
      assert.equal((error as { retryable?: boolean }).retryable, true);
      return true;
    },
  );
});

test("chat: resposta 500 sem envelope vira upstream_error", async () => {
  const client = createGatewayClient({
    base_url: "http://localhost:8787/v1",
    api_key: "k",
    fetch: async () => new Response("<html>boom</html>", { status: 500 }),
  });

  await assert.rejects(
    () => client.chat(request),
    (error: unknown) => (error as { code?: string }).code === "upstream_error",
  );
});

test("chatStream: entrega deltas, uso e done em ordem", async () => {
  const client = createGatewayClient({
    base_url: "http://localhost:8787/v1",
    api_key: "k",
    fetch: async () =>
      sseResponse([
        JSON.stringify({ type: "delta", text: "Olá" }),
        JSON.stringify({ type: "delta", text: ", mundo" }),
        JSON.stringify({
          type: "usage",
          usage: { input_tokens: 10, output_tokens: 2, cost_usd: 0.00001 },
        }),
        JSON.stringify({ type: "done", id: "cmpl_2", model: "x/y" }),
        "[DONE]",
      ]),
  });

  const events = [];
  for await (const event of client.chatStream(request)) events.push(event);

  assert.deepEqual(
    events.map((event) => event.type),
    ["delta", "delta", "usage", "done"],
  );
  const text = events
    .filter(
      (event): event is Extract<typeof event, { type: "delta" }> =>
        event.type === "delta",
    )
    .map((event) => event.text)
    .join("");
  assert.equal(text, "Olá, mundo");
});

test("chatStream: frame inválido gera evento de erro, não exceção", async () => {
  const client = createGatewayClient({
    base_url: "http://localhost:8787/v1",
    api_key: "k",
    fetch: async () => sseResponse(["{quebrado"]),
  });

  const events = [];
  for await (const event of client.chatStream(request)) events.push(event);

  assert.equal(events[0]?.type, "error");
});

test("types: messageText ignora partes não textuais", () => {
  const message = {
    role: "user" as const,
    content: [
      { type: "text" as const, text: "descreva" },
      { type: "image" as const, url: "https://cdn/x.png" },
    ],
  };
  assert.equal(messageText(message), "descreva");
});

test("chat: envelope com code desconhecido vira upstream_error, não AppError quebrado", async () => {
  const client = createGatewayClient({
    base_url: "http://localhost:8787/v1",
    api_key: "app_key_0001",
    fetch: async () =>
      jsonResponse(
        {
          error: {
            code: "teapot",
            message: "sou um bule",
            request_id: "req_x",
            retryable: false,
            details: [],
          },
          meta: {
            service: "outro",
            version: "9",
            at: "2026-11-30T12:00:00.000Z",
          },
        },
        418,
      ),
  });

  await assert.rejects(
    () => client.chat(request),
    (error: unknown) => {
      const e = error as { code?: string; status?: number };
      assert.equal(e.code, "upstream_error");
      assert.equal(e.status, 502);
      return true;
    },
  );
});

test("chat: erro preserva request_id do envelope e Retry-After do header", async () => {
  const client = createGatewayClient({
    base_url: "http://localhost:8787/v1",
    api_key: "app_key_0001",
    fetch: async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "rate_limited",
            message: "calma",
            request_id: "req_42",
            retryable: true,
            details: [],
          },
          meta: {
            service: "gateway",
            version: "0.1.0",
            at: "2026-11-30T12:00:00.000Z",
          },
        }),
        {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "17" },
        },
      ),
  });

  await assert.rejects(
    () => client.chat(request),
    (error: unknown) => {
      const e = error as {
        request_id?: string;
        headers?: Record<string, string>;
      };
      assert.equal(e.request_id, "req_42");
      assert.equal(e.headers?.["retry-after"], "17");
      return true;
    },
  );
});

test("chat: 200 com corpo inválido vira upstream_error, não SyntaxError cru", async () => {
  for (const body of [
    "<html>ok</html>",
    JSON.stringify({ qualquer: "coisa" }),
  ]) {
    const client = createGatewayClient({
      base_url: "http://localhost:8787/v1",
      api_key: "app_key_0001",
      fetch: async () => new Response(body, { status: 200 }),
    });
    await assert.rejects(
      () => client.chat(request),
      (error: unknown) =>
        (error as { code?: string }).code === "upstream_error",
    );
  }
});

test("chat: headers extras não sobrescrevem authorization; request_id vira x-request-id", async () => {
  const calls: { init: RequestInit }[] = [];
  const client = createGatewayClient({
    base_url: "http://localhost:8787/v1",
    api_key: "app_key_0001",
    headers: { authorization: "Bearer chave_errada", "x-app": "web" },
    fetch: async (_input, init) => {
      calls.push({ init: init ?? {} });
      return jsonResponse({
        id: "cmpl_1",
        model: "m",
        provider: "p",
        message: textMessage("assistant", "ok"),
        finish_reason: "stop",
        usage: { input_tokens: 1, output_tokens: 1, cost_usd: 0 },
        latency_ms: 1,
        request_id: "req_do_cliente",
      });
    },
  });

  await client.chat({ ...request, request_id: "req_do_cliente", stream: true });

  const sent = new Headers(calls[0]?.init.headers);
  assert.equal(sent.get("authorization"), "Bearer app_key_0001");
  assert.equal(sent.get("x-app"), "web");
  assert.equal(sent.get("x-request-id"), "req_do_cliente");
  // chat() é JSON: mesmo pedindo stream no objeto, o corpo vai com stream:false.
  assert.equal(
    (JSON.parse(String(calls[0]?.init.body)) as { stream?: boolean }).stream,
    false,
  );
});

test("cliente: base_url/api_key inválidos falham na construção, não na primeira chamada", () => {
  assert.throws(() => createGatewayClient({ base_url: "", api_key: "k" }));
  assert.throws(() =>
    createGatewayClient({ base_url: "não é url", api_key: "k" }),
  );
  assert.throws(() =>
    createGatewayClient({ base_url: "ftp://x/v1", api_key: "k" }),
  );
  assert.throws(() =>
    createGatewayClient({ base_url: "http://x/v1", api_key: "  " }),
  );
});

test("chatStream: falha de rede vira upstream_error igual ao chat", async () => {
  const client = createGatewayClient({
    base_url: "http://localhost:8787/v1",
    api_key: "app_key_0001",
    fetch: async () => {
      throw new TypeError("fetch failed");
    },
  });

  await assert.rejects(
    async () => {
      for await (const _event of client.chatStream(request)) {
        // não deve emitir nada
      }
    },
    (error: unknown) => (error as { code?: string }).code === "upstream_error",
  );
});

test("chatStream: aceita CRLF e frame final sem linha em branco", async () => {
  const body =
    'data: {"type":"delta","text":"oi"}\r\n\r\n' +
    'data: {"type":"done","id":"c1","model":"m"}';
  const client = createGatewayClient({
    base_url: "http://localhost:8787/v1",
    api_key: "app_key_0001",
    fetch: async () =>
      new Response(body, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
  });

  const events = [];
  for await (const event of client.chatStream(request)) events.push(event);
  assert.deepEqual(
    events.map((e) => e.type),
    ["delta", "done"],
  );
});

test("chatStream: frame JSON com shape desconhecida vira evento error upstream", async () => {
  const client = createGatewayClient({
    base_url: "http://localhost:8787/v1",
    api_key: "app_key_0001",
    fetch: async () => sseResponse([JSON.stringify({ qualquer: 1 })]),
  });

  const events = [];
  for await (const event of client.chatStream(request)) events.push(event);
  assert.equal(events[0]?.type, "error");
  assert.equal(
    events[0]?.type === "error" ? events[0].code : "",
    "upstream_error",
  );
});

test("embeddings: posta em /embeddings e devolve vetores tipados com usage", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const client = createGatewayClient({
    base_url: "https://ai.internal/v1",
    api_key: "app-key-teste",
    fetch: async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return jsonResponse({
        id: "emb_1",
        object: "list",
        data: [{ object: "embedding", index: 0, embedding: [0.1, 0.2] }],
        model: "nomic-embed-text",
        provider: "ollama",
        usage: { input_tokens: 3, output_tokens: 0, cost_usd: 0 },
        latency_ms: 12,
        request_id: "req_emb_1",
      });
    },
  });

  const response = await client.embeddings({
    model: "auto",
    input: "texto para indexar",
  });

  assert.equal(calls[0]?.url, "https://ai.internal/v1/embeddings");
  assert.equal(response.provider, "ollama");
  assert.deepEqual(response.data[0]?.embedding, [0.1, 0.2]);
  assert.equal(response.usage.cost_usd, 0);
});

test("embeddings: 200 fora do contrato vira upstream_error, não cast cego", async () => {
  const client = createGatewayClient({
    base_url: "https://ai.internal/v1",
    api_key: "app-key-teste",
    fetch: async () =>
      jsonResponse({ data: [{ index: 0, embedding: "não é vetor" }] }),
  });
  await assert.rejects(
    client.embeddings({ model: "auto", input: "x" }),
    (error: unknown) =>
      error instanceof Error &&
      "code" in error &&
      (error as { code: string }).code === "upstream_error",
  );
});
