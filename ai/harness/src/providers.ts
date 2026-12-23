/**
 * Providers de modelo do harness.
 *
 * Custo zero por padrão, nesta ordem:
 * 1. `FakeModel` — determinístico, para testes e eval. Sem rede, sem chave.
 * 2. Ollama local (`http://localhost:11434/v1`) — modelo na sua máquina.
 * 3. OpenRouter BYOK — sua chave, modelos `:free` custam zero (com rate
 *    limit); modelos pagos só se você apontar para um.
 *
 * Configuração por env (compartilhada com rag/eval):
 *   AI_BASE_URL  default http://localhost:11434/v1 (Ollama)
 *   AI_MODEL     default qwen2.5:7b-instruct
 *   AI_API_KEY   opcional no Ollama; obrigatória no OpenRouter (BYOK)
 * Se `OPENROUTER_API_KEY` existir e `AI_BASE_URL` não, usa OpenRouter.
 *
 * @module @blueprints/ai-harness/providers
 */

import { upstreamError, validationFailed } from "@blueprints/kernel/errors";
import type {
  AgentMessage,
  ModelProvider,
  ModelRequest,
  ModelResponse,
  ToolCall,
} from "./types.ts";

export type FakeStep =
  | ModelResponse
  | ((
      request: ModelRequest,
      step: number,
    ) => ModelResponse | Promise<ModelResponse>);

/**
 * Modelo falso roteirizado: cada chamada consome o próximo passo do roteiro.
 * É o que torna loop/guardrail/eval testáveis sem rede nem custo.
 */
export class FakeModel implements ModelProvider {
  readonly id = "fake";
  readonly model_id = "fake";
  readonly requests: ModelRequest[] = [];
  readonly #steps: readonly FakeStep[];
  readonly #costPerCallUsd: number;
  #cursor = 0;

  constructor(
    steps: readonly FakeStep[],
    options: { readonly cost_per_call_usd?: number } = {},
  ) {
    this.#steps = steps;
    this.#costPerCallUsd = options.cost_per_call_usd ?? 0;
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    this.requests.push(request);
    const step = this.#steps[this.#cursor];
    this.#cursor += 1;
    if (step === undefined) {
      throw upstreamError(
        `FakeModel: roteiro esgotado na chamada ${this.#cursor}`,
      );
    }
    const response =
      typeof step === "function" ? await step(request, this.#cursor - 1) : step;
    return {
      ...response,
      usage: response.usage ?? {
        input_tokens: 0,
        output_tokens: 0,
        cost_usd: this.#costPerCallUsd,
      },
    };
  }
}

export interface OpenAICompatibleOptions {
  readonly base_url: string;
  readonly model: string;
  readonly api_key?: string;
  readonly fetch_fn?: typeof fetch;
  readonly extra_headers?: Readonly<Record<string, string>>;
  readonly timeout_ms?: number;
}

export interface AiEnvConfig {
  readonly base_url: string;
  readonly model: string;
  readonly api_key: string | undefined;
  readonly provider_label: "ollama-local" | "openrouter-byok" | "custom";
}

/** Resolve AI_* do ambiente. Default: Ollama local, custo zero, sem chave. */
export function resolveAiEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): AiEnvConfig {
  const openRouterKey = env["OPENROUTER_API_KEY"];
  const baseUrl = env["AI_BASE_URL"];
  if (
    baseUrl === undefined &&
    openRouterKey !== undefined &&
    openRouterKey.length > 0
  ) {
    return {
      base_url: "https://openrouter.ai/api/v1",
      model: env["AI_MODEL"] ?? "deepseek/deepseek-chat-v3-0324:free",
      api_key: env["AI_API_KEY"] ?? openRouterKey,
      provider_label: "openrouter-byok",
    };
  }
  const resolvedBase = baseUrl ?? "http://localhost:11434/v1";
  return {
    base_url: resolvedBase,
    model: env["AI_MODEL"] ?? "qwen2.5:7b-instruct",
    api_key: env["AI_API_KEY"],
    provider_label: resolvedBase.includes("openrouter.ai")
      ? "openrouter-byok"
      : resolvedBase.includes("localhost") || resolvedBase.includes("127.0.0.1")
        ? "ollama-local"
        : "custom",
  };
}

function toWireMessage(message: AgentMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return {
      role: "tool",
      content: message.content,
      tool_call_id: message.tool_call_id ?? "",
    };
  }
  if (
    message.role === "assistant" &&
    message.tool_calls !== undefined &&
    message.tool_calls.length > 0
  ) {
    return {
      role: "assistant",
      content: message.content.length > 0 ? message.content : null,
      tool_calls: message.tool_calls.map((call) => ({
        id: call.id,
        type: "function",
        function: {
          name: call.name,
          arguments: JSON.stringify(call.arguments),
        },
      })),
    };
  }
  return { role: message.role, content: message.content };
}

