/**
 * Provider fake local de embeddings: determinístico, offline, custo zero.
 *
 * Existe para dev/teste e para o caminho "custo zero por padrão" funcionar sem conta
 * em provider nenhum: mesmo texto → mesmo vetor; textos com palavras em comum ficam
 * mais perto (bag-of-words com hashing, vetor normalizado). **Não é embedding
 * semântico** — não use para RAG de verdade; ligue Ollama (`nomic-embed-text`) ou um
 * provider real. Por isso só entra quando `FAKE_EMBEDDINGS=1` explícito.
 *
 * Chat/stream não são fingidos: chamam erro claro em vez de resposta inventada.
 *
 * @module @blueprints/ai-gateway/providers/fake-local
 */

import { createHash } from "node:crypto";

import type { StreamEvent } from "@blueprints/ai-sdk/types";
import { upstreamError } from "@blueprints/kernel/errors";

import type {
  ProviderAdapter,
  ProviderEmbeddingRequest,
  ProviderEmbeddingResult,
} from "./types.ts";

export const FAKE_PROVIDER_ID = "fake";
export const FAKE_EMBEDDING_MODEL = "fake-hash-384";
const DEFAULT_DIMENSIONS = 384;

function embedText(text: string, dimensions: number): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  const tokens = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);

  for (const token of tokens) {
    const digest = createHash("sha256").update(token, "utf8").digest();
    const index = digest.readUInt32BE(0) % dimensions;
    // Sinal pelo segundo word: colisões tendem a se cancelar em vez de somar viés.
    const sign = digest.readUInt32BE(4) % 2 === 0 ? 1 : -1;
    vector[index] = (vector[index] ?? 0) + sign;
  }

  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (norm === 0) return vector;
  return vector.map((value) => value / norm);
}

export function createFakeLocalProvider(): ProviderAdapter {
  return {
    id: FAKE_PROVIDER_ID,
    supports_streaming: false,

    async chat(): Promise<never> {
      throw upstreamError(
        "provider fake só faz embeddings (dev/teste); configure um provider de chat",
        {
          publicMessage: "Serviço de IA indisponível no momento.",
        },
      );
    },

    async *stream(): AsyncGenerator<StreamEvent, void, undefined> {
      throw upstreamError(
        "provider fake só faz embeddings (dev/teste); configure um provider de chat",
        {
          publicMessage: "Serviço de IA indisponível no momento.",
        },
      );
    },

    async embed(
      request: ProviderEmbeddingRequest,
    ): Promise<ProviderEmbeddingResult> {
      const started = performance.now();
      const dimensions = request.dimensions ?? DEFAULT_DIMENSIONS;
      const embeddings = request.input.map((text) =>
        embedText(text, dimensions),
      );
      // Tokens aproximados por palavras: é contabilidade de dev, custo é zero mesmo.
      const inputTokens = request.input.reduce(
        (sum, text) =>
          sum + text.split(/\s+/).filter((word) => word.length > 0).length,
        0,
      );
      return {
        model: request.model,
        embeddings,
        usage: { input_tokens: inputTokens, output_tokens: 0, cost_usd: 0 },
        latency_ms: Math.round(performance.now() - started),
      };
    },
  };
}
