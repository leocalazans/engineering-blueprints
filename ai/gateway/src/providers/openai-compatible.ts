/**
 * Adaptador OpenAI-compatible.
 *
 * OpenRouter, vLLM, Ollama, LM Studio, Together e outros falam este dialeto. Um adaptador
 * cobre todos eles — o que muda é `base_url`. É literalmente o que o ADR-0002 afirma:
 * OpenRouter é **um** adaptador, não o centro da arquitetura.
 *
 * @module @blueprints/ai-gateway/providers/openai-compatible
 */

import type {
  CanonicalMessage,
  ContentPart,
  StreamEvent,
  Usage,
} from "@blueprints/ai-sdk/types";
import {
  AppError,
  isAppError,
  validationFailed,
} from "@blueprints/kernel/errors";

import type {
  FinishReason,
  ProviderAdapter,
  ProviderChatResult,
  ProviderEmbeddingRequest,
  ProviderEmbeddingResult,
  ProviderRequest,
} from "./types.ts";

export interface OpenAiCompatibleOptions {
  readonly id: string;
  readonly base_url: string;
  readonly api_key: string;
  readonly extra_headers?: Readonly<Record<string, string>>;
  readonly timeout_ms?: number;
  readonly fetch?: typeof fetch;
}

const FINISH_REASONS: Readonly<Record<string, FinishReason>> = {
  stop: "stop",
  length: "length",
  tool_calls: "tool_calls",
  content_filter: "content_filter",
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function finishReasonOf(raw: unknown): FinishReason {
  return typeof raw === "string" ? (FINISH_REASONS[raw] ?? "stop") : "stop";
}

/**
 * Achata `CanonicalMessage` no formato `{role, content}` do dialeto OpenAI.
 *
 * Perdas são explícitas, não silenciosas:
 * - áudio só passa se houver `transcript` (quem transcreve é `ai/channels`);
 * - `file` exige extração de texto antes (`ai/rag-engine`) — o chat não é lugar de binário.
 */
export function toOpenAiMessages(
  messages: readonly CanonicalMessage[],
): unknown[] {
  const out: unknown[] = [];

  for (const message of messages) {
    const parts: unknown[] = [];
    const toolCalls: unknown[] = [];
    const toolResults: unknown[] = [];

    for (const part of message.content) {
      switch (part.type) {
        case "text":
          parts.push({ type: "text", text: part.text });
          break;
        case "image":
          parts.push({ type: "image_url", image_url: { url: part.url } });
          break;
        case "audio":
          if (part.transcript === undefined || part.transcript.length === 0) {
            throw validationFailed([
              {
                field: "messages",
                issue:
                  "audio exige transcript: transcreva no adaptador de canal (ai/channels)",
              },
            ]);
          }
          parts.push({ type: "text", text: part.transcript });
          break;
        case "file":
          throw validationFailed([
            {
              field: "messages",
              issue:
                "file exige extração de texto (ai/rag-engine) antes de ir ao chat",
            },
          ]);
        case "tool_call":
          toolCalls.push({
            id: part.id,
            type: "function",
            function: {
              name: part.name,
              arguments: JSON.stringify(part.arguments),
            },
          });
          break;
        case "tool_result":
          toolResults.push({
            role: "tool",
            tool_call_id: part.tool_call_id,
            content: part.content,
          });
          break;
      }
    }

    const allText = parts.every(
      (part) => (part as { type: string }).type === "text",
    );
    const content =
      parts.length === 0
        ? null
        : allText
          ? parts
              .map((part) => asString((part as { text?: string }).text))
              .join("\n")
          : parts;

    if (toolCalls.length > 0) {
      // Uma mensagem assistant com todos os tool_calls (e o texto junto), como o
      // dialeto espera — não uma mensagem por chamada.
      out.push({ role: "assistant", content, tool_calls: toolCalls });
    } else if (parts.length > 0) {
      out.push({ role: message.role, content });
    }
    out.push(...toolResults);
  }

  return out;
}

/** Custo vem do provider (`cost` no OpenRouter). Não estimamos por tabela própria. */
export function mapUsage(raw: unknown): Usage {
  const record = asRecord(raw);
  if (record === undefined)
    return { input_tokens: 0, output_tokens: 0, cost_usd: 0 };

  // Clamp em zero: usage negativo do provider viraria crédito no orçamento do tenant.
  return {
    input_tokens: Math.max(0, Math.trunc(asNumber(record["prompt_tokens"]))),
    output_tokens: Math.max(
      0,
      Math.trunc(asNumber(record["completion_tokens"])),
    ),
    cost_usd: Math.max(
      0,
      asNumber(record["cost"]) || asNumber(record["total_cost"]),
    ),
  };
}

async function mapHttpError(
  providerId: string,
  response: Response,
): Promise<AppError> {
  const detail = (await response.text().catch(() => "")).slice(0, 300);
  const base = { cause: detail };

  switch (response.status) {
    case 400:
    case 422:
      return new AppError(
        "bad_request",
        `provider ${providerId} rejeitou a requisição`,
        {
          ...base,
          publicMessage: "Requisição inválida para o modelo selecionado.",
        },
      );
    case 401:
    case 403:
      // Credencial de provider quebrada é problema nosso, não do cliente.
      return new AppError(
        "upstream_error",
        `provider ${providerId} recusou as credenciais`,
        {
          ...base,
          publicMessage: "Serviço de IA indisponível no momento.",
        },
      );
    case 404:
      return new AppError(
        "upstream_error",
        `provider ${providerId} não encontrou o modelo`,
        {
          ...base,
          publicMessage: "Modelo indisponível no momento.",
        },
      );
    case 429:
      return new AppError(
        "rate_limited",
        `provider ${providerId} limitou a taxa`,
        {
          ...base,
          publicMessage: "Muitas requisições. Tente novamente em instantes.",
        },
      );
    default:
      return new AppError(
        "upstream_error",
        `provider ${providerId} respondeu ${response.status}`,
        {
          ...base,
          publicMessage: "Serviço de IA indisponível no momento.",
        },
      );
  }
}

/** O contrato canônico achata `schema`/`name`; o dialeto OpenAI aninha em `json_schema`. */
function toOpenAiResponseFormat(
  format: NonNullable<ProviderRequest["response_format"]>,
): unknown {
  if (format.type !== "json_schema") return { type: format.type };
  return {
    type: "json_schema",
    json_schema: {
      name: format.name ?? "response",
      ...(format.schema === undefined ? {} : { schema: format.schema }),
    },
  };
}

export function createOpenAiCompatibleProvider(
  options: OpenAiCompatibleOptions,
): ProviderAdapter {
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeout_ms ?? 60_000;
  const base = options.base_url.replace(/\/+$/, "");
  const endpoint = `${base}/chat/completions`;

  function headers(
    stream: boolean,
    apiKeyOverride?: string,
  ): Record<string, string> {
    // BYOK por tenant vence a chave do operador; nunca vai para log/erro.
    const apiKey = apiKeyOverride ?? options.api_key;
    return {
      "content-type": "application/json",
      accept: stream ? "text/event-stream" : "application/json",
      // Provider local sem auth (Ollama): Bearer vazio só confunde o outro lado.
      ...(apiKey.length > 0 ? { authorization: `Bearer ${apiKey}` } : {}),
      ...(options.extra_headers ?? {}),
    };
  }

  function bodyOf(
    request: ProviderRequest,
    stream: boolean,
  ): Record<string, unknown> {
    return {
      model: request.model,
      messages: toOpenAiMessages(request.messages),
      ...(stream
        ? { stream: true, stream_options: { include_usage: true } }
        : { stream: false }),
      ...(request.temperature === undefined
        ? {}
        : { temperature: request.temperature }),
      ...(request.max_tokens === undefined
        ? {}
        : { max_tokens: request.max_tokens }),
      ...(request.response_format === undefined
        ? {}
        : { response_format: toOpenAiResponseFormat(request.response_format) }),
      ...(request.tools === undefined
        ? {}
        : {
            tools: request.tools.map((tool) => ({
              type: "function",
              function: {
                name: tool.name,
                description: tool.description,
                parameters: tool.parameters,
              },
            })),
          }),
    };
  }

  async function post(
    url: string,
    body: Record<string, unknown>,
    stream: boolean,
    signal: AbortSignal | undefined,
    apiKeyOverride?: string,
  ): Promise<Response> {
    let response: Response;

    try {
      response = await doFetch(url, {
        method: "POST",
        headers: headers(stream, apiKeyOverride),
        body: JSON.stringify(body),
        signal: signal ?? AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError(
        "upstream_error",
        `falha de rede ao chamar ${options.id}`,
        {
          publicMessage: "Serviço de IA indisponível no momento.",
          cause: error,
        },
      );
    }

    if (!response.ok) throw await mapHttpError(options.id, response);
    return response;
  }

  async function chat(request: ProviderRequest): Promise<ProviderChatResult> {
    const started = performance.now();
    const response = await post(
      endpoint,
      bodyOf(request, false),
      false,
      request.signal,
      request.api_key,
    );
    const payload = asRecord(await response.json().catch(() => undefined));

    if (payload === undefined) {
      throw new AppError(
        "upstream_error",
        `provider ${options.id} retornou corpo inválido`,
      );
    }

    const choices = payload["choices"];
    const first = Array.isArray(choices) ? asRecord(choices[0]) : undefined;
    const message =
      first === undefined ? undefined : asRecord(first["message"]);

    if (message === undefined) {
      // Alguns providers respondem 200 com { error: {...} } em vez de status de erro.
      const providerError = asRecord(payload["error"]);
      throw new AppError(
        "upstream_error",
        `provider ${options.id} retornou resposta sem message` +
          (providerError === undefined
            ? ""
            : `: ${asString(providerError["message"])}`),
        { publicMessage: "Serviço de IA indisponível no momento." },
      );
    }

    const content: ContentPart[] = [];
    const text = asString(message["content"]);
    const rawToolCalls = Array.isArray(message["tool_calls"])
      ? message["tool_calls"]
      : [];
    if (text.length > 0 || rawToolCalls.length === 0)
      content.push({ type: "text", text });
    for (const rawCall of rawToolCalls) {
      const call = asRecord(rawCall);
      const fn = call === undefined ? undefined : asRecord(call["function"]);
      if (call === undefined || fn === undefined) continue;
      let args: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(asString(fn["arguments"]) || "{}");
        if (isRecordLike(parsed)) args = parsed;
      } catch {
        // Arguments malformados do modelo: entrega {} em vez de derrubar a resposta;
        // quem executa a tool valida os parâmetros de qualquer jeito.
      }
      content.push({
        type: "tool_call",
        id: asString(call["id"]),
        name: asString(fn["name"]),
        arguments: args,
      });
    }

    return {
      model: asString(payload["model"]) || request.model,
      message: { role: "assistant", content },
      finish_reason: finishReasonOf(first?.["finish_reason"]),
      usage: mapUsage(payload["usage"]),
      latency_ms: Math.round(performance.now() - started),
    };
  }

  async function* stream(
    request: ProviderRequest,
  ): AsyncGenerator<StreamEvent, void, undefined> {
    const response = await post(
      endpoint,
      bodyOf(request, true),
      true,
      request.signal,
      request.api_key,
    );

    if (response.body === null) {
      throw new AppError(
        "upstream_error",
        `provider ${options.id} não retornou corpo em streaming`,
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let model = request.model;
    let id = `chatcmpl_${Date.now()}`;
    let usage: Usage | undefined;

    // tool_calls chegam fragmentados: id/nome no primeiro delta de cada `index`,
    // `arguments` como pedaços de string JSON. O contrato do ai-sdk entrega a
    // chamada montada (`tool_call` com arguments objeto), então acumulamos aqui e
    // emitimos uma vez, completa, antes de usage/done — nunca JSON pela metade.
    interface PendingToolCall {
      id: string;
      name: string;
      arguments_text: string;
    }
    const pendingToolCalls = new Map<number, PendingToolCall>();

    function* flushToolCalls(): Generator<StreamEvent, void, undefined> {
      const ordered = [...pendingToolCalls.entries()].sort(([a], [b]) => a - b);
      pendingToolCalls.clear();
      for (const [index, call] of ordered) {
        let args: Record<string, unknown> = {};
        try {
          const parsed: unknown = JSON.parse(call.arguments_text || "{}");
          if (isRecordLike(parsed)) args = parsed;
        } catch {
          // Arguments malformados do modelo: {} em vez de derrubar o stream
          // (mesma regra do chat sem streaming; quem executa a tool valida).
        }
        yield {
          type: "tool_call",
          call: {
            type: "tool_call",
            id: call.id.length > 0 ? call.id : `call_${index}`,
            name: call.name,
            arguments: args,
          },
        };
      }
    }

    // Processa um frame SSE. Retorna true quando o stream terminou ([DONE]/erro).
    function* processFrame(
      frame: string,
    ): Generator<StreamEvent, boolean, undefined> {
      const data = frame
        .split(/\r\n|\n|\r/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .join("\n");

      if (data.length === 0) return false;

      if (data === "[DONE]") {
        yield* flushToolCalls();
        if (usage !== undefined) yield { type: "usage", usage };
        yield { type: "done", id, model };
        return true;
      }

      let chunk: Record<string, unknown> | undefined;
      try {
        chunk = asRecord(JSON.parse(data));
      } catch {
        return false;
      }
      if (chunk === undefined) return false;

      const error = asRecord(chunk["error"]);
      if (error !== undefined) {
        yield {
          type: "error",
          code: "upstream_error",
          message: asString(error["message"]) || "erro do provider",
        };
        return true;
      }

      model = asString(chunk["model"]) || model;
      id = asString(chunk["id"]) || id;
      if (chunk["usage"] !== undefined) usage = mapUsage(chunk["usage"]);

      const choices = chunk["choices"];
      const first = Array.isArray(choices) ? asRecord(choices[0]) : undefined;
      const delta = first === undefined ? undefined : asRecord(first["delta"]);
      const text = delta === undefined ? "" : asString(delta["content"]);
      if (text.length > 0) yield { type: "delta", text };

      const rawToolCalls =
        delta === undefined ? undefined : delta["tool_calls"];
      if (Array.isArray(rawToolCalls)) {
        rawToolCalls.forEach((rawCall, position) => {
          const call = asRecord(rawCall);
          if (call === undefined) return;
          const index =
            typeof call["index"] === "number" && Number.isInteger(call["index"])
              ? (call["index"] as number)
              : position;
          const pending = pendingToolCalls.get(index) ?? {
            id: "",
            name: "",
            arguments_text: "",
          };
          const fn = asRecord(call["function"]);
          if (asString(call["id"]).length > 0)
            pending.id = asString(call["id"]);
          if (fn !== undefined && asString(fn["name"]).length > 0)
            pending.name = asString(fn["name"]);
          if (fn !== undefined)
            pending.arguments_text += asString(fn["arguments"]);
          pendingToolCalls.set(index, pending);
        });
      }

      // finish_reason fecha a(s) chamada(s): emite montadas antes do usage/done.
      if (
        first !== undefined &&
        typeof first["finish_reason"] === "string" &&
        first["finish_reason"].length > 0
      ) {
        yield* flushToolCalls();
      }
      return false;
    }

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        // SSE aceita LF, CRLF e CR; frame é separado por linha vazia.
        let boundary = /\r\n\r\n|\n\n|\r\r/.exec(buffer);
        while (boundary !== null) {
          const frame = buffer.slice(0, boundary.index);
          buffer = buffer.slice(boundary.index + boundary[0].length);
          boundary = /\r\n\r\n|\n\n|\r\r/.exec(buffer);

          if (yield* processFrame(frame)) {
            return;
          }
        }
      }

      // Frame final sem linha em branco ainda conta (usage costuma vir nele).
      const tail = buffer + decoder.decode();
      if (tail.trim().length > 0 && (yield* processFrame(tail))) {
        return;
      }

      // Provider fechou sem [DONE]: ainda é um stream válido, mas contabilizamos o usage.
      yield* flushToolCalls();
      if (usage !== undefined) yield { type: "usage", usage };
      yield { type: "done", id, model };
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  async function embed(
    request: ProviderEmbeddingRequest,
  ): Promise<ProviderEmbeddingResult> {
    const started = performance.now();
    const response = await post(
      `${base}/embeddings`,
      {
        model: request.model,
        input: [...request.input],
        ...(request.dimensions === undefined
          ? {}
          : { dimensions: request.dimensions }),
      },
      false,
      request.signal,
      request.api_key,
    );
    const payload = asRecord(await response.json().catch(() => undefined));
    const data = payload === undefined ? undefined : payload["data"];
    if (!Array.isArray(data)) {
      throw new AppError(
        "upstream_error",
        `provider ${options.id} retornou embeddings sem data`,
        {
          publicMessage: "Serviço de IA indisponível no momento.",
        },
      );
    }

    // Provider pode devolver fora de ordem: `index` é a verdade, não a posição.
    const embeddings: (readonly number[])[] = new Array(request.input.length);
    for (const rawItem of data) {
      const item = asRecord(rawItem);
      const index = item === undefined ? Number.NaN : asNumber(item["index"]);
      const vector = item?.["embedding"];
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= request.input.length ||
        !Array.isArray(vector) ||
        !vector.every((n) => typeof n === "number" && Number.isFinite(n))
      ) {
        throw new AppError(
          "upstream_error",
          `provider ${options.id} retornou vetor de embedding inválido`,
          {
            publicMessage: "Serviço de IA indisponível no momento.",
          },
        );
      }
      embeddings[index] = vector as number[];
    }
    if (embeddings.some((vector) => vector === undefined)) {
      throw new AppError(
        "upstream_error",
        `provider ${options.id} retornou menos embeddings que inputs`,
        {
          publicMessage: "Serviço de IA indisponível no momento.",
        },
      );
    }

    return {
      model: asString(payload?.["model"]) || request.model,
      embeddings,
      usage: mapUsage(payload?.["usage"]),
      latency_ms: Math.round(performance.now() - started),
    };
  }

  return { id: options.id, supports_streaming: true, chat, stream, embed };
}
