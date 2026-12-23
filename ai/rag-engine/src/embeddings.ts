/**
 * Providers de embedding.
 *
 * - `HashEmbeddingProvider`: local, determinístico, custo zero, sem rede.
 *   Bag-of-tokens com hashing (unigramas + bigramas) normalizado. Não é
 *   embedding semântico de verdade — sinônimo sem token em comum não casa.
 *   Serve para desenvolvimento, testes e corpus pequeno; a interface é a
 *   mesma do provider real, trocar é trocar o construtor + reindexar.
 * - `OpenAICompatibleEmbeddingProvider`: qualquer endpoint `/embeddings`
 *   (Ollama local com `nomic-embed-text`, OpenRouter BYOK, vLLM).
 *
 * Env: EMBED_BASE_URL (default Ollama), EMBED_MODEL (default
 * nomic-embed-text), EMBED_API_KEY (só BYOK). Sem env nenhuma e sem
 * Ollama rodando, use o hash — é o default de `createDefaultEmbedder()`.
 *
 * @module @blueprints/ai-rag-engine/embeddings
 */

import { upstreamError, validationFailed } from "@blueprints/kernel/errors";
import { fnv1a, tokenize } from "./text.ts";

export interface EmbeddingProvider {
  /** Identidade versionada do modelo — gravada no índice; trocar = reindexar. */
  readonly model_id: string;
  readonly dimensions: number;
  readonly embed: (
    texts: readonly string[],
  ) => Promise<readonly (readonly number[])[]>;
}

export class HashEmbeddingProvider implements EmbeddingProvider {
  readonly model_id: string;
  readonly dimensions: number;

  constructor(dimensions = 384) {
    if (dimensions < 32) throw new Error("dimensions deve ser >= 32");
    this.dimensions = dimensions;
    this.model_id = `hash-bow-v1-${dimensions}`;
  }

  async embed(
    texts: readonly string[],
  ): Promise<readonly (readonly number[])[]> {
    return texts.map((text) => this.#embedOne(text));
  }

  #embedOne(text: string): readonly number[] {
    const vector = new Array<number>(this.dimensions).fill(0);
    const tokens = tokenize(text);
    const add = (feature: string, weight: number): void => {
      const index = fnv1a(feature) % this.dimensions;
      vector[index] = (vector[index] as number) + weight;
    };
    for (let i = 0; i < tokens.length; i += 1) {
      add(tokens[i] as string, 1);
      const next = tokens[i + 1];
      if (next !== undefined) add(`${tokens[i]} ${next}`, 0.5);
    }
    const norm = Math.sqrt(
      vector.reduce((sum, value) => sum + value * value, 0),
    );
    if (norm === 0) return vector;
    return vector.map((value) => value / norm);
  }
}

export interface OpenAICompatibleEmbeddingOptions {
  readonly base_url: string;
  readonly model: string;
  readonly api_key?: string;
  readonly dimensions?: number;
  readonly fetch_fn?: typeof fetch;
  readonly timeout_ms?: number;
}

export class OpenAICompatibleEmbeddingProvider implements EmbeddingProvider {
  readonly model_id: string;
  readonly dimensions: number;
  readonly #options: OpenAICompatibleEmbeddingOptions;

  constructor(options: OpenAICompatibleEmbeddingOptions) {
    if (options.base_url.trim().length === 0) {
      throw validationFailed([{ field: "base_url", issue: "obrigatório" }]);
    }
    if (options.model.trim().length === 0) {
      throw validationFailed([{ field: "model", issue: "obrigatório" }]);
    }
    this.#options = options;
    this.model_id = options.model;
    this.dimensions = options.dimensions ?? 0; // 0 = descoberto na 1ª resposta
  }

  async embed(
    texts: readonly string[],
  ): Promise<readonly (readonly number[])[]> {
    if (texts.length === 0) return [];
    const fetchFn = this.#options.fetch_fn ?? fetch;
    const url = `${this.#options.base_url.replace(/\/$/, "")}/embeddings`;
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      this.#options.timeout_ms ?? 30_000,
    );
    timer.unref?.();
    try {
      const response = await fetchFn(url, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "content-type": "application/json",
          ...(this.#options.api_key === undefined ||
          this.#options.api_key.length === 0
            ? {}
            : { authorization: `Bearer ${this.#options.api_key}` }),
        },
        body: JSON.stringify({ model: this.#options.model, input: [...texts] }),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw upstreamError(
          `Embeddings responderam ${response.status} em ${url}: ${detail.slice(0, 300)}`,
        );
      }
      const payload: unknown = await response.json();
      const data =
        typeof payload === "object" && payload !== null
          ? (payload as Record<string, unknown>)["data"]
          : undefined;
      if (!Array.isArray(data) || data.length !== texts.length) {
        throw upstreamError(
          "Embeddings: resposta sem um vetor por texto de entrada.",
        );
      }
      const sorted = [...data].sort((a, b) => {
        const indexOf = (entry: unknown): number =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as Record<string, unknown>)["index"] === "number"
            ? ((entry as Record<string, unknown>)["index"] as number)
            : 0;
        return indexOf(a) - indexOf(b);
      });
      return sorted.map((entry) => {
        const embedding =
          typeof entry === "object" && entry !== null
            ? (entry as Record<string, unknown>)["embedding"]
            : undefined;
        if (
          !Array.isArray(embedding) ||
          !embedding.every(
            (value) => typeof value === "number" && Number.isFinite(value),
          )
        ) {
          throw upstreamError("Embeddings: vetor inválido na resposta.");
        }
        const norm = Math.sqrt(
          embedding.reduce((sum, value) => sum + value * value, 0),
        );
        return norm === 0 ? embedding : embedding.map((value) => value / norm);
      });
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Default custo-zero: se EMBED_BASE_URL estiver setado, usa provider real
 * (Ollama/BYOK); senão, hash local. Nunca exige chave paga.
 */
export function createDefaultEmbedder(
  env: Readonly<Record<string, string | undefined>> = process.env,
): EmbeddingProvider {
  const baseUrl = env["EMBED_BASE_URL"];
  if (baseUrl !== undefined && baseUrl.length > 0) {
    return new OpenAICompatibleEmbeddingProvider({
      base_url: baseUrl,
      model: env["EMBED_MODEL"] ?? "nomic-embed-text",
      ...(env["EMBED_API_KEY"] === undefined
        ? {}
        : { api_key: env["EMBED_API_KEY"] }),
    });
  }
  return new HashEmbeddingProvider();
}
