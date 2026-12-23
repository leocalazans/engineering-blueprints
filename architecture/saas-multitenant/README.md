# SaaS Multi-tenant

> **Status: 📐 guia, com fatia executável** — claims do kernel, repositório
> que exige tenant e teste de isolamento (A não lê recurso de B) rodam no
> [modular monolith](../modular-monolith). RLS no Postgres, RBAC completo
> e limites por plano seguem como guia abaixo — sem RLS, a defesa é só de
> aplicação, e isso está declarado.

## Problema

Um código, vários clientes. O erro clássico não é vazamento de performance: é **vazamento de
dado**. Uma query sem `tenant_id` e o cliente A vê o pedido do cliente B.

## Decisão

**Isolamento por linha com defesa em profundidade.** Três camadas, todas obrigatórias:

1. **Claims** (`tenant_id`) vindas de `@blueprints/kernel/auth`.
2. **Contexto de request** resolvido por middleware; repositório **exige** tenant, não aceita
   opcional.
3. **RLS no Postgres** (`current_setting('app.tenant_id')`) como última linha de defesa.

```mermaid
flowchart LR
  R[request] --> M[middleware: resolve tenant] --> S[service]
  S --> RP[repository: tenant obrigatório]
  RP --> PG[(postgres + RLS)]
  PG -. "sem tenant = 0 rows" .-> RP
```

## Regras

1. `assertTenant(claims, resource.tenant_id)` em toda leitura por id (defesa contra IDOR).
2. Índice composto começando por `tenant_id` em toda tabela de negócio.
3. `tenant_id` imutável — trocar de tenant é criar vínculo novo, não `UPDATE`.
4. Nunca aceitar `tenant_id` do body/query. Só da claim.
5. Teste de isolamento obrigatório: usuário A tenta ler recurso de B → `not_found`.

## Comparação das estratégias

| Estratégia                 | Isolamento | Custo       | Use quando                                       |
| -------------------------- | ---------- | ----------- | ------------------------------------------------ |
| Linha (`tenant_id`)        | lógico     | baixo       | default: milhares de tenants pequenos            |
| Schema por tenant          | médio      | migração N× | dezenas de tenants, exigência contratual         |
| Banco/instância por tenant | forte      | alto        | enterprise, residência de dados, poucos clientes |

## Custo aceito

- Toda query carrega `tenant_id`; todo índice começa por ele.
- Ruído de "tenant grande" (noisy neighbor) no modelo por linha: mitigar com limites por plano.
- Migração de schema único afeta todos: janelas de manutenção importam.

## Quando NÃO usar

- Instância dedicada é requisito contratual (banco por cliente) — aí a complexidade de RLS é
  desperdiçada; use o modelo de banco por tenant.
- Produto single-tenant (on-premise): `tenant_id` vira ruído em cada linha e cada teste.

## O que falta para `✅`

- [ ] Middleware de tenant + repositório que não compila sem tenant
- [ ] Policies RLS + `SET LOCAL app.tenant_id` por transação
- [ ] RBAC por `scopes` + limites por plano
- [ ] Teste de isolamento e teste de "tenant grande não degrada os demais"
- [ ] Billing: contagem de uso por tenant com fonte única de verdade
