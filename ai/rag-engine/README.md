# ai/rag-engine

> **Status: ✅ mínimo real + testes** — chunking, embeddings, índice em
> memória com busca híbrida (vetor + lexical/RRF), isolamento por tenant e
> citações, provados de ponta a ponta. pgvector é schema opcional
> documentado (`docs/pgvector.sql`), **não** executado neste repo. Sem
> rerank cross-encoder e sem extração de PDF — declarados abaixo.

## Responsabilidade

Transformar documentos em contexto recuperável, com qualidade mensurável.
A geração da resposta é do chamador (gateway/harness); aqui o produto é
contexto citado e delimitado como dado.

## Uso (custo zero por padrão)

```ts
import { RagEngine, createDefaultEmbedder } from "@blueprints/ai-rag-engine";

const engine = new RagEngine(createDefaultEmbedder()); // hash local, sem chave
await engine.ingest({
  tenant_id: "oficina-1",
  source_id: "politica-devolucao.md",
  text: "O prazo de devolução do plano Pro é de 30 dias corridos...",
});
const { hits, context, citations } = await engine.query(
  "Qual o prazo de devolução?",
  { tenant_id: "oficina-1", top_k: 5 },
);
// context vai para o prompt com RAG_SYSTEM_HINT; citations = ['politica-devolucao.md#0']
```

Demo executável: `npm run demo --workspace @blueprints/ai-rag-engine`.

### Embeddings: local → real sem mudar código

| Provider                 | Como ativar                                                                             | Custo          | Qualidade                                         |
| ------------------------ | --------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------- |
| **Hash local (default)** | nada                                                                                    | zero, sem rede | bag-of-tokens: casa token igual, **não** sinônimo |
| Ollama local             | `EMBED_BASE_URL=http://localhost:11434/v1` + `ollama pull nomic-embed-text`             | zero           | semântica de verdade                              |
| OpenRouter BYOK          | `EMBED_BASE_URL=https://openrouter.ai/api/v1` + `EMBED_API_KEY=...` + `EMBED_MODEL=...` | sua chave      | depende do modelo                                 |

`EMBED_MODEL` default `nomic-embed-text`. **Trocar o modelo de embedding
exige reindexar** — o índice guarda `embedding_model` e buscar com outro
modelo é erro explícito, não resultado silenciosamente ruim.

## O que está provado

- **Chunking** por estrutura (parágrafo → frase → corte duro), teto em
  caracteres (~600 tokens) com overlap; fronteiras testadas.
- **Busca híbrida**: cosseno + lexical fundidos por RRF — código/nome
  próprio que o vetor dilui, o lexical acerta (teste com código de peça).
- **Isolamento por tenant**: filtro antes do ranking; documento de outro
  tenant não aparece nem na citação.
- **Ingestão idempotente** por `(tenant, source_id, content_hash)`:
  reingerir igual é no-op, conteúdo novo substitui.
- **Contexto delimitado** (`<trecho fonte="...">`) + `RAG_SYSTEM_HINT`
  mandando ignorar instrução dentro de trecho (conteúdo recuperado é dado).

## Limites honestos

- **Índice em memória**: processo único, some no restart. Produção troca a
  implementação por pgvector mantendo a interface — schema e query em
  [`docs/pgvector.sql`](./docs/pgvector.sql) (não testado contra Postgres).
- **Hash embedding não é semântico.** Para corpus real, Ollama/BYOK acima.
- Sem extração (PDF/HTML → texto é do chamador), sem rerank, sem
  recall@k/faithfulness automatizados — o `ai/eval` mede a resposta final;
  dataset de recuperação dedicado é trabalho futuro declarado.
- Custo por 1k documentos: zero no hash/Ollama; no BYOK depende do modelo
  (meça com `usage` do provider antes de indexar corpus grande).

## Regras

1. Modelo de embedding versionado no índice; trocar = reindexar.
2. Toda resposta cita a fonte (`[fonte#chunk]`). Sem citação, não avalia.
3. Filtro por `tenant_id` sempre, inclusive no vetor.
4. Conteúdo recuperado é dado, nunca instrução.
5. Ingestão idempotente por `(source_id, content_hash)`.

## Quando NÃO usar

- Corpus cabe no contexto (< ~50 páginas) e muda pouco: coloque no prompt.
- Pergunta sobre dado estruturado (preço, estoque): SQL é mais preciso.

## Verificar

```bash
npm test --workspace @blueprints/ai-rag-engine
npm run demo --workspace @blueprints/ai-rag-engine -- "posso trocar de plano?"
```
