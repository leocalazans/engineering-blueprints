import assert from "node:assert/strict";
import test from "node:test";

import type { StreamEvent } from "@blueprints/ai-sdk/types";
import { AppError } from "@blueprints/kernel/errors";

import {
  createOpenAiCompatibleProvider,
  mapUsage,
  toOpenAiMessages,
} from "../src/providers/openai-compatible.ts";

function sseResponse(
  chunks: readonly unknown[],
  options: { readonly omitDone?: boolean } = {},
): Response {
  const encoder = new TextEncoder();
  const frames = chunks.map(
    (chunk) =>
      `data: ${typeof chunk === "string" ? chunk : JSON.stringify(chunk)}\n\n`,
  );
  if (options.omitDone !== true) frames.push("data: [DONE]\n\n");

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(frame));
      controller.close();
    },
  });

  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

async function collect(
  iterable: AsyncIterable<StreamEvent>,
): Promise<StreamEvent[]> {
  const events: StreamEvent[] = [];
  for await (const event of iterable) events.push(event);
  return events;
}

const request = {
  model: "deepseek/deepseek-chat-v3",
  messages: [{ role: "user", content: [{ type: "text", text: "oi" }] }],
} as const;

test("provider: mensagens de texto viram string simples (formato OpenAI)", () => {
  const messages = toOpenAiMessages([
    { role: "system", content: [{ type: "text", text: "seja breve" }] },
    {
      role: "user",
      content: [
        { type: "text", text: "oi" },
        { type: "text", text: "tudo bem?" },
      ],
    },
  ]);

  assert.deepEqual(messages, [
    { role: "system", content: "seja breve" },
    { role: "user", content: "oi\ntudo bem?" },
  ]);
});

test("provider: imagem vira image_url; mistura de partes mantém array", () => {
  const messages = toOpenAiMessages([
    {
      role: "user",
      content: [
        { type: "text", text: "o que é isto?" },
        { type: "image", url: "https://cdn/x.png", mime_type: "image/png" },
      ],
    },
  ]);

  assert.deepEqual(messages, [
    {
      role: "user",
      content: [
        { type: "text", text: "o que é isto?" },
        { type: "image_url", image_url: { url: "https://cdn/x.png" } },
      ],
    },
  ]);
});

test("provider: áudio sem transcript falha de forma explícita, não silenciosa", () => {
  assert.throws(
    () =>
      toOpenAiMessages([
        {
          role: "user",
          content: [{ type: "audio", url: "https://cdn/a.ogg" }],
        },
      ]),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === "validation_failed" &&
      error.details[0]?.issue.includes("transcript") === true,
  );
});

test("provider: áudio com transcript e tool_call/result são achatados corretamente", () => {
  const messages = toOpenAiMessages([
    {
      role: "user",
      content: [
        { type: "audio", url: "https://cdn/a.ogg", transcript: "bom dia" },
      ],
    },
    {
      role: "assistant",
      content: [
        {
          type: "tool_call",
          id: "call_1",
          name: "buscar",
          arguments: { q: "x" },
        },
      ],
    },
    {
      role: "tool",
      content: [{ type: "tool_result", tool_call_id: "call_1", content: "ok" }],
    },
  ]);

  assert.deepEqual(messages, [
    { role: "user", content: "bom dia" },
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call_1",
          type: "function",
          function: { name: "buscar", arguments: '{"q":"x"}' },
        },
      ],
    },
    { role: "tool", tool_call_id: "call_1", content: "ok" },
  ]);
});

test("provider: usage lê custo do provider (cost), não de tabela própria", () => {
  assert.deepEqual(
    mapUsage({ prompt_tokens: 10, completion_tokens: 4, cost: 0.000123 }),
    {
      input_tokens: 10,
      output_tokens: 4,
      cost_usd: 0.000123,
    },
  );
  assert.deepEqual(mapUsage(undefined), {
    input_tokens: 0,
    output_tokens: 0,
    cost_usd: 0,
  });
});

