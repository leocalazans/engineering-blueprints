/**
 * API pública do billing + consumidor do evento `order.placed.v1`.
 * O billing não conhece orders: conhece o evento (fato passado, versionado).
 */
import type { Claims } from "@blueprints/kernel/auth";
import { assertScope } from "@blueprints/kernel/auth";
import type { DomainEvent } from "../../../platform/events.ts";
import { createInvoice } from "../domain/invoice.ts";
import type { Invoice } from "../domain/invoice.ts";
import type { BillingRepository } from "../infra/memory-repo.ts";

export interface BillingApi {
  readonly listInvoices: (claims: Claims) => readonly Invoice[];
  readonly invoiceForOrder: (
    claims: Claims,
    orderId: string,
  ) => Invoice | undefined;
  /** Consumidor idempotente do evento de pedido. */
  readonly onOrderPlaced: (event: DomainEvent) => void;
}

let sequence = 0;

export function createBillingApi(repo: BillingRepository): BillingApi {
  return {
    listInvoices: (claims) => {
      assertScope(claims, "billing:read");
      return repo.listByTenant(claims.tenant_id);
    },
    invoiceForOrder: (claims, orderId) => {
      assertScope(claims, "billing:read");
      return repo.findByOrder(claims.tenant_id, orderId);
    },
    onOrderPlaced: (event) => {
      const payload = event.payload as {
        order_id?: unknown;
        total_cents?: unknown;
      };
      if (
        typeof payload.order_id !== "string" ||
        typeof payload.total_cents !== "number"
      ) {
        throw new Error(`order.placed.v1 malformado: ${event.event_id}`);
      }
      sequence += 1;
      repo.saveIfAbsent(
        createInvoice({
          id: `inv_${sequence}`,
          tenant_id: event.tenant_id,
          order_id: payload.order_id,
          amount_cents: payload.total_cents,
        }),
      );
    },
  };
}
