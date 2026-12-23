/**
 * Domínio do módulo billing: cobrança gerada a partir de pedido.
 * Idempotência por `order_id`: reentrega do evento não cobra duas vezes.
 */
import { validationFailed } from "@blueprints/kernel/errors";

export interface Invoice {
  readonly id: string;
  readonly tenant_id: string;
  readonly order_id: string;
  readonly amount_cents: number;
  readonly status: "pending" | "paid";
  readonly created_at: string;
}

export function createInvoice(input: {
  readonly id: string;
  readonly tenant_id: string;
  readonly order_id: string;
  readonly amount_cents: number;
}): Invoice {
  if (!Number.isInteger(input.amount_cents) || input.amount_cents <= 0) {
    throw validationFailed([{ field: "amount_cents", issue: "inteiro > 0" }]);
  }
  return { ...input, status: "pending", created_at: new Date().toISOString() };
}
