/** Domínio do módulo orders: pedido com itens reservados e total. */
import { validationFailed } from "@blueprints/kernel/errors";

export interface OrderLine {
  readonly item_id: string;
  readonly name: string;
  readonly price_cents: number;
  readonly quantity: number;
}

export interface Order {
  readonly id: string;
  readonly tenant_id: string;
  readonly lines: readonly OrderLine[];
  readonly total_cents: number;
  readonly status: "placed";
  readonly created_at: string;
}

export function createOrder(input: {
  readonly id: string;
  readonly tenant_id: string;
  readonly lines: readonly OrderLine[];
}): Order {
  if (input.lines.length === 0) {
    throw validationFailed([{ field: "lines", issue: "pedido sem itens" }]);
  }
  const total = input.lines.reduce(
    (sum, line) => sum + line.price_cents * line.quantity,
    0,
  );
  return {
    ...input,
    total_cents: total,
    status: "placed",
    created_at: new Date().toISOString(),
  };
}
