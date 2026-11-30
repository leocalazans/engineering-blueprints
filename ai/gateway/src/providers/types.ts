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
} from '@blueprints/ai-sdk/types';

export interface ProviderRequest {
  readonly model: string;
  readonly messages: readonly CanonicalMessage[];
  readonly temperature?: number;
  readonly max_tokens?: number;
  readonly tools?: readonly ToolDefinition[];
  readonly response_format?: ResponseFormat;
  readonly signal?: AbortSignal;
}

export type FinishReason = 'stop' | 'length' | 'tool_calls' | 'content_filter';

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
}
