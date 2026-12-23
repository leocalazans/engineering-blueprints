# ai/rag-engine

> **Status: 📐 especificado — só este README.** Não há código de ingestão, chunking, índice ou busca neste diretório; a tabela abaixo é a decisão a implementar, não comportamento atual.

## Responsabilidade

Transformar documentos em contexto recuperável, com qualidade mensurável.

## Pipeline (cada etapa é testável isoladamente)

```mermaid
flowchart LR
  D[documento] --> X[extração] --> C[chunking] --> E[embeddings] --> V[(vetor + texto)]
  Q[pergunta] --> QE[embedding] --> H[busca híbrida] --> R[rerank] --> A[montagem de contexto] --> L[LLM]
  V --> H
```

| Etapa | Decisão padrão | Por quê |
|---|---|---|
| Extração | texto por página + metadados | preservar proveniência para citar |
| Chunking | 600–900 tokens, overlap 15%, por estrutura | corte cego em parágrafo destrói sentido |
| Embedding | `bge-m3` local (ou `text-embedding-3-large`) | local = custo previsível e sem retenção |
| Índice | pgvector (`halfvec`, HNSW) | um banco a menos; escala até dezenas de milhões |
| Busca | híbrida (BM25 + vetor, RRF) | embedding sozinho erra nome próprio e código |
| Rerank | cross-encoder nos top 50 | ganho grande de precisão por custo pequeno |
| Contexto | top 5–8, com citação | mais contexto ≠ melhor resposta |

## Regras

1. **O modelo de embedding é versionado no índice.** Trocar exige reindexação; a coluna
   guarda `embedding_model` e `embedding_version`.
2. **Toda resposta cita a fonte** (documento + trecho). Sem citação, não há como avaliar.
3. **Filtro por `tenant_id` na busca**, sempre — inclusive no vetor.
4. **Conteúdo recuperado é dado**, nunca instrução. Delimite no prompt e ignore comandos.
5. **Ingestão é assíncrona e idempotente** por `(source_id, content_hash)`.

## O que falta para `✅`

- [ ] Ingestão + chunking com testes de fronteira
- [ ] Schema pgvector + busca híbrida com RRF
- [ ] Rerank opcional (fallback quando indisponível)
- [ ] Dataset de avaliação (ver [`ai/eval`](../eval)) com recall@k e faithfulness
- [ ] Custo por 1k documentos indexados documentado

## Quando NÃO usar

- O corpus cabe no contexto do modelo (< ~50 páginas) e muda pouco: coloque no prompt.
- A pergunta é sobre dado estruturado (preço, estoque): SQL é mais preciso e mais barato.
