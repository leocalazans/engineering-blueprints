/**
 * Cliente de streaming do AI Gateway (overlay --with-ai).
 *
 * Autocontido de propósito: o template extraído não depende de workspace interno.
 * O contrato é o mesmo de `@blueprints/ai-sdk/types` — se mudar lá, mude aqui e versione.
 *
 * Regra de ouro: o navegador fala com o **gateway**, nunca com OpenRouter/OpenAI.
 * A chave de provider vive no servidor.
 */

export type Role = 'system' | 'user' | 'assistant';

export interface TextPart {
  readonly type: 'text';
  readonly text: string;
}

export interface ChatMessage {
  readonly role: Role;
  readonly content: readonly TextPart[];
}

export interface StreamEvent {
  readonly type: 'delta' | 'usage' | 'done' | 'error';
  readonly text?: string;
  readonly code?: string;
  readonly message?: string;
  readonly usage?: { readonly input_tokens: number; readonly output_tokens: number; readonly cost_usd: number };
}

const GATEWAY_URL = (import.meta.env.VITE_AI_GATEWAY_URL as string | undefined) ?? '/api/ai/v1';
const APP_KEY = (import.meta.env.VITE_AI_APP_KEY as string | undefined) ?? '';

export function text(role: Role, value: string): ChatMessage {
  return { role, content: [{ type: 'text', text: value }] };
}

export async function* streamChat(
  messages: readonly ChatMessage[],
  options: { readonly signal?: AbortSignal; readonly task?: string } = {},
): AsyncGenerator<StreamEvent, void, undefined> {
  const response = await fetch(`${GATEWAY_URL}/chat`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      ...(APP_KEY.length > 0 ? { authorization: `Bearer ${APP_KEY}` } : {}),
    },
    body: JSON.stringify({
      model: 'auto',
      messages,
      stream: true,
      ...(options.task === undefined ? {} : { task: options.task }),
    }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    yield { type: 'error', code: String(response.status), message: body?.error?.message ?? 'Falha no gateway' };
    return;
  }

  const reader = response.body?.getReader();
  if (reader === undefined) {
    yield { type: 'error', code: 'no_body', message: 'Streaming indisponível' };
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf('\n\n');

      const data = frame
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('');

      if (data.length === 0 || data === '[DONE]') continue;
      try {
        const event = JSON.parse(data) as StreamEvent;
        yield event;
        if (event.type === 'done' || event.type === 'error') return;
      } catch {
        yield { type: 'error', code: 'bad_frame', message: 'Evento inválido do gateway' };
        return;
      }
    }
  }
}
