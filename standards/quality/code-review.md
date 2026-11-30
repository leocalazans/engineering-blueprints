# Code review

Objetivo do review: garantir que o contrato foi respeitado e que a mudança é reversível.
Estética é o último item da lista, não o primeiro.

## Ordem de leitura

1. **Contrato** — a mudança toca envelope, claims, schema de mensagem, `.blueprint.json`? Se sim, existe ADR?
2. **Comportamento** — o teste falha se o código voltar ao estado anterior?
3. **Borda** — entrada validada, erro mapeado para o envelope, nada de `throw` vazando texto cru.
4. **Multi-tenant / auth** — o filtro por `tenant_id` está em **todas** as consultas do caminho?
5. **Observabilidade** — log tem `request_id`? health cobre a nova dependência?
6. **Estilo** — formatter e lint cuidam disso; não gaste review nisso.

## Comentários que valem

- `blocking:` precisa mudar antes do merge.
- `question:` não entendi a intenção — pode explicar?
- `nit:` opinião, autor decide.
- `praise:` algo bem feito (sim, isso tem valor em time pequeno).

Sem "ficou bom 👍" isolado em PR que mexe em contrato.

## Critérios de bloqueio (não negociáveis)

- CI vermelho.
- Novo formato de erro/resposta fora do `kernel`.
- `tenant_id` ausente em query multi-tenant.
- Segredo no diff.
- Dependência de runtime nova em `kernel`/`ai-sdk` sem ADR.
- Módulo marcado `✅` sem teste.

## Tamanho

PR ideal: < 400 linhas alteradas. Acima disso, divida por intenção. Um PR que mistura
"renomeia campo" + "adiciona feature" esconde regressão em contrato — que é justamente o que
o ecossistema tenta impedir.