function parseToolCalls(raw: unknown): readonly ToolCall[] {
  if (!Array.isArray(raw)) return [];
  const calls: ToolCall[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    const fn = record["function"];
    if (typeof fn !== "object" || fn === null) continue;
    const fnRecord = fn as Record<string, unknown>;
    const name = fnRecord["name"];
    if (typeof name !== "string" || name.length === 0) continue;
    let args: Record<string, unknown> = {};
    const rawArgs = fnRecord["arguments"];
    if (typeof rawArgs === "string" && rawArgs.trim().length > 0) {
      try {
        const parsed: unknown = JSON.parse(rawArgs);
        if (
          typeof parsed === "object" &&
          parsed !== null &&
          !Array.isArray(parsed)
        ) {
          args = parsed as Record<string, unknown>;
        }
      } catch {
        // Argumentos malformados viram {} e a validação de schema do
        // harness devolve o erro ao modelo — não derruba o loop.
        args = { __malformed_arguments: rawArgs };
      }
    } else if (
      typeof rawArgs === "object" &&
      rawArgs !== null &&
      !Array.isArray(rawArgs)
    ) {
      args = rawArgs as Record<string, unknown>;
    }
    calls.push({
      id:
        typeof record["id"] === "string"
          ? record["id"]
          : `call_${calls.length + 1}`,
      name,
      arguments: args,
    });
  }
  return calls;
}

/**
 * Provider OpenAI-compatible (`/chat/completions` com tools).
 * Serve Ollama, OpenRouter (BYOK), vLLM e o próprio gateway deste repo.
 */
export class OpenAICompatibleModel implements ModelProvider {
  readonly id: string;
  readonly model_id: string;
  readonly #options: OpenAICompatibleOptions;

  constructor(options: OpenAICompatibleOptions) {
    if (options.base_url.trim().length === 0) {
      throw validationFailed([{ field: "base_url", issue: "obrigatório" }]);
    }
    if (options.model.trim().length === 0) {
      throw validationFailed([{ field: "model", issue: "obrigatório" }]);
    }
    this.#options = options;
    this.id = `openai-compatible:${options.model}`;
    this.model_id = options.model;
  }

  static fromEnv(
    env: Readonly<Record<string, string | undefined>> = process.env,
  ): OpenAICompatibleModel {
    const config = resolveAiEnv(env);
    return new OpenAICompatibleModel({
      base_url: config.base_url,
      model: config.model,
      ...(config.api_key === undefined ? {} : { api_key: config.api_key }),
    });
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    const fetchFn = this.#options.fetch_fn ?? fetch;
    const url = `${this.#options.base_url.replace(/\/$/, "")}/chat/completions`;
    const timeoutMs = this.#options.timeout_ms ?? 60_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    const onAbort = (): void => controller.abort();
    request.signal?.addEventListener("abort", onAbort, { once: true });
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
          ...this.#options.extra_headers,
        },
        body: JSON.stringify({
          model: this.#options.model,
          messages: request.messages.map(toWireMessage),
          ...(request.tools.length === 0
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
                tool_choice: "auto",
              }),
        }),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw upstreamError(
          `Provider respondeu ${response.status} em ${url}: ${detail.slice(0, 300)}`,
        );
      }
      const payload: unknown = await response.json();
      if (typeof payload !== "object" || payload === null) {
        throw upstreamError("Provider devolveu payload não-objeto.");
      }
      const record = payload as Record<string, unknown>;
      const choices = record["choices"];
      const first = Array.isArray(choices) ? choices[0] : undefined;
      if (typeof first !== "object" || first === null) {
        throw upstreamError("Provider devolveu resposta sem choices.");
      }
      const message = (first as Record<string, unknown>)["message"];
      if (typeof message !== "object" || message === null) {
        throw upstreamError("Provider devolveu choice sem message.");
      }
      const messageRecord = message as Record<string, unknown>;
      const usageRaw = record["usage"];
      const usageRecord =
        typeof usageRaw === "object" && usageRaw !== null
          ? (usageRaw as Record<string, unknown>)
          : {};
      const numberOr = (value: unknown): number =>
        typeof value === "number" && Number.isFinite(value) && value >= 0
          ? value
          : 0;
      const toolCalls = parseToolCalls(messageRecord["tool_calls"]);
      return {
        ...(typeof messageRecord["content"] === "string"
          ? { text: messageRecord["content"] }
          : {}),
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        usage: {
          input_tokens: numberOr(usageRecord["prompt_tokens"]),
          output_tokens: numberOr(usageRecord["completion_tokens"]),
          // OpenRouter informa custo real em usage.cost; Ollama não cobra.
          cost_usd: numberOr(usageRecord["cost"]),
        },
      };
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw upstreamError(
          `Provider não respondeu em ${timeoutMs}ms (${url}).`,
          { cause: error },
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener("abort", onAbort);
    }
  }
}