test("provider: chat devolve mensagem canônica, finish_reason e custo", async () => {
  const provider = createOpenAiCompatibleProvider({
    id: "openrouter",
    base_url: "https://example.test/api/v1",
    api_key: "sk-test",
    fetch: async () =>
      Response.json({
        id: "gen-1",
        model: "deepseek/deepseek-chat-v3-0324",
        choices: [
          {
            message: { role: "assistant", content: "olá" },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 12, completion_tokens: 3, cost: 0.000045 },
      }),
  });

  const result = await provider.chat(request);

  assert.equal(result.message.content[0]?.type, "text");
  assert.equal(
    result.message.content[0]?.type === "text"
      ? result.message.content[0].text
      : "",
    "olá",
  );
  assert.equal(result.finish_reason, "stop");
  assert.equal(result.model, "deepseek/deepseek-chat-v3-0324");
  assert.equal(result.usage.cost_usd, 0.000045);
  assert.equal(typeof result.latency_ms, "number");
});

test("provider: 429 vira rate_limited e 401 vira upstream_error (fallback decide)", async () => {
  const make = (status: number) =>
    createOpenAiCompatibleProvider({
      id: "openrouter",
      base_url: "https://example.test/api/v1",
      api_key: "sk-test",
      fetch: async () => new Response("erro", { status }),
    });

  await assert.rejects(make(429).chat(request), (error: unknown) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.code, "rate_limited");
    return true;
  });

  await assert.rejects(make(401).chat(request), (error: unknown) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.code, "upstream_error");
    // Credencial quebrada não vaza detalhe do provider para o cliente.
    assert.equal(error.publicMessage, "Serviço de IA indisponível no momento.");
    return true;
  });
});

test("provider: falha de rede é upstream_error, não exceção crua", async () => {
  const provider = createOpenAiCompatibleProvider({
    id: "local",
    base_url: "http://127.0.0.1:11434/v1",
    api_key: "local",
    fetch: async () => {
      throw new TypeError("fetch failed");
    },
  });

  await assert.rejects(
    provider.chat(request),
    (error: unknown) =>
      error instanceof AppError && error.code === "upstream_error",
  );
});

test("provider: stream emite deltas, usage e done na ordem", async () => {
  const provider = createOpenAiCompatibleProvider({
    id: "openrouter",
    base_url: "https://example.test/api/v1",
    api_key: "sk-test",
    fetch: async () =>
      sseResponse([
        { id: "gen-1", model: "m", choices: [{ delta: { content: "ol" } }] },
        { id: "gen-1", model: "m", choices: [{ delta: { content: "á" } }] },
        {
          id: "gen-1",
          choices: [{}],
          usage: { prompt_tokens: 5, completion_tokens: 2, cost: 0.00001 },
        },
      ]),
  });

  const events = await collect(provider.stream(request));

  assert.deepEqual(
    events.map((event) => event.type),
    ["delta", "delta", "usage", "done"],
  );
  const deltas = events
    .filter((event) => event.type === "delta")
    .map((event) => (event.type === "delta" ? event.text : ""));
  assert.deepEqual(deltas, ["ol", "á"]);
  const usage = events.find((event) => event.type === "usage");
  assert.equal(usage?.type === "usage" ? usage.usage.cost_usd : -1, 0.00001);
});

test("provider: stream encerrado sem [DONE] ainda fecha com usage e done", async () => {
  const provider = createOpenAiCompatibleProvider({
    id: "openrouter",
    base_url: "https://example.test/api/v1",
    api_key: "sk-test",
    fetch: async () =>
      sseResponse(
        [
          { choices: [{ delta: { content: "ok" } }] },
          {
            choices: [{}],
            usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.000002 },
          },
        ],
        { omitDone: true },
      ),
  });

  const events = await collect(provider.stream(request));

  assert.deepEqual(
    events.map((event) => event.type),
    ["delta", "usage", "done"],
  );
});

