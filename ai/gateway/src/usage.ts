/**
 * Contabilidade de custo por tenant.
 *
 * Implementação em memória: correta para um processo e para provar o contrato.
 * Em produção, o mesmo `UsageLedger` é implementado sobre Postgres/Redis — a interface é
 * o que importa, e ela é pequena de propósito.
 *
 * @module @blueprints/ai-gateway/usage
 */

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

const round = (value: number): number => Math.round(value * 1_000_000) / 1_000_000;

export function periodOf(at: Date): string {
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function createMemoryLedger(now: () => Date = () => new Date()): MemoryLedger {
  const entries: UsageEntry[] = [];

  function inPeriod(entry: UsageEntry, period: string): boolean {
    return entry.at.slice(0, 7) === period;
  }

  function add(bucket: Record<string, UsageBucket>, key: string, entry: UsageEntry): void {
    const current = bucket[key] ?? { requests: 0, cost_usd: 0, tokens: 0 };
    bucket[key] = {
      requests: current.requests + 1,
      cost_usd: round(current.cost_usd + entry.cost_usd),
      tokens: current.tokens + entry.input_tokens + entry.output_tokens,
    };
  }

  return {
    get entries() {
      return entries;
    },

    spent(tenantId: string, at: Date = now()): number {
      const period = periodOf(at);
      let total = 0;
      for (const entry of entries) {
        if (entry.tenant_id === tenantId && inPeriod(entry, period)) total += entry.cost_usd;
      }
      return round(total);
    },

    record(entry: UsageEntry): void {
      entries.push(entry);
    },

    summary(tenantId: string, at: Date = now()): UsageSummary {
      const period = periodOf(at);
      const scoped = entries.filter((entry) => entry.tenant_id === tenantId && inPeriod(entry, period));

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
        add(byTask, entry.task ?? 'unlabeled', entry);
        add(byApp, entry.app_id, entry);
      }

      return {
        tenant_id: tenantId,
        period,
        total_cost_usd: round(cost),
        requests: scoped.length,
        input_tokens: input,
        output_tokens: output,
        by_model: byModel,
        by_task: byTask,
        by_app: byApp,
      };
    },
  };
}
