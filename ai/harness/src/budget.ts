/**
 * Budget por tenant com usage medido e teto enforced.
 *
 * Não é contador decorativo: `assertWithinBudget` roda ANTES da chamada
 * (com reserva) e cada resposta grava o usage real no ledger. Estourou =
 * `quota_exceeded` do kernel, antes de gastar. BYOK pode ficar fora do
 * teto da casa (`exempt_tenants`/limite undefined), mas o usage continua
 * medido — sem medição não há atribuição de custo.
 *
 * Ledger em memória é o default provado; produção implementa a mesma
 * interface sobre o banco/ledger comercial existente.
 *
 * @module @blueprints/ai-harness/budget
 */

import { quotaExceeded } from "@blueprints/kernel/errors";
import type { ModelUsage } from "./types.ts";

export interface UsageEntry {
  readonly tenant_id: string;
  readonly at: string;
  readonly period: string;
  readonly model_id: string;
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cost_usd: number;
  readonly byok: boolean;
}

export interface UsageLedger {
  readonly record: (entry: UsageEntry) => Promise<void> | void;
  readonly spentUsd: (
    tenantId: string,
    period: string,
  ) => Promise<number> | number;
  readonly entries: (tenantId: string) => readonly UsageEntry[];
}

export function periodOf(date: Date = new Date()): string {
  return date.toISOString().slice(0, 7); // YYYY-MM em UTC
}

export class InMemoryUsageLedger implements UsageLedger {
  readonly #entries: UsageEntry[] = [];

  record(entry: UsageEntry): void {
    this.#entries.push(entry);
  }

  spentUsd(tenantId: string, period: string): number {
    const total = this.#entries
      .filter(
        (entry) => entry.tenant_id === tenantId && entry.period === period,
      )
      .reduce((sum, entry) => sum + entry.cost_usd, 0);
    return Math.round(total * 1e6) / 1e6;
  }

  entries(tenantId: string): readonly UsageEntry[] {
    return this.#entries.filter((entry) => entry.tenant_id === tenantId);
  }
}

export interface TenantBudget {
  readonly ledger: UsageLedger;
  /** Teto mensal em USD. `undefined` = sem teto (ex.: BYOK), mas mede igual. */
  readonly limit_usd_month?: number;
  /** Reserva por chamada: o teto considera gasto + reserva antes de chamar. */
  readonly reserve_usd_per_call?: number;
  readonly byok?: boolean;
  readonly model_id?: string;
  readonly now?: () => Date;
}

/** Lança `quota_exceeded` se gasto do mês + reserva passar do teto. */
export async function assertWithinBudget(
  budget: TenantBudget,
  tenantId: string,
): Promise<void> {
  if (budget.limit_usd_month === undefined) return;
  const period = periodOf(budget.now?.() ?? new Date());
  const spent = await budget.ledger.spentUsd(tenantId, period);
  const reserve = budget.reserve_usd_per_call ?? 0;
  if (spent + reserve > budget.limit_usd_month) {
    throw quotaExceeded(
      `Tenant ${tenantId} estourou o teto de IA do mês: gasto US$ ${spent.toFixed(6)} + reserva US$ ${reserve.toFixed(6)} > teto US$ ${budget.limit_usd_month.toFixed(6)} (${period}).`,
    );
  }
}

export async function recordUsage(
  budget: TenantBudget,
  tenantId: string,
  usage: ModelUsage,
): Promise<void> {
  const now = budget.now?.() ?? new Date();
  await budget.ledger.record({
    tenant_id: tenantId,
    at: now.toISOString(),
    period: periodOf(now),
    model_id: budget.model_id ?? "desconhecido",
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    cost_usd: usage.cost_usd,
    byok: budget.byok ?? false,
  });
}
