# ai/eval

> **Status: 📐 especificado — README + `datasets/example.jsonl` (5 casos de exemplo).** Não há runner, juiz LLM nem gate no CI; nada aqui mede qualidade hoje.

## Responsabilidade

Transformar "parece bom" em número. Toda mudança de prompt, modelo, chunking ou índice passa
por aqui antes do merge.

## Formato do dataset (JSONL)

```jsonl
{"id":"rag-001","task":"chat","input":"Qual o prazo de devolução do plano Pro?","expected":{"must_contain":["30 dias"],"must_cite":["politica-devolucao.md"],"must_not_contain":["plano Starter"]},"tags":["rag","billing"]}
{"id":"ext-014","task":"extract","input":"<contrato>…</contrato>","expected":{"schema":"invoice.v1","fields":{"total":1290.0,"currency":"BRL"}},"tags":["structured"]}
```

Ver [`datasets/example.jsonl`](./datasets/example.jsonl).

## Métricas (por tarefa, não uma só)

| Tarefa | Métrica primária | Guardrails |
|---|---|---|
| chat/RAG | faithfulness (resposta sustentada pelo contexto) + citation recall | latência p95, custo/req |
| extract | exact-match por campo + schema válido | taxa de reparo de JSON |
| summarize | cobertura de fatos-chave | tamanho, custo |
| agent/tool | taxa de conclusão de tarefa | nº de passos, chamadas falhas |

## Regras

1. **Dataset dourado versionado** no repo; mudar caso exige justificativa no PR.
2. **Score mínimo no CI**: cair abaixo do baseline por tarefa quebra o build.
3. **Comparação A/B do mesmo dataset**, com mesmo `temperature` e `max_tokens`.
4. **Custo entra no eval.** Resposta perfeita por 10× o custo é regressão.
5. **PII fora do dataset.** Se precisa testar com dado real, anonimize na ingestão.

## O que falta para `✅`

- [ ] Runner (`node --test` com `--test-name-pattern=eval`) lendo JSONL
- [ ] Juiz LLM com prompt versionado + fallback determinístico (regex/campo)
- [ ] Relatório Markdown no PR (tabela por tarefa, delta vs baseline)
- [ ] Dataset inicial com 30 casos reais (3 tarefas)
