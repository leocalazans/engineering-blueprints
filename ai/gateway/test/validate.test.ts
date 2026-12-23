import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "@blueprints/kernel/errors";

import { parseChatRequest } from "../src/validate.ts";

const base = {
  model: "auto",
  messages: [{ role: "user", content: [{ type: "text", text: "oi" }] }],
};

function issuesOf(
  input: unknown,
): readonly { field?: string; issue: string }[] {
  try {
    parseChatRequest(input);
  } catch (error) {
    assert.ok(error instanceof AppError);
    assert.equal(error.code, "validation_failed");
    return error.details;
  }
  throw new Error("esperava validation_failed");
}

test("validate: aceita requisição mínima e normaliza stream", () => {
  const request = parseChatRequest(base);
  assert.equal(request.model, "auto");
  assert.equal(request.stream, false);
  assert.equal(request.messages.length, 1);
});

test("validate: agrega model e messages ausentes numa única resposta", () => {
  const issues = issuesOf({});
  const fields = issues.map((issue) => issue.field).sort();

  assert.deepEqual(fields, ["messages", "model"]);
});

test("validate: rejeita role desconhecido", () => {
  const issues = issuesOf({
    model: "auto",
    messages: [{ role: "root", content: [{ type: "text", text: "x" }] }],
  });

  assert.deepEqual(
    issues.map((i) => i.field),
    ["messages[0].role"],
  );
});

test("validate: audio é aceito quando vem com transcript", () => {
  const request = parseChatRequest({
    model: "auto",
    messages: [
      {
        role: "user",
        content: [
          { type: "audio", url: "https://cdn/a.ogg", transcript: "bom dia" },
          { type: "text", text: "resuma" },
        ],
      },
    ],
  });

  assert.equal(request.messages[0]?.content.length, 2);
});

test("validate: budget inválido não passa", () => {
  const issues = issuesOf({
    ...base,
    budget: { max_cost_usd: -1, timeout_ms: 10 },
  });
  const fields = issues.map((i) => i.field).sort();

  assert.deepEqual(fields, ["budget.max_cost_usd", "budget.timeout_ms"]);
});

test("validate: tools exige o formato de função", () => {
  const issues = issuesOf({ ...base, tools: [{ name: "buscar" }] });
  assert.deepEqual(
    issues.map((i) => i.field),
    ["tools[0]"],
  );
});

test("validate: corpo não-objeto é bad shape, mas código continua validation_failed", () => {
  assert.throws(
    () => parseChatRequest("texto"),
    (error: unknown) =>
      error instanceof AppError && error.code === "validation_failed",
  );
});

test("validate: temperature/max_tokens fora do contrato são rejeitados, não repassados", () => {
  for (const extra of [
    { temperature: "quente" },
    { temperature: 99 },
    { temperature: -0.1 },
    { max_tokens: -5 },
    { max_tokens: 1.5 },
    { max_tokens: "muitos" },
  ]) {
    const issues = issuesOf({ ...base, ...extra });
    assert.equal(issues.length, 1, JSON.stringify(extra));
  }

  const ok = parseChatRequest({ ...base, temperature: 0.7, max_tokens: 256 });
  assert.equal(ok.temperature, 0.7);
  assert.equal(ok.max_tokens, 256);
});

test("validate: request_id e metadata sobrevivem à borda (não são descartados)", () => {
  const request = parseChatRequest({
    ...base,
    request_id: "req_do_cliente",
    metadata: { origem: "web" },
  });
  assert.equal(request.request_id, "req_do_cliente");
  assert.deepEqual(request.metadata, { origem: "web" });

  assert.equal(issuesOf({ ...base, request_id: 42 })[0]?.field, "request_id");
  assert.equal(issuesOf({ ...base, metadata: { n: 1 } })[0]?.field, "metadata");
});

test("validate: canal da mensagem canônica é preservado e validado", () => {
  const request = parseChatRequest({
    model: "auto",
    messages: [
      {
        role: "user",
        channel: "whatsapp",
        channel_user_id: "5511999999999",
        created_at: "2026-11-30T12:00:00.000Z",
        content: [{ type: "text", text: "oi" }],
      },
    ],
  });
  assert.equal(request.messages[0]?.channel, "whatsapp");
  assert.equal(request.messages[0]?.channel_user_id, "5511999999999");

  const issues = issuesOf({
    model: "auto",
    messages: [
      { role: "user", channel: "sms", content: [{ type: "text", text: "oi" }] },
    ],
  });
  assert.equal(issues[0]?.field, "messages[0].channel");
});

test("validate: is_error de tool_result e duration_s de áudio são preservados", () => {
  const request = parseChatRequest({
    model: "auto",
    messages: [
      {
        role: "tool",
        content: [
          {
            type: "tool_result",
            tool_call_id: "c1",
            content: "falhou",
            is_error: true,
          },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "audio",
            url: "https://cdn/a.ogg",
            transcript: "oi",
            duration_s: 3.5,
          },
        ],
      },
    ],
  });

  const toolPart = request.messages[0]?.content[0];
  assert.equal(
    toolPart?.type === "tool_result" ? toolPart.is_error : undefined,
    true,
  );
  const audioPart = request.messages[1]?.content[0];
  assert.equal(
    audioPart?.type === "audio" ? audioPart.duration_s : undefined,
    3.5,
  );
});

test("validate: json_schema sem schema/name é rejeitado na borda", () => {
  const issues = issuesOf({
    ...base,
    response_format: { type: "json_schema" },
  });
  assert.deepEqual(issues.map((i) => i.field).sort(), [
    "response_format.name",
    "response_format.schema",
  ]);

  const ok = parseChatRequest({
    ...base,
    response_format: {
      type: "json_schema",
      name: "resumo",
      schema: { type: "object" },
    },
  });
  assert.equal(ok.response_format?.name, "resumo");
});
