/**
 * Índice vetorial em memória com busca híbrida (vetor + lexical, fusão RRF).
 *
 * Regras que valem igual no pgvector (ver docs/pgvector.sql):
 * - filtro por `tenant_id` é obrigatório e acontece ANTES do ranking;
 * - o índice guarda `embedding_model`: buscar com outro modelo é erro,
 *   não resultado silenciosamente ruim — trocar modelo exige reindexar;
 * - ingestão idempotente por (tenant, source_id, content_hash).
 *
 * Em memória = processo único, some no restart. É o default honesto para
 * dev/corpus pequeno; produção troca a implementação por pgvector mantendo
 * esta interface.
 *
 * @module @blueprints/ai-rag-engine/store
 */

import { conflict, validationFailed } from "@blueprints/kernel/errors";
import { tokenize } from "./text.ts";

export interface IndexedChunk {
  readonly id: string;
  readonly tenant_id: string;
  readonly source_id: string;
  readonly chunk_index: number;
  readonly text: string;
  readonly embedding: readonly number[];
  readonly embedding_model: string;
  readonly content_hash: string;
  readonly metadata: Readonly<Record<string, string>>;
}

export interface SearchHit {
  readonly chunk: IndexedChunk;
  /** Score final (RRF quando híbrido; cosseno quando só vetor). */
  readonly score: number;
  readonly vector_score: number;
  readonly lexical_score: number;
}

export interface SearchOptions {
  readonly tenant_id: string;
  readonly top_k?: number;
  readonly min_vector_score?: number;
  /** `hybrid` (default) funde vetor+lexical via RRF; `vector` só cosseno. */
  readonly mode?: "hybrid" | "vector";
  readonly embedding_model: string;
}

export function cosineSimilarity(
  a: readonly number[],
  b: readonly number[],
): number {
  if (a.length !== b.length) {
    throw validationFailed([
      {
        field: "embedding",
        issue: `dimensões diferentes: ${a.length} vs ${b.length}`,
      },
    ]);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += (a[i] as number) * (b[i] as number);
    normA += (a[i] as number) ** 2;
    normB += (b[i] as number) ** 2;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function lexicalScore(queryTokens: ReadonlySet<string>, text: string): number {
  if (queryTokens.size === 0) return 0;
  const docTokens = new Set(tokenize(text));
  let matched = 0;
  for (const token of queryTokens) if (docTokens.has(token)) matched += 1;
  return matched / queryTokens.size;
}

export class InMemoryVectorStore {
  readonly #chunks = new Map<string, IndexedChunk>();

  get size(): number {
    return this.#chunks.size;
  }

  /**
   * Insere/atualiza chunks de um documento. Reingerir o mesmo conteúdo é
   * no-op (mesmo hash); conteúdo novo substitui os chunks antigos da fonte.
   * Devolve quantos chunks foram gravados (0 = já estava indexado).
   */
  upsertDocument(chunks: readonly IndexedChunk[]): number {
    const first = chunks[0];
    if (first === undefined) return 0;
    const existing = [...this.#chunks.values()].filter(
      (chunk) =>
        chunk.tenant_id === first.tenant_id &&
        chunk.source_id === first.source_id,
    );
    const sameContent =
      existing.length === chunks.length &&
      existing.every((chunk) => chunk.content_hash === first.content_hash);
    if (sameContent) return 0;
    for (const chunk of existing) this.#chunks.delete(chunk.id);
    for (const chunk of chunks) this.#chunks.set(chunk.id, chunk);
    return chunks.length;
  }

  removeDocument(tenantId: string, sourceId: string): number {
    let removed = 0;
    for (const chunk of [...this.#chunks.values()]) {
      if (chunk.tenant_id === tenantId && chunk.source_id === sourceId) {
        this.#chunks.delete(chunk.id);
        removed += 1;
      }
    }
    return removed;
  }

  search(
    queryEmbedding: readonly number[],
    queryText: string,
    options: SearchOptions,
  ): readonly SearchHit[] {
    if (options.tenant_id.trim().length === 0) {
      throw validationFailed([
        { field: "tenant_id", issue: "obrigatório na busca" },
      ]);
    }
    const topK = options.top_k ?? 5;
    const minVector = options.min_vector_score ?? 0.05;
    const candidates = [...this.#chunks.values()].filter(
      (chunk) => chunk.tenant_id === options.tenant_id,
    );
    const foreignModel = candidates.find(
      (chunk) => chunk.embedding_model !== options.embedding_model,
    );
    if (foreignModel !== undefined) {
      throw conflict(
        `Índice do tenant usa "${foreignModel.embedding_model}", busca usa "${options.embedding_model}". Reindexe antes de trocar o modelo de embedding.`,
      );
    }
    const queryTokens = new Set(tokenize(queryText));
    const scored = candidates.map((chunk) => ({
      chunk,
      vector_score: cosineSimilarity(queryEmbedding, chunk.embedding),
      lexical_score: lexicalScore(queryTokens, chunk.text),
    }));
    const relevant = scored.filter(
      (entry) => entry.vector_score >= minVector || entry.lexical_score > 0,
    );
    if ((options.mode ?? "hybrid") === "vector") {
      return relevant
        .sort((a, b) => b.vector_score - a.vector_score)
        .slice(0, topK)
        .map((entry) => ({ ...entry, score: entry.vector_score }));
    }
    // Reciprocal Rank Fusion: soma 1/(60+rank) de cada ranking. Nome
    // próprio/código que o vetor erra, o lexical acerta — e vice-versa.
    const rrf = new Map<string, number>();
    const addRanking = (sorted: typeof relevant): void => {
      sorted.forEach((entry, rank) => {
        rrf.set(
          entry.chunk.id,
          (rrf.get(entry.chunk.id) ?? 0) + 1 / (60 + rank + 1),
        );
      });
    };
    addRanking([...relevant].sort((a, b) => b.vector_score - a.vector_score));
    addRanking([...relevant].sort((a, b) => b.lexical_score - a.lexical_score));
    return relevant
      .map((entry) => ({ ...entry, score: rrf.get(entry.chunk.id) ?? 0 }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}
