-- pgvector OPCIONAL — schema de referência, NÃO executado/testado neste repo.
-- O default provado é o índice em memória (src/store.ts). Use isto quando o
-- corpus não couber no processo: mesma interface, filtro por tenant antes
-- do ranking, modelo de embedding versionado na linha.
--
-- Requer: CREATE EXTENSION vector; (Postgres com pgvector instalado)

CREATE TABLE IF NOT EXISTS rag_chunks (
  id               text PRIMARY KEY,           -- tenant:source:chunk_index
  tenant_id        text NOT NULL,
  source_id        text NOT NULL,
  chunk_index      int  NOT NULL,
  text             text NOT NULL,
  embedding        vector(384) NOT NULL,       -- ajuste à dimensão do modelo
  embedding_model  text NOT NULL,              -- trocar modelo = reindexar
  content_hash     text NOT NULL,              -- idempotência (source_id, hash)
  metadata         jsonb NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, source_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS rag_chunks_tenant_idx
  ON rag_chunks (tenant_id, source_id);

-- HNSW para cosseno; para corpus pequeno, busca exata (sem índice) é mais
-- precisa e rápida o bastante — meça antes de indexar.
CREATE INDEX IF NOT EXISTS rag_chunks_embedding_idx
  ON rag_chunks USING hnsw (embedding vector_cosine_ops);

-- Busca (parâmetros: $1 tenant, $2 embedding da pergunta, $3 modelo, $4 top_k).
-- O filtro por tenant vem ANTES do ORDER BY de distância: é a regra do store.
--
-- SELECT id, source_id, chunk_index, text,
--        1 - (embedding <=> $2) AS vector_score
-- FROM rag_chunks
-- WHERE tenant_id = $1 AND embedding_model = $3
-- ORDER BY embedding <=> $2
-- LIMIT $4;
--
-- Híbrido: combine com full-text (to_tsvector('portuguese', text)) via RRF
-- na aplicação, igual ao InMemoryVectorStore.
