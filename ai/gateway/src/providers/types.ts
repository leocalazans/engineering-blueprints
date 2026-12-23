/**
 * Interface de provider. Todo adaptador (OpenRouter, vLLM, Ollama, Bedrock…) implementa isto.
 *
 * `openai-compatible` cobre OpenRouter, vLLM e Ollama — é o formato que virou padrão de fato.
 * Novos providers com protocolo diferente entram como novo arquivo aqui; o resto do gateway
 * não muda.
 *
 * @module @blueprints/ai-gateway/providers/types
 */

import type {
  CanonicalMessage,
  ResponseFormat,
  StreamEvent,
  ToolDefinition,
  Usage,
} from "@blueprints/ai-sdk/types";

export interface ProviderRequest {
  readonly model: string;
  readonly messages: readonly CanonicalMessage[];
  readonly temperature?: number;
  readonly max_tokens?: number;
  readonly tools?: readonly ToolDefinition[];
  readonly response_format?: ResponseFormat;
  readonly signal?: AbortSignal;
  /**
   * BYOK por tenant: chave do provider trazida pelo cliente final (configurada na
   * chave de app, nunca enviada pelo cliente HTTP). Segredo: nunca logar nem ecoar
   * em erro. Ausente = chave do operador do gateway.
   */
  readonly api_key?: string;
}

export interface ProviderEmbeddingRequest {
  readonly model: string;
  readonly input: readonly string[];
  readonly dimensions?: number;
  readonly signal?: AbortSignal;
  /** BYOK por tenant — mesmo contrato de `ProviderRequest.api_key`. */
  readonly api_key?: string;
}

export interface ProviderEmbeddingResult {
  readonly model: string;
  /** Um vetor por input, na mesma ordem. */
  readonly embeddings: readonly (readonly number[])[];
  readonly usage: Usage;
  readonly latency_ms: number;
}

export type FinishReason = "stop" | "length" | "tool_calls" | "content_filter";

export interface ProviderChatResult {
  readonly model: string;
  readonly message: CanonicalMessage;
  readonly finish_reason: FinishReason;
  readonly usage: Usage;
  readonly latency_ms: number;
}

export interface ProviderAdapter {
  readonly id: string;
  readonly supports_streaming: boolean;
  /** Erros devem ser `AppError` do kernel para o fallback decidir sem heurística. */
  chat(request: ProviderRequest): Promise<ProviderChatResult>;
  stream(request: ProviderRequest): AsyncIterable<StreamEvent>;
  /** Opcional: provider só de chat não implementa; o gateway pula quem não tem. */
  embed?(request: ProviderEmbeddingRequest): Promise<ProviderEmbeddingResult>;
}
