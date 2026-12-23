# ADR-0005: Adições aditivas ao contrato do kernel e do ai-sdk

- **Status:** accepted
- **Data:** 2026-12-23
- **Decisores:** mantenedor do ecossistema
- **Substitui / é substituído por:** —

## Contexto

A auditoria code-first de 2026-12-23 encontrou inconsistências entre o contrato
prometido (README/AGENTS) e o código: o gateway respondia 405 com o code
`bad_request` (code e status discordavam), `assertTenant` lançava 403 vazando a
existência do recurso quando o contrato prometia `not_found`, o envelope perdia o
`request_id` ao virar `AppError` no cliente, e um health check não tinha como se
declarar `degraded` (o status existia no tipo, mas era inalcançável). Corrigir
isso exige tocar contratos públicos — o que o `AGENTS.md` só permite com ADR.

## Decisão

Adições **aditivas** (nenhum campo ou code existente muda de significado):

1. Novo code canônico `method_not_allowed` (405) no kernel, com helper próprio.
   O gateway para de reutilizar `bad_request` para método errado.
2. `AppError.request_id` opcional: quem constrói o erro a partir de um envelope
   preserva o id de correlação em vez de descartá-lo.
3. `ChatRequest.stream?: boolean` no ai-sdk: o campo já era aceito pelo gateway,
   só não existia no tipo.
4. `Check.run` do health pode retornar `'degraded'` para se declarar degradado
   sem falhar; retornar `void` continua significando ok, lançar continua down.

Correções de comportamento que acompanham (não são contrato novo, são o contrato
existente sendo cumprido): `assertTenant` passa a lançar `not_found`/404 como o
README sempre prometeu; `budget_usd` de chave do gateway vira obrigatório
(ausente virava `0` = sem teto em silêncio); `scopes: []` reprova no boot.

## Custo aceito

- Consumidores que tratavam 405 como `bad_request` precisam tratar o code novo
  (o status HTTP não muda).
- Configuração de gateway sem `budget_usd` para de subir — de propósito: teto
  ausente tem que ser decisão explícita, não acidente.
- Quem dependia do 403 de `assertTenant` para distinguir "existe mas é de outro
  tenant" perde essa informação — é exatamente o vazamento que fechamos.

## Quando NÃO usar

Não use este ADR como precedente para mudar significado de code/campo existente
sem novo ADR e bump major. Adição aditiva é o limite do que ele autoriza.

## Critério de revisão

Se algum consumidor real quebrar por causa do code novo ou do `budget_usd`
obrigatório, revisamos aqui — com o caso concreto registrado, não por hipótese.
