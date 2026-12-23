import assert from "node:assert/strict";
import test from "node:test";

import {
  err,
  isErr,
  isOk,
  mapError,
  mapResult,
  ok,
  tryCatch,
  tryCatchAsync,
  unwrap,
  unwrapOr,
} from "../src/result.ts";
import type { Result } from "../src/result.ts";

test("result: ok/err discriminam por `ok`", () => {
  const good = ok(42);
  const bad = err(new Error("falhou"));

  assert.equal(isOk(good), true);
  assert.equal(isErr(good), false);
  assert.equal(isOk(bad), false);
  assert.equal(isErr(bad), true);
  if (good.ok) assert.equal(good.value, 42);
  if (!bad.ok) assert.equal(bad.error.message, "falhou");
});

test("result: mapResult transforma só o caminho ok", () => {
  assert.deepEqual(
    mapResult(ok(2), (n) => n * 3),
    { ok: true, value: 6 },
  );

  const bad: Result<number, string> = err("sem saldo");
  let called = false;
  const mapped = mapResult(bad, (n: number) => {
    called = true;
    return n * 3;
  });
  assert.equal(called, false);
  assert.deepEqual(mapped, { ok: false, error: "sem saldo" });
});

test("result: mapError transforma só o caminho err", () => {
  assert.deepEqual(
    mapError(err("e1"), (e) => `contexto: ${e}`),
    { ok: false, error: "contexto: e1" },
  );
  assert.deepEqual(
    mapError(ok(7), () => "nunca"),
    { ok: true, value: 7 },
  );
});

test("result: unwrap devolve valor ou lança o erro original", () => {
  assert.equal(unwrap(ok("x")), "x");

  const boom = new Error("boom");
  assert.throws(
    () => unwrap(err(boom)),
    (error: unknown) => error === boom,
  );
});

test("result: unwrapOr usa fallback só no err", () => {
  assert.equal(unwrapOr(ok(1), 9), 1);
  assert.equal(unwrapOr(err("e"), 9), 9);
});

test("result: tryCatch captura throw síncrono sem perder o valor lançado", () => {
  assert.deepEqual(
    tryCatch(() => JSON.parse('{"a":1}') as unknown),
    { ok: true, value: { a: 1 } },
  );

  const bad = tryCatch(() => {
    throw "string lançada";
  });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.error, "string lançada");
});

test("result: tryCatchAsync captura rejeição", async () => {
  assert.deepEqual(await tryCatchAsync(async () => "pronto"), {
    ok: true,
    value: "pronto",
  });

  const bad = await tryCatchAsync(async () => {
    throw new Error("rede caiu");
  });
  assert.equal(bad.ok, false);
  if (!bad.ok)
    assert.ok(bad.error instanceof Error && bad.error.message === "rede caiu");
});
