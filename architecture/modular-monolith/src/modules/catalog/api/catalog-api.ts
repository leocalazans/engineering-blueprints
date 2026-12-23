/**
 * API pública do módulo catalog — a ÚNICA porta para outros módulos.
 * Quem consome (orders) importa daqui; domain/infra são privados.
 */
import type { Claims } from "@blueprints/kernel/auth";
import { assertScope } from "@blueprints/kernel/auth";
import { notFound } from "@blueprints/kernel/errors";
import { createItem, reserve } from "../domain/item.ts";
import type { CatalogItem } from "../domain/item.ts";
import type { CatalogRepository } from "../infra/memory-repo.ts";

export interface CatalogApi {
  readonly createItem: (
    claims: Claims,
    input: {
      readonly name: string;
      readonly price_cents: number;
      readonly stock: number;
    },
  ) => CatalogItem;
  readonly listItems: (claims: Claims) => readonly CatalogItem[];
  /** Reserva estoque e devolve o item já debitado (preço p/ o pedido). */
  readonly reserveItem: (
    claims: Claims,
    itemId: string,
    quantity: number,
  ) => {
    readonly item_id: string;
    readonly name: string;
    readonly price_cents: number;
    readonly quantity: number;
  };
}

let sequence = 0;

export function createCatalogApi(repo: CatalogRepository): CatalogApi {
  return {
    createItem: (claims, input) => {
      assertScope(claims, "catalog:write");
      sequence += 1;
      const item = createItem({
        id: `item_${sequence}`,
        tenant_id: claims.tenant_id,
        ...input,
      });
      repo.save(item);
      return item;
    },
    listItems: (claims) => {
      assertScope(claims, "catalog:read");
      return repo.listByTenant(claims.tenant_id);
    },
    reserveItem: (claims, itemId, quantity) => {
      assertScope(claims, "catalog:write");
      const item = repo.findById(claims.tenant_id, itemId);
      if (item === undefined) throw notFound("Item");
      const reserved = reserve(item, quantity);
      repo.save(reserved);
      return {
        item_id: item.id,
        name: item.name,
        price_cents: item.price_cents,
        quantity,
      };
    },
  };
}
