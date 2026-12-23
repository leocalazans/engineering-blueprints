/**
 * API pública do orders. Fluxo vertical do exemplo:
 * reservar no catalog (pela API pública dele) → gravar pedido →
 * publicar `order.placed.v1` no outbox → billing cobra ao consumir.
 * Orders nunca importa infra/domain de catalog ou billing.
 */
import type { Claims } from "@blueprints/kernel/auth";
import { assertScope } from "@blueprints/kernel/auth";
import { notFound, validationFailed } from "@blueprints/kernel/errors";
import { makeEvent } from "../../../platform/events.ts";
import type { EventBus } from "../../../platform/events.ts";
import type { CatalogApi } from "../../catalog/api/catalog-api.ts";
import { createOrder } from "../domain/order.ts";
import type { Order } from "../domain/order.ts";
import type { OrdersRepository } from "../infra/memory-repo.ts";

export interface OrdersApi {
  readonly placeOrder: (
    claims: Claims,
    input: {
      readonly lines: readonly {
        readonly item_id: string;
        readonly quantity: number;
      }[];
    },
  ) => Promise<Order>;
  readonly getOrder: (claims: Claims, orderId: string) => Order;
  readonly listOrders: (claims: Claims) => readonly Order[];
}

let sequence = 0;

export function createOrdersApi(deps: {
  readonly repo: OrdersRepository;
  readonly catalog: CatalogApi;
  readonly events: EventBus;
}): OrdersApi {
  return {
    placeOrder: async (claims, input) => {
      assertScope(claims, "orders:write");
      if (!Array.isArray(input.lines) || input.lines.length === 0) {
        throw validationFailed([
          { field: "lines", issue: "pelo menos um item" },
        ]);
      }
      const lines = input.lines.map((line) =>
        deps.catalog.reserveItem(claims, line.item_id, line.quantity),
      );
      sequence += 1;
      const order = createOrder({
        id: `order_${sequence}`,
        tenant_id: claims.tenant_id,
        lines,
      });
      deps.repo.save(order);
      deps.events.publish(
        makeEvent("order.placed.v1", claims.tenant_id, "orders", {
          order_id: order.id,
          total_cents: order.total_cents,
        }),
      );
      // Relay embutido no exemplo (produção: processo/job separado).
      await deps.events.drain();
      return order;
    },
    getOrder: (claims, orderId) => {
      assertScope(claims, "orders:read");
      const order = deps.repo.findById(claims.tenant_id, orderId);
      if (order === undefined) throw notFound("Pedido");
      return order;
    },
    listOrders: (claims) => {
      assertScope(claims, "orders:read");
      return deps.repo.listByTenant(claims.tenant_id);
    },
  };
}
