# Modular Monolith

> **Status: ✅ exemplo executável + testes** — app de referência rodando
> (`npm start`), 3 módulos com fronteira verificada por teste de
> arquitetura, fluxo vertical completo e isolamento por tenant provados.
> Persistência é **em memória** (declarado): o que está provado é
> fronteira/fluxo/contrato, não banco. Este é o **padrão default**.

## Problema

Microservices cedo demais custam caro: rede no lugar de chamada de função,
consistência eventual onde bastava transação, N deploys para 1 feature.
Mas monólito "camadas + controllers gordos" apodrece: sem fronteira, tudo
importa tudo.

## O exemplo (neste diretório)

```
src/
├── app.ts                  # composition root + borda HTTP (kernel)
├── server.ts               # npm start (PORT, default 8090)
├── platform/events.ts      # outbox + relay em memória, dedup por event_id
└── modules/
    ├── catalog/{api,domain,infra}   # itens e estoque
    ├── orders/{api,domain,infra}    # pedidos (consome catalog pela api)
    └── billing/{api,domain,infra}   # cobrança (consome o evento)
```

Fluxo vertical provado: `catalog` reserva estoque → `orders` grava pedido
e publica `order.placed.v1` no outbox → relay entrega → `billing` cria a
cobrança. Reentrega do evento não cobra duas vezes (idempotência por
`order_id` no consumidor + dedup no relay).

```bash
npm start --workspace @blueprints/example-modular-monolith
curl -s localhost:8090/healthz
curl -s -X POST localhost:8090/catalog/items \
  -H 'x-sub: u1' -H 'x-tenant-id: oficina-1' -H 'x-scopes: catalog:*,orders:*,billing:*' \
  -H 'content-type: application/json' \
  -d '{"name":"Pastilha de freio","price_cents":18990,"stock":4}'
```

Claims vêm de headers neste exemplo (`x-sub`, `x-tenant-id`, `x-scopes`);
em produção, JWT validado vira as **mesmas claims do kernel**. Erro sempre
no envelope do kernel; health em `/healthz` e `/readyz`.

## Regras de fronteira (verificadas por teste, não por revisão)

1. Módulo X só importa de módulo Y pela pasta `api/` de Y.
2. `domain/` não importa `infra/` nem outro módulo.
3. Transação não atravessa módulo: ou é um módulo só, ou evento + outbox.
4. Banco (quando houver): schema por módulo, sem `JOIN` entre módulos.
5. Tenant faz parte de toda chave de repositório: recurso de outro tenant
   é `not_found`, nunca 403 que confirma existência.

`test/boundaries.test.ts` varre os imports e falha se a fronteira quebrar —
é o equivalente sem dependência do `eslint-plugin-boundaries`.

## Limites honestos

- Repositórios em memória, relay embutido no processo, sem migração/schema
  SQL. Trocar infra por Postgres é implementar as interfaces `*Repository`
  com schema por módulo — a fronteira é o que torna isso barato.
- Sem framework HTTP (node:http + kernel), de propósito: o padrão é a
  fronteira, não o framework. Fastify/Nest entram na borda sem tocar domínio.

## Custo aceito

- Mais arquivos e indireção do que CRUD direto.
- Duplicação de modelo de leitura entre módulos (de propósito).
- `JOIN` entre módulos vira duas queries ou projeção.

## Quando NÃO usar

- CRUD de um domínio só, < 10 tabelas: camadas simples bastam.
- Time de 1 pessoa validando ideia: qualquer fronteira aqui é cerimônia.

## Critério de extração para serviço

Extraia um módulo quando **três** forem verdade: escala com perfil
diferente; cadência de deploy própria por razão organizacional; time dono
distinto; já fala com o resto só por evento/interface (o teste de
fronteira já permite cortar). Ver [microservices](../microservices).

## Verificar

```bash
npm test --workspace @blueprints/example-modular-monolith
```
