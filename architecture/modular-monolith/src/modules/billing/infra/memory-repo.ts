/** Infra do billing: repositório em memória, privado ao módulo. */
import type { Invoice } from "../domain/invoice.ts";

export interface BillingRepository {
  /** Grava se ainda não existir cobrança para o pedido. Devolve a vigente. */
  readonly saveIfAbsent: (invoice: Invoice) => {
    readonly invoice: Invoice;
    readonly created: boolean;
  };
  readonly listByTenant: (tenantId: string) => readonly Invoice[];
  readonly findByOrder: (
    tenantId: string,
    orderId: string,
  ) => Invoice | undefined;
}

export class MemoryBillingRepository implements BillingRepository {
  readonly #byOrder = new Map<string, Invoice>();

  saveIfAbsent(invoice: Invoice): {
    readonly invoice: Invoice;
    readonly created: boolean;
  } {
    const key = `${invoice.tenant_id}:${invoice.order_id}`;
    const existing = this.#byOrder.get(key);
    if (existing !== undefined) return { invoice: existing, created: false };
    this.#byOrder.set(key, invoice);
    return { invoice, created: true };
  }

  listByTenant(tenantId: string): readonly Invoice[] {
    return [...this.#byOrder.values()].filter(
      (invoice) => invoice.tenant_id === tenantId,
    );
  }

  findByOrder(tenantId: string, orderId: string): Invoice | undefined {
    return this.#byOrder.get(`${tenantId}:${orderId}`);
  }
}
