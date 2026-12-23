import assert from "node:assert/strict";
import test from "node:test";

import { healthReport, httpStatusForReport, liveness } from "../src/health.ts";

const fixedNow = (): Date => new Date("2026-11-30T12:00:00.000Z");

test("health: tudo up produz status ok", async () => {
  const report = await healthReport({
    service: "api",
    version: "0.1.0",
    now: fixedNow,
    checks: [
      { name: "db", run: async () => {} },
      { name: "cache", critical: false, run: async () => {} },
    ],
  });

  assert.equal(report.status, "ok");
  assert.equal(report.at, "2026-11-30T12:00:00.000Z");
  assert.equal(report.checks.length, 2);
  assert.equal(httpStatusForReport(report), 200);
});

test("health: dependência crítica caída derruba o serviço", async () => {
  const report = await healthReport({
    service: "api",
    version: "0.1.0",
    now: fixedNow,
    checks: [
      {
        name: "db",
        run: async () => {
          throw new Error("ECONNREFUSED");
        },
      },
    ],
  });

  assert.equal(report.status, "down");
  assert.equal(httpStatusForReport(report), 503);
  assert.equal(report.checks[0]?.error, "ECONNREFUSED");
});

test("health: dependência não-crítica caída apenas degrada", async () => {
  const report = await healthReport({
    service: "api",
    version: "0.1.0",
    now: fixedNow,
    checks: [
      { name: "db", run: async () => {} },
      {
        name: "vector",
        critical: false,
        run: async () => {
          throw new Error("timeout");
        },
      },
    ],
  });

  assert.equal(report.status, "degraded");
  assert.equal(httpStatusForReport(report), 200);
});

test("health: check que ignora o signal é interrompido pelo timeout", async () => {
  const report = await healthReport({
    service: "api",
    version: "0.1.0",
    now: fixedNow,
    timeout_ms: 20,
    checks: [
      {
        name: "lento",
        run: () => new Promise<void>(() => {}),
      },
    ],
  });

  assert.equal(report.status, "down");
  assert.match(report.checks[0]?.error ?? "", /timeout/);
});

test("health: liveness não toca em dependência", () => {
  assert.deepEqual(liveness("api", "0.1.0"), {
    status: "ok",
    service: "api",
    version: "0.1.0",
  });
});

test("health: check pode se declarar degraded sem lançar", async () => {
  const report = await healthReport({
    service: "api",
    version: "0.1.0",
    now: fixedNow,
    checks: [
      { name: "db", run: async () => {} },
      // Crítica, mas respondendo devagar: degrada, não derruba (503 seria mentira).
      { name: "fila", run: async () => "degraded" as const },
    ],
  });

  assert.equal(report.status, "degraded");
  assert.equal(report.checks[1]?.status, "degraded");
  assert.equal(httpStatusForReport(report), 200);
});

test("health: uptime_s conta a partir de started_at", async () => {
  const report = await healthReport({
    service: "api",
    version: "0.1.0",
    now: fixedNow,
    started_at: performance.now() - 65_000,
    checks: [],
  });

  assert.ok(report.uptime_s >= 65);
});
