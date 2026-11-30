/**
 * @blueprints/ai-sdk — contrato de conversa e cliente do AI Gateway.
 *
 * Camadas:
 *   app  →  este SDK  →  AI Gateway  →  provider (OpenRouter, vLLM, ...)
 *
 * @packageDocumentation
 */

export * from './types.ts';
export * from './client.ts';
