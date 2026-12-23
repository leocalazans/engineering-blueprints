import assert from "node:assert/strict";
import test from "node:test";

import {
  assertNotExpired,
  assertScope,
  assertTenant,
  isExpired,
  parseClaims,
  scopeMatches,
} from "../src/auth.ts";
import { AppError } from "../src/errors.ts";

const NOW = 1_800_000_000;

function claims(
  overrides: Record<string, unknown> = {},
): ReturnType<typeof parseClaims> {
  return parseClaims({
    sub: "user_1",
    tenant_id: "tenant_a",
    scopes: ["reports:read", "billing:write"],
    exp: NOW + 3600,
    iss: "https://auth.local",
    ...overrides,
  });
}

test("claims: payload válido é normalizado", () => {
  const c = claims();
  assert.equal(c.sub, "user_1");
  assert.equal(c.tenant_id, "tenant_a");
  assert.deepEqual(c.scopes, ["reports:read", "billing:write"]);
});

test("claims: campos obrigatórios ausentes lançam unauthorized", () => {
  for (const missing of ["sub", "tenant_id", "exp", "iss"]) {
    assert.throws(
      () => {
        const payload: Record<string, unknown> = {
          sub: "u",
          tenant_id: "t",
          exp: NOW,
          iss: "i",
        };
        delete payload[missing];
        parseClaims(payload);
      },
      (error: unknown) =>
        error instanceof AppError && error.code === "unauthorized",
      `faltando ${missing}`,
    );
  }
});

test("claims: scopes inválidos não viram TypeError", () => {
  assert.throws(
    () => claims({ scopes: "reports:read" }),
    (error: unknown) =>
      error instanceof AppError && error.code === "unauthorized",
  );
});

test("scopeMatches: exato, wildcard total e wildcard de prefixo", () => {
  assert.equal(scopeMatches("reports:read", "reports:read"), true);
  assert.equal(scopeMatches("*", "qualquer:coisa"), true);
  assert.equal(scopeMatches("reports:*", "reports:delete"), true);
  assert.equal(scopeMatches("reports:*", "reports"), false);
  assert.equal(scopeMatches("report:*", "reports:read"), false);
});

test("assertScope: all exige todos, any exige um", () => {
  const c = claims();
  assert.doesNotThrow(() => assertScope(c, ["reports:read", "billing:write"]));
  assert.throws(
    () => assertScope(c, ["reports:read", "admin:root"]),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === "forbidden" &&
      error.details.some((d) => d.meta?.["scope"] === "admin:root"),
  );
  assert.doesNotThrow(() =>
    assertScope(c, ["admin:root", "reports:read"], "any"),
  );
});

test("assertTenant: tenant diferente responde como não encontrado (sem vazar existência)", () => {
  const c = claims();
  assert.doesNotThrow(() => assertTenant(c, "tenant_a"));
  // Code e status também são not_found: um 403 aqui revelaria que o recurso existe.
  assert.throws(
    () => assertTenant(c, "tenant_b"),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === "not_found" &&
      error.status === 404 &&
      error.message === "Recurso não encontrado.",
  );
});

test("expiração: compara com tolerância de relógio", () => {
  const c = claims({ exp: NOW + 10 });
  assert.equal(isExpired(c, NOW), false);
  assert.equal(isExpired(c, NOW + 11), true);
  assert.doesNotThrow(() => assertNotExpired(c, NOW));
  // 10s de expiração ainda caem na tolerância de 30s de relógio
  assert.doesNotThrow(() => assertNotExpired(claims({ exp: NOW - 10 }), NOW));
  assert.throws(
    () => assertNotExpired(claims({ exp: NOW - 60 }), NOW),
    (error: unknown) =>
      error instanceof AppError && error.code === "unauthorized",
  );
});

test("scopeMatches: wildcard não concede ação vazia nem prefixo vazio", () => {
  assert.equal(scopeMatches("reports:*", "reports:"), false);
  assert.equal(scopeMatches(":*", ":read"), false);
  assert.equal(scopeMatches("reports:*", "reports:read:extra"), true);
});

test("claims: payload array, iat não-finito e scope vazio são unauthorized", () => {
  for (const payload of [
    [],
    { sub: "u", tenant_id: "t", exp: NOW, iss: "i", iat: Number.NaN },
    { sub: "u", tenant_id: "t", exp: NOW, iss: "i", scopes: [""] },
    { sub: "  ", tenant_id: "t", exp: NOW, iss: "i" },
  ]) {
    assert.throws(
      () => parseClaims(payload),
      (error: unknown) =>
        error instanceof AppError && error.code === "unauthorized",
    );
  }
});