test("provider: erro no meio do stream vira evento error, não exceção", async () => {
  const provider = createOpenAiCompatibleProvider({
    id: "openrouter",
    base_url: "https://example.test/api/v1",
    api_key: "sk-test",
    fetch: async () =>
      sseResponse([
        { choices: [{ delta: { content: "a" } }] },
        { error: { message: "modelo sobrecarregado" } },
      ]),
  });

  const events = await collect(provider.stream(request));

  assert.equal(events.at(-1)?.type, "error");
  const error = events.at(-1);
  assert.equal(
    error?.type === "error" ? error.message : "",
    "modelo sobrecarregado",
  );
});

test("provider: frame SSE partido entre chunks é remontado", async () => {
  const encoder = new TextEncoder();
  const payload = `data: ${JSON.stringify({ choices: [{ delta: { content: "inteiro" } }] })}\n\ndata: [DONE]\n\n`;
  const cut = 25;

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload.slice(0, cut)));
      controller.enqueue(encoder.encode(payload.slice(cut)));
      controller.close();
    },
  });

  const provider = createOpenAiCompatibleProvider({
    id: "openrouter",
    base_url: "https://example.test/api/v1",
    api_key: "sk-test",
    fetch: async () => new Response(body, { status: 200 }),
  });

  const events = await collect(provider.stream(request));
  const text = events
    .filter((event) => event.type === "delta")
    .map((event) => (event.type === "delta" ? event.text : ""))
    .join("");

  assert.equal(text, "inteiro");
});

test("provider: headers de app (referer/title) e bearer são enviados", async () => {
  let seen: Headers | undefined;

  const provider = createOpenAiCompatibleProvider({
    id: "openrouter",
    base_url: "https://example.test/api/v1/",
    api_key: "sk-secret",
    extra_headers: { "X-Title": "engineering-blueprints" },
    fetch: async (_input, init) => {
      seen = new Headers(init?.headers);
      return Response.json({
        choices: [{ message: { content: "ok" } }],
        usage: {},
      });
    },
  });

  await provider.chat(request);

  assert.equal(seen?.get("authorization"), "Bearer sk-secret");
  assert.equal(seen?.get("x-title"), "engineering-blueprints");
});

test("provider: usage negativo do provider não vira crédito no orçamento", () => {
  assert.deepEqual(
    mapUsage({ prompt_tokens: -10, completion_tokens: 4, cost: -0.5 }),
    {
      input_tokens: 0,
      output_tokens: 4,
      cost_usd: 0,
    },
  );
});

test("provider: tool_calls da resposta viram parts canônicas", async () => {
  const provider = createOpenAiCompatibleProvider({
    id: "openrouter",
    base_url: "https://example.test/api/v1",
    api_key: "sk-test",
    fetch: async () =>
      Response.json({
        model: "m",
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: { name: "buscar", arguments: '{"q":"x"}' },
                },
              ],
            },
            finish_reason: "tool_calls",
          },
        ],
        usage: { prompt_tokens: 5, completion_tokens: 2, cost: 0.00001 },
      }),
  });

  const result = await provider.chat(request);
  assert.equal(result.finish_reason, "tool_calls");
  assert.deepEqual(result.message.content, [
    { type: "tool_call", id: "call_1", name: "buscar", arguments: { q: "x" } },
  ]);
});

test("provider: response_format json_schema é traduzido para o dialeto OpenAI", async () => {
  let sentBody: Record<string, unknown> = {};
  const provider = createOpenAiCompatibleProvider({
    id: "openrouter",
    base_url: "https://example.test/api/v1",
    api_key: "sk-test",
    fetch: async (_input, init) => {
      sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json({
        choices: [{ message: { content: "{}" } }],
        usage: {},
      });
    },
  });

  await provider.chat({
    ...request,
    response_format: {
      type: "json_schema",
      name: "resumo",
      schema: { type: "object" },
    },
  });

  assert.deepEqual(sentBody["response_format"], {
    type: "json_schema",
    json_schema: { name: "resumo", schema: { type: "object" } },
  });
});

