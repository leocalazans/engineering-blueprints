import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { Readable } from "node:stream";
import test from "node:test";

import { AppError, rateLimited } from "@blueprints/kernel/errors";

import type { AppKeyRecord } from "../src/config.ts";
import {
  authenticate,
  headerFor,
  readJsonBody,
  requestIdOf,
  statusFor,
} from "../src/http.ts";

function fakeReq(headers: Record<string, string>, body = ""): IncomingMessage {
  const req = Readable.from(
    body.length > 0 ? [Buffer.from(body)] : [],
  ) as unknown as IncomingMessage & {
    headers: Record<string, string>;
  };
  req.headers = headers;
  return req;
}

const keys: readonly AppKeyRecord[] = [
  {
    key: "app_key_with_scope_0001",
    app_id: "web",
    tenant_id: "t1",
    scopes: ["chat"],
    budget_usd: 1,
  },
];

test("http: requestIdOf aceita id seguro e regenera id com caractere inválido", () => {
  assert.equal(
    requestIdOf(fakeReq({ "x-request-id": "req_abc-123.4" })),
    "req_abc-123.4",
  );
  // Espaço/controle no id ecoado em header quebraria writeHead: regenera.
  assert.match(
    requestIdOf(fakeReq({ "x-request-id": "req com espaço" })),
    /^req_/,
  );
  assert.match(
    requestIdOf(fakeReq({ "x-request-id": "x".repeat(200) })),
    /^req_/,
  );
  assert.match(requestIdOf(fakeReq({})), /^req_/);
});

test("http: authenticate aceita scheme Bearer case-insensitive", () => {
  assert.equal(
    authenticate(
      fakeReq({ authorization: "bearer app_key_with_scope_0001" }),
      keys,
    ).app_id,
    "web",
  );
  assert.throws(
    () =>
      authenticate(
        fakeReq({ authorization: "Bearer chave_errada_000000" }),
        keys,
      ),
    (error: unknown) =>
      error instanceof AppError && error.code === "unauthorized",
  );
});

test("http: readJsonBody rejeita vazio, JSON inválido e corpo acima do limite", async () => {
  await assert.rejects(readJsonBody(fakeReq({}, "")), /Corpo vazio/);
  await assert.rejects(readJsonBody(fakeReq({}, "{quebrado")), /JSON inválido/);
  await assert.rejects(
    readJsonBody(fakeReq({}, `"${"x".repeat(1_100_000)}"`)),
    /excede/,
  );
  assert.deepEqual(await readJsonBody(fakeReq({}, '{"a":1}')), { a: 1 });
});

test("http: statusFor/headerFor derivam do AppError", () => {
  assert.equal(statusFor(rateLimited(5)), 429);
  assert.equal(headerFor(rateLimited(5))["retry-after"], "5");
  assert.equal(statusFor(new Error("x")), 500);
  assert.deepEqual(headerFor(new Error("x")), {});
});
