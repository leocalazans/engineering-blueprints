import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "@blueprints/kernel/errors";

import { DEFAULT_ROUTES } from "../src/config.ts";
import {
  isFallbackEligible,
  resolveCandidates,
  usableCandidates,
} from "../src/routing.ts";

test('routing: "auto" usa a fila da tarefa', () => {
  const candidates = resolveCandidates(DEFAULT_ROUTES, "auto", "summarize");

  assert.equal(candidates[0]?.provider, "openrouter");
  assert.equal(candidates[1]?.provider, "local");
});

test('routing: "auto" sem tarefa cai em chat', () => {
  const candidates = resolveCandidates(DEFAULT_ROUTES, "auto");
  assert.deepEqual(candidates, DEFAULT_ROUTES["chat"]);
});

test("routing: tarefa desconhecida cai em chat, não explode", () => {
  const candidates = resolveCandidates(DEFAULT_ROUTES, "auto", "traduzir");
  assert.deepEqual(candidates, DEFAULT_ROUTES["chat"]);
});

test('routing: modelo explícito usa "provider:model" (ids já têm barra)', () => {
  const candidates = resolveCandidates(
    DEFAULT_ROUTES,
    "openrouter:anthropic/claude-3.5-sonnet",
    "chat",
  );

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0]?.provider, "openrouter");
  assert.equal(candidates[0]?.model, "anthropic/claude-3.5-sonnet");
});

test("routing: modelo malformado devolve validation_failed", () => {
  for (const bad of [
    "deepseek/deepseek-chat",
    "sem-separador",
    ":modelo",
    "provider:",
  ]) {
    assert.throws(
      () => resolveCandidates(DEFAULT_ROUTES, bad, "chat"),
      (error: unknown) =>
        error instanceof AppError && error.code === "validation_failed",
      bad,
    );
  }
});

test("routing: só upstream_error e rate_limited habilitam fallback", () => {
  assert.equal(isFallbackEligible(new AppError("upstream_error", "x")), true);
  assert.equal(isFallbackEligible(new AppError("rate_limited", "x")), true);
  assert.equal(isFallbackEligible(new AppError("bad_request", "x")), false);
  assert.equal(
    isFallbackEligible(new AppError("validation_failed", "x")),
    false,
  );
  assert.equal(isFallbackEligible(new Error("genérico")), false);
  assert.equal(isFallbackEligible("string"), false);
});

test("routing: usableCandidates descarta provider não configurado", () => {
  const usable = usableCandidates(
    DEFAULT_ROUTES["chat"] ?? [],
    (id) => id === "local",
  );
  assert.deepEqual(
    usable.map((c) => c.provider),
    ["local"],
  );
});