test("provider: api_key vazia omite Authorization (provider local sem auth)", async () => {
  let seen: Headers | undefined;
  const provider = createOpenAiCompatibleProvider({
    id: "local",
    base_url: "http://127.0.0.1:11434/v1",
    api_key: "",
    fetch: async (_input, init) => {
      seen = new Headers(init?.headers);
      return Response.json({
        choices: [{ message: { content: "ok" } }],
        usage: {},
      });
    },
  });

  await provider.chat(request);
  assert.equal(seen?.get("authorization"), null);
});

test("provider: vários tool_calls da mesma mensagem viram uma mensagem só", () => {
  const messages = toOpenAiMessages([
    {
      role: "assistant",
      content: [
        { type: "text", text: "vou buscar" },
        { type: "tool_call", id: "c1", name: "a", arguments: {} },
        { type: "tool_call", id: "c2", name: "b", arguments: {} },
      ],
    },
  ]);

  assert.equal(messages.length, 1);
  const only = messages[0] as { content: unknown; tool_calls: unknown[] };
  assert.equal(only.content, "vou buscar");
  assert.equal(only.tool_calls.length, 2);
});

test("provider: stream aceita CRLF e frame final sem linha em branco", async () => {
  const body =
    'data: {"choices":[{"delta":{"content":"oi"}}]}\r\n\r\n' +
    'data: {"choices":[{}],"usage":{"prompt_tokens":1,"completion_tokens":1,"cost":0.000001}}';
  const provider = createOpenAiCompatibleProvider({
    id: "openrouter",
    base_url: "https://example.test/api/v1",
    api_key: "sk-test",
    fetch: async () => new Response(body, { status: 200 }),
  });

  const events = await collect(provider.stream(request));
  assert.deepEqual(
    events.map((e) => e.type),
    ["delta", "usage", "done"],
  );
});

test("provider: tool_calls fragmentados em streaming viram eventos tool_call montados", async () => {
  const provider = createOpenAiCompatibleProvider({
    id: "openrouter",
    base_url: "https://example.test/api/v1",
    api_key: "sk-teste",
    fetch: async () =>
      sseResponse([
        { choices: [{ delta: { content: "vou consultar" } }] },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: "call_1",
                    type: "function",
                    function: {
                      name: "buscar_peca",
                      arguments: '{"placa":"ABC',
                    },
                  },
                  {
                    index: 1,
                    id: "call_2",
                    type: "function",
                    function: { name: "buscar_preco", arguments: '{"sku":' },
                  },
                ],
              },
            },
          ],
        },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 1, function: { arguments: '"123"}' } },
                  { index: 0, function: { arguments: '1D23"}' } },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
        },
        {
          choices: [{}],
          usage: { prompt_tokens: 9, completion_tokens: 4, cost: 0.00002 },
        },
      ]),
  });

  const events = await collect(provider.stream(request));

  assert.deepEqual(
    events.map((event) => event.type),
    ["delta", "tool_call", "tool_call", "usage", "done"],
  );
  const calls = events.flatMap((event) =>
    event.type === "tool_call" ? [event.call] : [],
  );
  assert.deepEqual(calls, [
    {
      type: "tool_call",
      id: "call_1",
      name: "buscar_peca",
      arguments: { placa: "ABC1D23" },
    },
    {
      type: "tool_call",
      id: "call_2",
      name: "buscar_preco",
      arguments: { sku: "123" },
    },
  ]);
});

test("provider: tool_call sem finish_reason ainda é emitido no [DONE]; arguments inválido vira {}", async () => {
  const provider = createOpenAiCompatibleProvider({
    id: "local",
    base_url: "http://127.0.0.1:11434/v1",
    api_key: "",
    fetch: async () =>
      sseResponse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: "call_9",
                    function: { name: "agendar", arguments: "{quebrado" },
                  },
                ],
              },
            },
          ],
        },
      ]),
  });

  const events = await collect(provider.stream(request));
  const calls = events.flatMap((event) =>
    event.type === "tool_call" ? [event.call] : [],
  );
  assert.deepEqual(calls, [
    { type: "tool_call", id: "call_9", name: "agendar", arguments: {} },
  ]);
  assert.equal(events.at(-1)?.type, "done");
});
