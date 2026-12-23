/**
 * Infra do catalog: repositório em memória, dono dos dados do módulo.
 * Nenhum outro módulo importa este arquivo (teste de arquitetura prova).
 * Trocar por Postgres = implementar a mesma interface com schema próprio
 * (`catalog.*`), sem JOIN com outros módulos.
 */
import type { CatalogItem } from "../domain/item.ts";

export interface CatalogRepository {
  readonly save: (item: CatalogItem) => void;
  readonly findById: (tenantId: string, id: string) => CatalogItem | undefined;
  readonly listByTenant: (tenantId: string) => readonly CatalogItem[];
}

export class MemoryCatalogRepository implements CatalogRepository {
  readonly #items = new Map<string, CatalogItem>();

  save(item: CatalogItem): void {
    this.#items.set(`${item.tenant_id}:${item.id}`, item);
  }

  findById(tenantId: string, id: string): CatalogItem | undefined {
    // Tenant faz parte da chave: item de outro tenant é "não existe".
    return this.#items.get(`${tenantId}:${id}`);
  }

  listByTenant(tenantId: string): readonly CatalogItem[] {
    return [...this.#items.values()].filter(
      (item) => item.tenant_id === tenantId,
    );
  }
}
