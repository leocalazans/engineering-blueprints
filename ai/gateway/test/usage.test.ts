import assert from "node:assert/strict";
import test from "node:test";

import { createMemoryLedger, periodOf } from "../src/usage.ts";
import type { UsageEntry } from "../src/usage.ts";

const AT = new Date("2026-11-30T12:00:00.000Z");

function entry(overrides: Partial<UsageEntry> = {}): UsageEntry {
  return {
    at: AT.toISOString(),
    tenant_id: "t1",
    app_id: "web",
    task: "chat",
    provider: "openrouter",
    model: "deepseek/deepseek-chat-v3",
    input_tokens: 100,
    output_tokens: 50,
    cost_usd: 0.002,
    ...overrides,
  };
}

test("usage: periodOf em UTC", () => {
  assert.equal(periodOf(new Date("2026-01-05T00:00:00Z")), "2026-01");
  assert.equal(periodOf(new Date("2026-12-31T23:59:59Z")), "2026-12");
});

test("usage: gasto soma apenas o tenant e o mês corrente", () => {
  const ledger = createMemoryLedger(() => AT);
  ledger.record(entry({ cost_usd: 0.5 }));
  ledger.record(entry({ cost_usd: 0.25, tenant_id: "t2" }));
  ledger.record(entry({ cost_usd: 9, at: "2026-10-01T00:00:00.000Z" }));

  assert.equal(ledger.spent("t1", AT), 0.5);
  assert.equal(ledger.spent("t2", AT), 0.25);
});

test("usage: summary agrega por modelo, tarefa e app", () => {
  const ledger = createMemoryLedger(() => AT);
  ledger.record(entry({ cost_usd: 0.1, task: "chat" }));
  ledger.record(
    entry({ cost_usd: 0.2, task: "extract", model: "openai/gpt-4o-mini" }),
  );
  ledger.record(entry({ cost_usd: 0.3, app_id: "mobile" }));

  const summary = ledger.summary("t1", AT);

  assert.equal(summary.requests, 3);
  assert.equal(summary.total_cost_usd, 0.6);
  assert.equal(summary.input_tokens, 300);
  assert.equal(summary.output_tokens, 150);
  assert.equal(summary.by_model["deepseek/deepseek-chat-v3"]?.requests, 2);
  assert.equal(summary.by_model["openai/gpt-4o-mini"]?.cost_usd, 0.2);
  assert.equal(summary.by_task["extract"]?.requests, 1);
  assert.equal(summary.by_app["mobile"]?.cost_usd, 0.3);
  assert.equal(summary.period, "2026-11");
});

test("usage: custo é arredondado para 6 casas (sem drift de float)", () => {
  const ledger = createMemoryLedger(() => AT);
  for (let i = 0; i < 3; i += 1) ledger.record(entry({ cost_usd: 0.1 }));

  assert.equal(ledger.spent("t1", AT), 0.3);
});

test("usage: tenant sem uso devolve zero, não undefined", () => {
  const ledger = createMemoryLedger(() => AT);
  const summary = ledger.summary("inexistente", AT);

  assert.equal(summary.requests, 0);
  assert.equal(summary.total_cost_usd, 0);
  assert.deepEqual(summary.by_model, {});
});

test("usage: bucket não perde custo sub-micro por arredondar a cada lançamento", () => {
  const ledger = createMemoryLedger(() => AT);
  for (let i = 0; i < 3; i += 1) ledger.record(entry({ cost_usd: 0.0000004 }));

  const summary = ledger.summary("t1", AT);
  assert.equal(summary.total_cost_usd, 0.000001);
  assert.equal(
    summary.by_model["deepseek/deepseek-chat-v3"]?.cost_usd,
    summary.total_cost_usd,
  );
});

test("usage: período é o mês UTC do instante, mesmo com offset no timestamp", () => {
  const ledger = createMemoryLedger(() => AT);
  // 2026-12-01T01:00+03:00 = 2026-11-30T22:00Z: pertence a novembro (UTC).
  ledger.record(entry({ at: "2026-12-01T01:00:00.000+03:00", cost_usd: 0.7 }));

  assert.equal(ledger.spent("t1", AT), 0.7);
});

test("usage: entries exposto é cópia, não o array interno", () => {
  const ledger = createMemoryLedger(() => AT);
  ledger.record(entry());
  (ledger.entries as UsageEntry[]).push(entry({ cost_usd: 99 }));

  assert.equal(ledger.spent("t1", AT), 0.002);
});
