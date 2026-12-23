/**
 * Domínio do módulo catalog: item vendável com estoque.
 * Não importa nada de outro módulo nem de infra — só kernel.
 */
import { conflict, validationFailed } from "@blueprints/kernel/errors";

export interface CatalogItem {
  readonly id: string;
  readonly tenant_id: string;
  readonly name: string;
  readonly price_cents: number;
  readonly stock: number;
}

export function createItem(input: {
  readonly id: string;
  readonly tenant_id: string;
  readonly name: string;
  readonly price_cents: number;
  readonly stock: number;
}): CatalogItem {
  if (input.name.trim().length === 0) {
    throw validationFailed([{ field: "name", issue: "obrigatório" }]);
  }
  if (!Number.isInteger(input.price_cents) || input.price_cents < 0) {
    throw validationFailed([
      { field: "price_cents", issue: "inteiro >= 0 (centavos)" },
    ]);
  }
  if (!Number.isInteger(input.stock) || input.stock < 0) {
    throw validationFailed([{ field: "stock", issue: "inteiro >= 0" }]);
  }
  return { ...input, name: input.name.trim() };
}

/** Reserva `quantity` unidades ou falha — invariante do domínio. */
export function reserve(item: CatalogItem, quantity: number): CatalogItem {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw validationFailed([{ field: "quantity", issue: "inteiro > 0" }]);
  }
  if (item.stock < quantity) {
    throw conflict(
      `Estoque insuficiente para "${item.name}": ${item.stock} disponível.`,
    );
  }
  return { ...item, stock: item.stock - quantity };
}
