import assert from "node:assert/strict";
import test from "node:test";

import {
  AppError,
  asAppError,
  httpStatusFor,
  isRetryableCode,
  notFound,
  rateLimited,
  toEnvelope,
  validationFailed,
} from "../src/errors.ts";

const ctx = {
  service: "api",
  version: "1.2.3",
  request_id: "req_abc",
  at: "2026-11-30T12:00:00.000Z",
} as const;

test("envelope: preserva code, request_id e meta", () => {
  const envelope = toEnvelope(notFound("Pedido"), ctx);

  assert.equal(envelope.error.code, "not_found");
  assert.equal(envelope.error.request_id, "req_abc");
  assert.equal(envelope.error.retryable, false);
  assert.deepEqual(envelope.meta, {
    service: "api",
    version: "1.2.3",
    at: "2026-11-30T12:00:00.000Z",
  });
});

test("envelope: erro desconhecido vira internal_error sem vazar a mensagem", () => {
  const envelope = toEnvelope(
    new Error('relation "users" does not exist'),
    ctx,
  );

  assert.equal(envelope.error.code, "internal_error");
  assert.equal(
    envelope.error.message,
    "Erro interno. Tente novamente mais tarde.",
  );
  assert.ok(!JSON.stringify(envelope).includes('relation "users"'));
});

test("envelope: expose_internal revela a mensagem em ambiente de debug", () => {
  const envelope = toEnvelope(new Error("detalhe técnico"), {
    ...ctx,
    expose_internal: true,
  });

  assert.equal(envelope.error.message, "detalhe técnico");
});

test("envelope: publicMessage tem precedência sobre message", () => {
  const error = new AppError("forbidden", "scope reports:write ausente", {
    publicMessage: "Você não tem permissão para esta ação.",
  });
  const envelope = toEnvelope(error, ctx);

  assert.equal(
    envelope.error.message,
    "Você não tem permissão para esta ação.",
  );
});

test("envelope: detalhes de validação sobrevivem", () => {
  const envelope = toEnvelope(
    validationFailed([
      { field: "email", issue: "formato inválido" },
      { field: "age", issue: "deve ser inteiro" },
    ]),
    ctx,
  );

  assert.equal(envelope.error.code, "validation_failed");
  assert.equal(envelope.error.details.length, 2);
  assert.equal(httpStatusFor("validation_failed"), 422);
});

test("retryable: só rate_limited e upstream_error", () => {
  assert.equal(isRetryableCode("rate_limited"), true);
  assert.equal(isRetryableCode("upstream_error"), true);
  assert.equal(isRetryableCode("internal_error"), false);
  assert.equal(isRetryableCode("not_found"), false);
});

test("rateLimited: expõe Retry-After e é retryable", () => {
  const error = rateLimited(30);

  assert.equal(error.status, 429);
  assert.equal(error.retryable, true);
  assert.equal(error.headers?.["retry-after"], "30");
  assert.equal(toEnvelope(error, ctx).error.retryable, true);
});

test("asAppError: normaliza string e Error", () => {
  assert.equal(asAppError("falhou").code, "internal_error");
  assert.equal(asAppError(new TypeError("x")).code, "internal_error");
  assert.equal(asAppError(notFound()).code, "not_found");
});

test("AppError: status derivado do code", () => {
  assert.equal(new AppError("unauthorized", "x").status, 401);
  assert.equal(new AppError("conflict", "x").status, 409);
  assert.equal(new AppError("internal_error", "x").status, 500);
});

test("envelope: details de internal_error não vazam sem expose_internal", () => {
  const error = new AppError("internal_error", "falha no banco", {
    details: [{ field: "sql", issue: 'relation "users" does not exist' }],
  });

  const envelope = toEnvelope(error, ctx);
  assert.deepEqual(envelope.error.details, []);
  assert.ok(!JSON.stringify(envelope).includes("relation"));

  const exposed = toEnvelope(error, { ...ctx, expose_internal: true });
  assert.equal(exposed.error.details.length, 1);
});

test("method_not_allowed: code canônico para 405, não retryable", () => {
  assert.equal(httpStatusFor("method_not_allowed"), 405);
  assert.equal(isRetryableCode("method_not_allowed"), false);
  assert.equal(new AppError("method_not_allowed", "x").status, 405);
});

test("AppError: request_id viaja com o erro quando conhecido", () => {
  const error = new AppError("upstream_error", "x", { request_id: "req_9" });
  assert.equal(error.request_id, "req_9");
  assert.equal(new AppError("upstream_error", "x").request_id, undefined);
});

test("rateLimited: Retry-After inválido não vira header", () => {
  assert.equal(rateLimited(-5).headers, undefined);
  assert.equal(rateLimited(Number.NaN).headers, undefined);
  assert.equal(rateLimited(0).headers?.["retry-after"], "0");
});
