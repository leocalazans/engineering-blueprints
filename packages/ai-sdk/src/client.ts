/**
 * Cliente do AI Gateway.
 *
 * Princípio: a aplicação **nunca** fala com um provider direto (OpenRouter, OpenAI, Anthropic).
 * Fala com `/v1/chat`. Trocar de provider é configuração do gateway, não deploy do app.
 *
 * @module @blueprints/ai-sdk/client
 */

import { AppError, asAppError, isAppError, upstreamError } from '@blueprints/kernel/errors';
import type { ErrorEnvelope } from '@blueprints/kernel/errors';
import type { ChatRequest, ChatResponse, StreamEvent } from './types.ts';

export interface GatewayClientOptions {
  /** Ex.: `https://ai.internal/v1` ou `http://localhost:8787/v1`. */
  readonly base_url: string;
  /** Chave da *aplicação* no gateway (não do provider). */
  readonly api_key: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly timeout_ms?: number;
  /** Injetável para teste. */
  readonly fetch?: typeof fetch;
}

export interface GatewayClient {
  chat(request: ChatRequest, signal?: AbortSignal): Promise<ChatResponse>;
  /** Assíncrono iterável: `for await (const event of client.chatStream(req))`. */
  chatStream(request: ChatRequest, signal?: AbortSignal): AsyncGenerator<StreamEvent, void, undefined>;
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

export function createGatewayClient(options: GatewayClientOptions): GatewayClient {
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeout_ms ?? 60_000;

  function headers(extra: Readonly<Record<string, string>> = {}): Record<string, string> {
    return {
      'content-type': 'application/json',
      accept: 'application/json',
      authorization: `Bearer ${options.api_key}`,
      ...(options.headers ?? {}),
      ...extra,
    };
  }

  async function toAppError(response: Response): Promise<AppError> {
    const raw = await response.text().catch(() => '');
    try {
      const envelope = JSON.parse(raw) as ErrorEnvelope;
      if (envelope?.error?.code) {
        return new AppError(envelope.error.code, envelope.error.message, {
          details: envelope.error.details,
          publicMessage: envelope.error.message,
        });
      }
    } catch {
      // corpo não é o envelope: cai no genérico abaixo
    }
    return upstreamError(`Gateway respondeu ${response.status}.`, {
      publicMessage: 'Serviço de IA indisponível no momento.',
      cause: raw.slice(0, 500),
    });
  }

  async function chat(request: ChatRequest, signal?: AbortSignal): Promise<ChatResponse> {
    const merged = signal ?? AbortSignal.timeout(request.budget?.timeout_ms ?? timeoutMs);
    let response: Response;
    try {
      response = await doFetch(joinUrl(options.base_url, 'chat'), {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify(request),
        signal: merged,
      });
    } catch (error) {
      const appError = asAppError(error);
      throw appError.code === 'internal_error'
        ? upstreamError('Falha de rede ao chamar o gateway.', { cause: error })
        : appError;
    }

    if (!response.ok) throw await toAppError(response);
    return (await response.json()) as ChatResponse;
  }

  async function* chatStream(
    request: ChatRequest,
    signal?: AbortSignal,
  ): AsyncGenerator<StreamEvent, void, undefined> {
    const merged = signal ?? AbortSignal.timeout(request.budget?.timeout_ms ?? timeoutMs);
    const response = await doFetch(joinUrl(options.base_url, 'chat'), {
      method: 'POST',
      headers: headers({ accept: 'text/event-stream' }),
      body: JSON.stringify({ ...request, stream: true }),
      signal: merged,
    });

    if (!response.ok) throw await toAppError(response);
    if (response.body === null) {
      throw upstreamError('Gateway não retornou corpo para streaming.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let boundary = buffer.indexOf('\n\n');
        while (boundary !== -1) {
          const frame = buffer.slice(0, boundary).trim();
          buffer = buffer.slice(boundary + 2);
          boundary = buffer.indexOf('\n\n');

          if (frame.length === 0) continue;
          const event = parseFrame(frame);
          if (event === null) continue;
          yield event;
          if (event.type === 'done' || event.type === 'error') return;
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  return { chat, chatStream };
}

function parseFrame(frame: string): StreamEvent | null {
  const dataLines = frame
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim());

  if (dataLines.length === 0) return null;
  const payload = dataLines.join('\n');
  if (payload === '[DONE]') return null;

  try {
    return JSON.parse(payload) as StreamEvent;
  } catch {
    return { type: 'error', code: 'bad_request', message: 'Evento de streaming inválido.' };
  }
}

export function isGatewayError(error: unknown): error is AppError {
  return isAppError(error);
}
