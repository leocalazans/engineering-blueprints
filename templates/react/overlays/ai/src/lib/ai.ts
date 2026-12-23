/**
 * Cliente de streaming do AI Gateway (overlay --with-ai).
 *
 * Autocontido de propósito: o template extraído não depende de workspace interno.
 * O contrato é o mesmo de `@blueprints/ai-sdk/types` — se mudar lá, mude aqui e versione.
 *
 * Regra de ouro: o navegador fala com o **gateway**, nunca com OpenRouter/OpenAI.
 * A chave de provider vive no servidor.
 */

export type Role = "system" | "user" | "assistant";

export interface TextPart {
  readonly type: "text";
  readonly text: string;
}

export interface ChatMessage {
  readonly role: Role;
  readonly content: readonly TextPart[];
}

export interface Usage {
  readonly input_tokens: number;
  readonly output_tokens: number;
  /** Custo real informado pelo provider. Não estime. */
  readonly cost_usd: number;
}

/** Mesma união de `@blueprints/ai-sdk/types` — inclusive `tool_call`. */
export type StreamEvent =
  | { readonly type: "delta"; readonly text: string }
  | {
      readonly type: "tool_call";
      readonly id: string;
      readonly name: string;
      readonly arguments: Readonly<Record<string, unknown>>;
    }
  | { readonly type: "usage"; readonly usage: Usage }
  | { readonly type: "done"; readonly id: string; readonly model: string }
  | {
      readonly type: "error";
      readonly code: string;
      readonly message: string;
      readonly request_id?: string;
    };

const GATEWAY_URL =
  (import.meta.env.VITE_AI_GATEWAY_URL as string | undefined) ?? "/api/ai/v1";
const APP_KEY = (import.meta.env.VITE_AI_APP_KEY as string | undefined) ?? "";

export function text(role: Role, value: string): ChatMessage {
  return { role, content: [{ type: "text", text: value }] };
}

function parseFrame(frame: string): StreamEvent | null {
  const data = frame
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("\n");

  if (data.length === 0 || data === "[DONE]") return null;
  return JSON.parse(data) as StreamEvent;
}

/**
 * Stream de eventos do gateway. Cancelar via `options.signal` faz o
 * `for await` lançar `AbortError` — trate no consumidor (botão "parar").
 */
export async function* streamChat(
  messages: readonly ChatMessage[],
  options: { readonly signal?: AbortSignal; readonly task?: string } = {},
): AsyncGenerator<StreamEvent, void, undefined> {
  const response = await fetch(`${GATEWAY_URL}/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "text/event-stream",
      ...(APP_KEY.length > 0 ? { authorization: `Bearer ${APP_KEY}` } : {}),
    },
    body: JSON.stringify({
      model: "auto",
      messages,
      stream: true,
      ...(options.task === undefined ? {} : { task: options.task }),
    }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string; request_id?: string };
    } | null;
    yield {
      type: "error",
      code: body?.error?.code ?? String(response.status),
      message: body?.error?.message ?? "Falha no gateway",
      ...(body?.error?.request_id === undefined
        ? {}
        : { request_id: body.error.request_id }),
    };
    return;
  }

  const reader = response.body?.getReader();
  if (reader === undefined) {
    yield { type: "error", code: "no_body", message: "Streaming indisponível" };
    return;
  }

  const decoder = new TextDecoder();
  let buffer = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      // No fim do stream, o último frame pode vir sem o `\n\n` final
      // (proxy que fecha a conexão): ele ainda é um evento válido.
      buffer += done
        ? decoder.decode()
        : decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");

      const frames: string[] = [];
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        frames.push(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf("\n\n");
      }
      if (done && buffer.trim().length > 0) frames.push(buffer);

      for (const frame of frames) {
        let event: StreamEvent | null;
        try {
          event = parseFrame(frame);
        } catch {
          yield {
            type: "error",
            code: "bad_frame",
            message: "Evento inválido do gateway",
          };
          return;
        }
        if (event === null) continue;
        yield event;
        if (event.type === "done" || event.type === "error") return;
      }

      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
