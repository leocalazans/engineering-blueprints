/** Infra do orders: repositório em memória, privado ao módulo. */
import type { Order } from "../domain/order.ts";

export interface OrdersRepository {
  readonly save: (order: Order) => void;
  readonly findById: (tenantId: string, id: string) => Order | undefined;
  readonly listByTenant: (tenantId: string) => readonly Order[];
}

export class MemoryOrdersRepository implements OrdersRepository {
  readonly #orders = new Map<string, Order>();

  save(order: Order): void {
    this.#orders.set(`${order.tenant_id}:${order.id}`, order);
  }

  findById(tenantId: string, id: string): Order | undefined {
    return this.#orders.get(`${tenantId}:${id}`);
  }

  listByTenant(tenantId: string): readonly Order[] {
    return [...this.#orders.values()].filter(
      (order) => order.tenant_id === tenantId,
    );
  }
}
