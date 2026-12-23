/**
 * Contabilidade de custo por tenant.
 *
 * Duas implementações do mesmo contrato `UsageLedger`:
 *
 * - `createSqliteLedger` (padrão do servidor): `node:sqlite` em arquivo, sobrevive a
 *   restart, WAL + `synchronous=FULL`. Sem dependência externa — o Node >= 24 já traz.
 *   Limite honesto: um arquivo SQLite serve **um processo escritor** (várias réplicas do
 *   gateway pedem Postgres/Redis atrás da mesma interface).
 * - `createMemoryLedger`: testes e `LEDGER_PATH=:memory:`; perde tudo no restart.
 *
 * @module @blueprints/ai-gateway/usage
 */

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface UsageEntry {
  readonly at: string;
  readonly tenant_id: string;
  readonly app_id: string;
  readonly task: string | null;
  readonly provider: string;
  readonly model: string;
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cost_usd: number;
}

export interface UsageBucket {
  readonly requests: number;
  readonly cost_usd: number;
  readonly tokens: number;
}

export interface UsageSummary {
  readonly tenant_id: string;
  /** `YYYY-MM` */
  readonly period: string;
  readonly total_cost_usd: number;
  readonly requests: number;
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly by_model: Readonly<Record<string, UsageBucket>>;
  readonly by_task: Readonly<Record<string, UsageBucket>>;
  readonly by_app: Readonly<Record<string, UsageBucket>>;
}

export interface UsageLedger {
  /** Gasto acumulado do tenant no mês corrente, em USD. */
  spent(tenantId: string, at?: Date): number;
  record(entry: UsageEntry): void;
  summary(tenantId: string, at?: Date): UsageSummary;
}

export interface MemoryLedger extends UsageLedger {
  readonly entries: readonly UsageEntry[];
}

const round = (value: number): number =>
  Math.round(value * 1_000_000) / 1_000_000;

export function periodOf(at: Date): string {
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;
}

function inPeriod(entry: UsageEntry, period: string): boolean {
  // Período é o mês UTC do instante: slice(0,7) erraria com offset no timestamp.
  const at = new Date(entry.at);
  return !Number.isNaN(at.getTime()) && periodOf(at) === period;
}

function add(
  bucket: Record<string, UsageBucket>,
  key: string,
  entry: UsageEntry,
): void {
  const current = bucket[key] ?? { requests: 0, cost_usd: 0, tokens: 0 };
  bucket[key] = {
    requests: current.requests + 1,
    // Sem arredondar por lançamento: custo sub-micro somaria zero para sempre.
    // O arredondamento acontece uma vez, na saída do summary.
    cost_usd: current.cost_usd + entry.cost_usd,
    tokens: current.tokens + entry.input_tokens + entry.output_tokens,
  };
}

function rounded(
  bucket: Record<string, UsageBucket>,
): Record<string, UsageBucket> {
  const out: Record<string, UsageBucket> = {};
  for (const [key, value] of Object.entries(bucket)) {
    out[key] = { ...value, cost_usd: round(value.cost_usd) };
  }
  return out;
}

/** Agregação única: memória e SQLite devolvem exatamente o mesmo summary. */
function summarize(
  tenantId: string,
  period: string,
  scoped: readonly UsageEntry[],
): UsageSummary {
  const byModel: Record<string, UsageBucket> = {};
  const byTask: Record<string, UsageBucket> = {};
  const byApp: Record<string, UsageBucket> = {};
  let cost = 0;
  let input = 0;
  let output = 0;

  for (const entry of scoped) {
    cost += entry.cost_usd;
    input += entry.input_tokens;
    output += entry.output_tokens;
    add(byModel, entry.model, entry);
    add(byTask, entry.task ?? "unlabeled", entry);
    add(byApp, entry.app_id, entry);
  }

  return {
    tenant_id: tenantId,
    period,
    total_cost_usd: round(cost),
    requests: scoped.length,
    input_tokens: input,
    output_tokens: output,
    by_model: rounded(byModel),
    by_task: rounded(byTask),
    by_app: rounded(byApp),
  };
}

export function createMemoryLedger(
  now: () => Date = () => new Date(),
): MemoryLedger {
  const entries: UsageEntry[] = [];

  return {
    get entries() {
      return [...entries];
    },

    spent(tenantId: string, at: Date = now()): number {
      const period = periodOf(at);
      let total = 0;
      for (const entry of entries) {
        if (entry.tenant_id === tenantId && inPeriod(entry, period))
          total += entry.cost_usd;
      }
      return round(total);
    },

    record(entry: UsageEntry): void {
      entries.push(entry);
    },

    summary(tenantId: string, at: Date = now()): UsageSummary {
      const period = periodOf(at);
      return summarize(
        tenantId,
        period,
        entries.filter(
          (entry) => entry.tenant_id === tenantId && inPeriod(entry, period),
        ),
      );
    },
  };
}

export interface SqliteLedger extends UsageLedger {
  readonly path: string;
  close(): void;
}

/**
 * Ledger persistente em SQLite (`node:sqlite`, sem dependência).
 *
 * Cada `record` é um INSERT síncrono antes de a resposta sair: se o processo cair
 * depois de responder, o custo já está no arquivo. `period` é gravado na escrita
 * (mês UTC) para a consulta do mês ser índice, não varredura com parse de data.
 */
export function createSqliteLedger(
  path: string,
  now: () => Date = () => new Date(),
): SqliteLedger {
  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS usage_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      period TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      app_id TEXT NOT NULL,
      task TEXT,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      cost_usd REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_usage_tenant_period
      ON usage_entries (tenant_id, period);
  `);

  const insert = db.prepare(
    `INSERT INTO usage_entries
       (at, period, tenant_id, app_id, task, provider, model, input_tokens, output_tokens, cost_usd)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const sumStmt = db.prepare(
    "SELECT COALESCE(SUM(cost_usd), 0) AS total FROM usage_entries WHERE tenant_id = ? AND period = ?",
  );
  const rowsStmt = db.prepare(
    `SELECT at, tenant_id, app_id, task, provider, model, input_tokens, output_tokens, cost_usd
       FROM usage_entries WHERE tenant_id = ? AND period = ? ORDER BY id`,
  );

  let closed = false;

  return {
    path,

    spent(tenantId: string, at: Date = now()): number {
      const row = sumStmt.get(tenantId, periodOf(at)) as { total: number };
      return round(row.total);
    },

    record(entry: UsageEntry): void {
      const at = new Date(entry.at);
      insert.run(
        entry.at,
        Number.isNaN(at.getTime()) ? periodOf(now()) : periodOf(at),
        entry.tenant_id,
        entry.app_id,
        entry.task,
        entry.provider,
        entry.model,
        entry.input_tokens,
        entry.output_tokens,
        entry.cost_usd,
      );
    },

    summary(tenantId: string, at: Date = now()): UsageSummary {
      const period = periodOf(at);
      const rows = rowsStmt.all(tenantId, period) as unknown as UsageEntry[];
      return summarize(tenantId, period, rows);
    },

    close(): void {
      if (closed) return;
      closed = true;
      db.close();
    },
  };
}
