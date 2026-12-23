/**
 * Cliente do AI Gateway.
 *
 * Princípio: a aplicação **nunca** fala com um provider direto (OpenRouter, OpenAI, Anthropic).
 * Fala com `/v1/chat`. Trocar de provider é configuração do gateway, não deploy do app.
 *
 * @module @blueprints/ai-sdk/client
 */

import {
  AppError,
  ERROR_CODES,
  isAppError,
  upstreamError,
} from "@blueprints/kernel/errors";
import type { ErrorCode, ErrorEnvelope } from "@blueprints/kernel/errors";
import type {
  ChatRequest,
  ChatResponse,
  EmbeddingRequest,
  EmbeddingResponse,
  StreamEvent,
} from "./types.ts";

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
  embeddings(
    request: EmbeddingRequest,
    signal?: AbortSignal,
  ): Promise<EmbeddingResponse>;
  /** Assíncrono iterável: `for await (const event of client.chatStream(req))`. */
  chatStream(
    request: ChatRequest,
    signal?: AbortSignal,
  ): AsyncGenerator<StreamEvent, void, undefined>;
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrorCode(value: unknown): value is ErrorCode {
  return (
    typeof value === "string" &&
    (ERROR_CODES as readonly string[]).includes(value)
  );
}

const STREAM_EVENT_TYPES = new Set([
  "delta",
  "tool_call",
  "usage",
  "done",
  "error",
]);

/** Shape mínima de um evento: JSON válido com `type` desconhecido não é evento. */
function asStreamEvent(value: unknown): StreamEvent | null {
  if (
    !isRecord(value) ||
    typeof value["type"] !== "string" ||
    !STREAM_EVENT_TYPES.has(value["type"])
  ) {
    return null;
  }
  return value as unknown as StreamEvent;
}

/** Shape mínima da resposta: 200 com corpo qualquer não vira `ChatResponse` por cast. */
function asChatResponse(value: unknown): ChatResponse | null {
  if (!isRecord(value)) return null;
  const message = value["message"];
  const usage = value["usage"];
  if (
    typeof value["id"] !== "string" ||
    typeof value["model"] !== "string" ||
    !isRecord(message) ||
    !Array.isArray(message["content"]) ||
    !isRecord(usage) ||
    typeof usage["cost_usd"] !== "number"
  ) {
    return null;
  }
  return value as unknown as ChatResponse;
}

function asEmbeddingResponse(value: unknown): EmbeddingResponse | null {
  if (!isRecord(value) || !Array.isArray(value["data"])) return null;
  const usage = value["usage"];
  if (
    typeof value["id"] !== "string" ||
    typeof value["model"] !== "string" ||
    !isRecord(usage) ||
    typeof usage["cost_usd"] !== "number" ||
    !value["data"].every(
      (item) =>
        isRecord(item) &&
        typeof item["index"] === "number" &&
        Array.isArray(item["embedding"]) &&
        item["embedding"].every((n) => typeof n === "number"),
    )
  ) {
    return null;
  }
  return value as unknown as EmbeddingResponse;
}

