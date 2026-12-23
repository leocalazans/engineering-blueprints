import assert from "node:assert/strict";
import test from "node:test";

import { EnvError, defineEnv } from "../src/env.ts";

const schema = {
  PORT: { type: "number", default: 3000, min: 1, max: 65535, integer: true },
  DATABASE_URL: { type: "url" },
  PUBLIC_URL: {
    type: "url",
    protocols: ["https:"],
    default: "https://example.com",
  },
  NODE_ENV: {
    type: "enum",
    values: ["development", "test", "production"],
    default: "development",
  },
  FEATURE_AI: { type: "boolean", default: false },
  LOG_LEVEL: {
    type: "string",
    default: "info",
    pattern: /^(debug|info|warn|error)$/,
  },
} as const;

test("env: aplica defaults e converte tipos", () => {
  const env = defineEnv(schema, { DATABASE_URL: "postgres://localhost/db" });

  assert.equal(env.PORT, 3000);
  assert.equal(typeof env.PORT, "number");
  assert.equal(env.NODE_ENV, "development");
  assert.equal(env.FEATURE_AI, false);
  assert.equal(env.DATABASE_URL, "postgres://localhost/db");
});

test("env: converte booleanos aceitos", () => {
  const env = defineEnv(schema, {
    DATABASE_URL: "https://db.example.com",
    FEATURE_AI: "yes",
  });
  assert.equal(env.FEATURE_AI, true);

  const off = defineEnv(schema, {
    DATABASE_URL: "https://db.example.com",
    FEATURE_AI: "0",
  });
  assert.equal(off.FEATURE_AI, false);
});

test("env: agrega todos os erros em vez de parar no primeiro", () => {
  assert.throws(
    () => defineEnv(schema, { PORT: "abc", LOG_LEVEL: "trace" }),
    (error: unknown) => {
      assert.ok(error instanceof EnvError);
      const keys = error.issues.map((issue) => issue.key).sort();
      assert.deepEqual(keys, ["DATABASE_URL", "LOG_LEVEL", "PORT"]);
      return true;
    },
  );
});

test("env: string vazia conta como ausente", () => {
  assert.throws(
    () => defineEnv(schema, { DATABASE_URL: "   " }),
    (error: unknown) =>
      error instanceof EnvError && error.issues[0]?.key === "DATABASE_URL",
  );
});

test("env: número fora do intervalo é rejeitado", () => {
  assert.throws(
    () => defineEnv(schema, { DATABASE_URL: "https://x.dev", PORT: "70000" }),
    (error: unknown) =>
      error instanceof EnvError && error.issues[0]?.issue.includes("65535"),
  );
});

test("env: url aceita connection string e respeita whitelist de protocolo", () => {
  const env = defineEnv(schema, {
    DATABASE_URL: "postgres://user:pass@localhost:5432/db",
    PUBLIC_URL: "https://app.example.com",
  });
  assert.equal(env.DATABASE_URL, "postgres://user:pass@localhost:5432/db");

  assert.throws(
    () =>
      defineEnv(schema, {
        DATABASE_URL: "postgres://x",
        PUBLIC_URL: "ftp://arquivo",
      }),
    (error: unknown) =>
      error instanceof EnvError &&
      error.issues.some((i) => i.issue.includes("https:")),
  );
});

test("env: enum restringe valores", () => {
  assert.throws(
    () =>
      defineEnv(schema, { DATABASE_URL: "https://x.dev", NODE_ENV: "staging" }),
    (error: unknown) =>
      error instanceof EnvError &&
      error.issues[0]?.issue.includes("development"),
  );
});

test("env: default inválido falha no boot igual a valor inválido", () => {
  const cases = [
    { X: { type: "enum", values: ["a", "b"], default: "c" } },
    { X: { type: "number", default: 99, min: 1, max: 10 } },
    { X: { type: "number", default: 1.5, integer: true } },
    { X: { type: "string", default: "ab", min_length: 4 } },
    { X: { type: "string", default: "trace", pattern: /^(debug|info)$/ } },
    { X: { type: "url", default: "não é url" } },
    {
      X: { type: "url", protocols: ["https:"], default: "http://example.com" },
    },
  ] as const;

  for (const badSchema of cases) {
    assert.throws(
      () => defineEnv(badSchema, {}),
      (error: unknown) =>
        error instanceof EnvError && error.issues[0]?.key === "X",
      JSON.stringify(badSchema),
    );
  }
});

test("env: pattern com flag global não alterna entre chamadas", () => {
  const globalSchema = { X: { type: "string", pattern: /^ok$/g } } as const;
  // RegExp global guarda lastIndex: sem reset, a segunda chamada reprovaria o mesmo valor.
  assert.equal(defineEnv(globalSchema, { X: "ok" }).X, "ok");
  assert.equal(defineEnv(globalSchema, { X: "ok" }).X, "ok");
  assert.equal(defineEnv(globalSchema, { X: "ok" }).X, "ok");
});

test("env: valor de campo secret não aparece na mensagem de erro", () => {
  assert.throws(
    () =>
      defineEnv({ FLAG: { type: "boolean", secret: true } } as const, {
        FLAG: "valor-secreto",
      }),
    (error: unknown) =>
      error instanceof EnvError && !error.message.includes("valor-secreto"),
  );
});
