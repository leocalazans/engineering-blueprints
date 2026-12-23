import assert from "node:assert/strict";
import test from "node:test";

import { createLogger, redact, silentLogger } from "../src/logger.ts";

function collector(): { lines: string[]; sink: (line: string) => void } {
  const lines: string[] = [];
  return { lines, sink: (line) => lines.push(line) };
}

test("logger: NDJSON com campos de contrato", () => {
  const { lines, sink } = collector();
  const logger = createLogger({
    service: "api",
    version: "0.1.0",
    sink,
    now: () => new Date("2026-11-30T12:00:00.000Z"),
  });

  logger.info("pedido criado", { order_id: "ord_1", tenant_id: "t1" });

  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
  assert.equal(record["level"], "info");
  assert.equal(record["time"], "2026-11-30T12:00:00.000Z");
  assert.equal(record["service"], "api");
  assert.equal(record["version"], "0.1.0");
  assert.equal(record["msg"], "pedido criado");
  assert.equal(record["order_id"], "ord_1");
});

test("logger: respeita nível mínimo", () => {
  const { lines, sink } = collector();
  const logger = createLogger({
    service: "api",
    version: "0",
    level: "warn",
    sink,
  });

  logger.debug("nao aparece");
  logger.info("nao aparece");
  logger.warn("aparece");

  assert.equal(lines.length, 1);
});

test("logger: child acumula campos", () => {
  const { lines, sink } = collector();
  const logger = createLogger({ service: "api", version: "0", sink }).child({
    request_id: "req_1",
  });

  logger.error("falhou", { code: "internal_error" });
  const record = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;

  assert.equal(record["request_id"], "req_1");
  assert.equal(record["code"], "internal_error");
});

test("logger: redige chaves sensíveis em profundidade", () => {
  const redacted = redact({
    authorization: "Bearer abc",
    nested: { apiKey: "sk-123", password: "x", visible: 1 },
    list: [{ token: "t" }],
  });

  assert.equal(redacted["authorization"], "[redacted]");
  assert.deepEqual(redacted["nested"], {
    apiKey: "[redacted]",
    password: "[redacted]",
    visible: 1,
  });
  assert.deepEqual(redacted["list"], [{ token: "[redacted]" }]);
});

test("logger: serializa Error de forma útil", () => {
  const redacted = redact({ error: new TypeError("quebrou") }) as {
    error: Record<string, unknown>;
  };
  assert.equal(redacted.error["name"], "TypeError");
  assert.equal(redacted.error["message"], "quebrou");
});

test("logger: silencioso não escreve", () => {
  assert.doesNotThrow(() => silentLogger().child({ a: 1 }).info("x"));
});

test("logger: campo do chamador não sobrescreve o contrato da linha", () => {
  const { lines, sink } = collector();
  const logger = createLogger({ service: "api", version: "0.1.0", sink });

  logger.info("msg real", {
    level: "error",
    msg: "forjado",
    service: "outro",
    time: "ontem",
  });

  const record = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
  assert.equal(record["level"], "info");
  assert.equal(record["msg"], "msg real");
  assert.equal(record["service"], "api");
  assert.notEqual(record["time"], "ontem");
});

test("logger: BigInt e circular não derrubam quem loga", () => {
  const { lines, sink } = collector();
  const logger = createLogger({ service: "api", version: "0", sink });
  const circular: Record<string, unknown> = { nome: "loop" };
  circular["self"] = circular;

  assert.doesNotThrow(() =>
    logger.info("valores estranhos", { total: 10n, circular }),
  );
  const record = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
  assert.equal(record["total"], "10");
});

test("logger: redige private_key/access_key/bearer e preserva code/cause do Error", () => {
  const cause = new Error("conexão recusada");
  const error = Object.assign(
    new Error("falha ao chamar provider", { cause }),
    {
      code: "upstream_error",
    },
  );
  const redacted = redact({
    private_key: "-----BEGIN",
    access_key: "AKIA",
    bearer: "abc",
    error,
  }) as Record<string, unknown>;

  assert.equal(redacted["private_key"], "[redacted]");
  assert.equal(redacted["access_key"], "[redacted]");
  assert.equal(redacted["bearer"], "[redacted]");
  const serialized = redacted["error"] as Record<string, unknown>;
  assert.equal(serialized["code"], "upstream_error");
  assert.equal(
    (serialized["cause"] as Record<string, unknown>)["message"],
    "conexão recusada",
  );
});
