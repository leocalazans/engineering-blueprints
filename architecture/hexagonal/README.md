# Hexagonal (Ports & Adapters)

> **Status: 📐 guia, com fatia executável** — não há app hexagonal próprio;
> a organização `api/domain/infra` de cada módulo do
> [modular monolith](../modular-monolith) é esta decisão aplicada dentro do
> módulo (domínio sem infra, provado pelo teste de fronteiras). Adaptador
> Postgres e borda completa seguem como guia abaixo.

## Problema

Regra de negócio fica refém de framework, ORM e HTTP. Testar exige subir banco; trocar
provider exige mexer no domínio.

## Decisão

Domínio no centro, dependendo de **nada**. Duas famílias de adaptador:

- **Driving (entrada)**: HTTP, CLI, fila, cron → chamam _use cases_.
- **Driven (saída)**: banco, gateway de IA, e-mail, storage → implementam **portas** (interfaces).

```
        ┌──────────── driving adapters ────────────┐
  HTTP  │  controller → use case → domain          │
  Queue │                                          │
        └──────────────┬───────────────────────────┘
                       │ ports (interfaces)
        ┌──────────────┴───────────────────────────┐
        │  postgres adapter │ ai gateway │ email   │
        └──────────────── driven adapters ─────────┘
```

```ts
// domain/ports/charge-gateway.ts  (porta — dentro do domínio)
export interface ChargeGateway {
  charge(input: {
    tenant_id: string;
    amount_cents: number;
  }): Promise<{ id: string }>;
}

// domain/use-cases/create-order.ts
export function createOrder(deps: {
  charges: ChargeGateway;
  repo: OrderRepository;
}) {
  return async (input: CreateOrderInput) => {
    /* regra pura */
  };
}
```

## Regras

1. `domain/**` não importa `infra/**`, nem `fastify`, nem `pg`, nem `zod` (se zod for de borda).
2. Use case recebe dependências por parâmetro (ou composition root) — sem `import` de singleton.
3. Erro de domínio é tipo próprio, traduzido para o envelope do kernel **na borda**.
4. Cada porta tem no máximo duas implementações reais; se tiver cinco, talvez não seja porta.

## Custo aceito

- Mais arquivos e mapeamento (entidade ↔ row) explícito.
- Curva de leitura maior para quem entra no projeto.

## Quando NÃO usar

- CRUD sobre uma tabela com validação: camada de serviço + repositório resolve.
- Domínio "anêmico" por natureza (BFF, proxy, agregação de API): a indireção não paga.
- Time sem disciplina de fronteira: vira hexagonal de fachada, com `import` de ORM no domínio.

## O que falta para `✅`

- [ ] Domínio com 2 use cases e testes **sem** I/O
- [ ] Adaptador Postgres + adaptador em memória (testes)
- [ ] Borda HTTP que traduz erro de domínio para o envelope do kernel
- [ ] Teste de arquitetura (proibição de import) no CI
