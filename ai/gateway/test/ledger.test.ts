import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { createMemoryLedger, createSqliteLedger } from "../src/usage.ts";
import type { UsageEntry } from "../src/usage.ts";
import { DAY, postJson, startGateway, CHAT_BODY } from "./harness.ts";
import type { ProviderAdapter } from "../src/providers/types.ts";

function entry(overrides: Partial<UsageEntry> = {}): UsageEntry {
  return {
    at: DAY.toISOString(),
    tenant_id: "tenant_a",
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

function tempLedgerPath(): { dir: string; path: string } {
  // Dentro do pacote (não os.tmpdir): o teste não depende do /tmp do ambiente.
  const dir = mkdtempSync(
    join(dirname(fileURLToPath(import.meta.url)), ".tmp-ledger-"),
  );
  return { dir, path: join(dir, "nested", "usage.sqlite") };
}

test("ledger sqlite: sobrevive a restart (fecha e reabre o mesmo arquivo)", () => {
  const { dir, path } = tempLedgerPath();
  try {
    const first = createSqliteLedger(path, () => DAY);
    first.record(entry({ cost_usd: 0.5 }));
    first.record(
      entry({ cost_usd: 0.25, task: "embed", model: "nomic-embed-text" }),
    );
    first.record(entry({ cost_usd: 9, tenant_id: "tenant_b" }));
    first.close();

    // "Restart": instância nova, mesmo arquivo, sem estado em memória compartilhado.
    const second = createSqliteLedger(path, () => DAY);
    assert.equal(second.spent("tenant_a", DAY), 0.75);
    assert.equal(second.spent("tenant_b", DAY), 9);
    const summary = second.summary("tenant_a", DAY);
    assert.equal(summary.requests, 2);
    assert.equal(summary.by_task["embed"]?.cost_usd, 0.25);
    assert.equal(summary.by_model["nomic-embed-text"]?.requests, 1);
    second.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ledger sqlite: summary idêntico ao de memória para os mesmos lançamentos", () => {
  const { dir, path } = tempLedgerPath();
  try {
    const memory = createMemoryLedger(() => DAY);
    const sqlite = createSqliteLedger(path, () => DAY);
    const entries = [
      entry({ cost_usd: 0.0000004 }),
      entry({ cost_usd: 0.1, task: null, app_id: "mobile" }),
      entry({ cost_usd: 0.2, at: "2026-10-01T00:00:00.000Z" }),
      entry({ cost_usd: 0.3, at: "2026-12-01T01:00:00.000+03:00" }),
    ];
    for (const item of entries) {
      memory.record(item);
      sqlite.record(item);
    }
    assert.deepEqual(
      sqlite.summary("tenant_a", DAY),
      memory.summary("tenant_a", DAY),
    );
    assert.equal(sqlite.spent("tenant_a", DAY), memory.spent("tenant_a", DAY));
    sqlite.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ledger sqlite: gateway novo sobre o mesmo arquivo enxerga o gasto (budget vale após restart)", async () => {
  const { dir, path } = tempLedgerPath();
  const adapter: ProviderAdapter = {
    id: "openrouter",
    supports_streaming: true,
    async chat(request) {
      return {
        model: request.model,
        message: { role: "assistant", content: [{ type: "text", text: "oi" }] },
        finish_reason: "stop",
        usage: { input_tokens: 10, output_tokens: 5, cost_usd: 0.01 },
        latency_ms: 1,
      };
    },
    async *stream() {
      yield { type: "done", id: "x", model: "m" };
    },
  };
  try {
    const ledger1 = createSqliteLedger(path, () => DAY);
    const first = await startGateway([adapter], { ledger: ledger1 });
    const response = await postJson(
      first.url,
      "/v1/chat",
      "app_key_with_scope_0001",
      CHAT_BODY,
    );
    assert.equal(response.status, 200);
    await response.text();
    await first.close();
    ledger1.close();

    const ledger2 = createSqliteLedger(path, () => DAY);
    const second = await startGateway([adapter], { ledger: ledger2 });
    const usage = await fetch(`${second.url}/v1/usage`, {
      headers: { authorization: "Bearer app_key_with_scope_0001" },
    });
    const payload = (await usage.json()) as {
      total_cost_usd: number;
      requests: number;
    };
    assert.equal(payload.total_cost_usd, 0.01);
    assert.equal(payload.requests, 1);
    await second.close();
    ledger2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