export function createGatewayClient(
  options: GatewayClientOptions,
): GatewayClient {
  // Falha na construção, não na primeira chamada em produção.
  let parsedBase: URL;
  try {
    parsedBase = new URL(options.base_url);
  } catch {
    throw new AppError(
      "bad_request",
      `base_url inválida: "${options.base_url}"`,
    );
  }
  if (parsedBase.protocol !== "http:" && parsedBase.protocol !== "https:") {
    throw new AppError(
      "bad_request",
      `base_url deve ser http(s), não "${parsedBase.protocol}"`,
    );
  }
  if (options.api_key.trim().length === 0) {
    throw new AppError(
      "bad_request",
      "api_key vazia: informe a chave da aplicação no gateway",
    );
  }

  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeout_ms ?? 60_000;

  function headers(
    request: { readonly request_id?: string },
    extra: Readonly<Record<string, string>> = {},
  ): Record<string, string> {
    return {
      accept: "application/json",
      ...(options.headers ?? {}),
      ...extra,
      // Contrato por último: header extra não troca a credencial nem o formato.
      "content-type": "application/json",
      authorization: `Bearer ${options.api_key}`,
      ...(request.request_id === undefined
        ? {}
        : { "x-request-id": request.request_id }),
    };
  }

  function signalFor(
    request: { readonly budget?: { readonly timeout_ms?: number } },
    signal?: AbortSignal,
  ): AbortSignal {
    const timeout = AbortSignal.timeout(
      request.budget?.timeout_ms ?? timeoutMs,
    );
    // Signal do chamador não desliga o timeout: os dois valem.
    return signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
  }

  async function toAppError(response: Response): Promise<AppError> {
    const raw = await response.text().catch(() => "");
    const retryAfter = response.headers.get("retry-after");
    try {
      const envelope = JSON.parse(raw) as ErrorEnvelope;
      // Code fora do vocabulário do kernel não vira AppError com status undefined:
      // quem respondeu isso não é (ou não está falando como) o gateway.
      if (isErrorCode(envelope?.error?.code)) {
        return new AppError(envelope.error.code, envelope.error.message, {
          details: envelope.error.details,
          publicMessage: envelope.error.message,
          ...(typeof envelope.error.request_id === "string"
            ? { request_id: envelope.error.request_id }
            : {}),
          ...(retryAfter === null
            ? {}
            : { headers: { "retry-after": retryAfter } }),
        });
      }
    } catch {
      // corpo não é o envelope: cai no genérico abaixo
    }
    return upstreamError(`Gateway respondeu ${response.status}.`, {
      publicMessage: "Serviço de IA indisponível no momento.",
      cause: raw.slice(0, 500),
      ...(retryAfter === null
        ? {}
        : { headers: { "retry-after": retryAfter } }),
    });
  }

  async function post(
    request: ChatRequest,
    stream: boolean,
    signal?: AbortSignal,
  ): Promise<Response> {
    try {
      return await doFetch(joinUrl(options.base_url, "chat"), {
        method: "POST",
        headers: headers(
          request,
          stream ? { accept: "text/event-stream" } : {},
        ),
        body: JSON.stringify({ ...request, stream }),
        signal: signalFor(request, signal),
      });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw upstreamError("Falha de rede ao chamar o gateway.", {
        publicMessage: "Serviço de IA indisponível no momento.",
        cause: error,
      });
    }
  }

  async function chat(
    request: ChatRequest,
    signal?: AbortSignal,
  ): Promise<ChatResponse> {
    const response = await post(request, false, signal);
    if (!response.ok) throw await toAppError(response);

    const parsed = asChatResponse(await response.json().catch(() => undefined));
    if (parsed === null) {
      throw upstreamError(
        "Gateway respondeu 200 com corpo fora do contrato ChatResponse.",
        {
          publicMessage: "Serviço de IA indisponível no momento.",
        },
      );
    }
    return parsed;
  }

  async function* chatStream(
    request: ChatRequest,
    signal?: AbortSignal,
  ): AsyncGenerator<StreamEvent, void, undefined> {
    const response = await post(request, true, signal);

    if (!response.ok) throw await toAppError(response);
    if (response.body === null) {
      throw upstreamError("Gateway não retornou corpo para streaming.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    // SSE aceita LF, CRLF e CR como fim de linha; frame é separado por linha vazia.
    const boundaryOf = (
      text: string,
    ): { index: number; length: number } | null => {
      const match = /\r\n\r\n|\n\n|\r\r/.exec(text);
      return match === null
        ? null
        : { index: match.index, length: match[0].length };
    };

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let boundary = boundaryOf(buffer);
        while (boundary !== null) {
          const frame = buffer.slice(0, boundary.index).trim();
          buffer = buffer.slice(boundary.index + boundary.length);
          boundary = boundaryOf(buffer);

          if (frame.length === 0) continue;
          const event = parseFrame(frame);
          if (event === null) continue;
          yield event;
          if (event.type === "done" || event.type === "error") return;
        }
      }

      // Frame final sem linha em branco ainda é um evento: não descartar.
      const tail = (buffer + decoder.decode()).trim();
      if (tail.length > 0) {
        const event = parseFrame(tail);
        if (event !== null) yield event;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  async function embeddings(
    request: EmbeddingRequest,
    signal?: AbortSignal,
  ): Promise<EmbeddingResponse> {
    let response: Response;
    try {
      response = await doFetch(joinUrl(options.base_url, "embeddings"), {
        method: "POST",
        headers: headers(request),
        body: JSON.stringify(request),
        signal: signalFor(request, signal),
      });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw upstreamError("Falha de rede ao chamar o gateway.", {
        publicMessage: "Serviço de IA indisponível no momento.",
        cause: error,
      });
    }
    if (!response.ok) throw await toAppError(response);
    const parsed = asEmbeddingResponse(
      await response.json().catch(() => undefined),
    );
    if (parsed === null) {
      throw upstreamError(
        "Gateway respondeu 200 com corpo fora do contrato EmbeddingResponse.",
        {
          publicMessage: "Serviço de IA indisponível no momento.",
        },
      );
    }
    return parsed;
  }

  return { chat, chatStream, embeddings };
}

function parseFrame(frame: string): StreamEvent | null {
  const dataLines = frame
    .split(/\r\n|\n|\r/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim());

  if (dataLines.length === 0) return null;
  const payload = dataLines.join("\n");
  if (payload === "[DONE]") return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return {
      type: "error",
      code: "upstream_error",
      message: "Evento de streaming inválido.",
    };
  }
  return (
    asStreamEvent(parsed) ?? {
      type: "error",
      code: "upstream_error",
      message: "Evento de streaming fora do contrato.",
    }
  );
}

export function isGatewayError(error: unknown): error is AppError {
  return isAppError(error);
}
