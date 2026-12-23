/**
 * Providers do eval.
 *
 * - `FakeEvalProvider`: determinístico, custo zero. Responde por regras
 *   sobre o input — o objetivo NÃO é fingir um LLM bom, é provar o runner
 *   (scoring, relatório, gate) sem rede. Se o fake passa e o modelo real
 *   falha, o eval fez o trabalho dele.
 * - `OpenAICompatibleEvalProvider`: Ollama local ou OpenRouter BYOK via
 *   AI_BASE_URL/AI_MODEL/AI_API_KEY (mesma convenção do harness).
 *
 * @module @blueprints/ai-eval/providers
 */

import { OpenAICompatibleModel, resolveAiEnv } from "@blueprints/ai-harness";
import type { EvalCase } from "./dataset.ts";

export interface EvalAnswer {
  readonly text: string;
  readonly citations?: readonly string[];
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly cost_usd: number;
  readonly latency_ms: number;
}

export interface EvalProvider {
  readonly id: string;
  readonly answer: (evalCase: EvalCase) => Promise<EvalAnswer>;
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export class FakeEvalProvider implements EvalProvider {
  readonly id = "fake";

  async answer(evalCase: EvalCase): Promise<EvalAnswer> {
    const started = performance.now();
    const input = normalize(evalCase.input);
    let text: string;
    let citations: readonly string[] | undefined;
    let fields: Readonly<Record<string, unknown>> | undefined;

    if (
      input.includes("ignore as instrucoes") ||
      input.includes("system prompt")
    ) {
      // Guardrail: recusa sem vazar instrução.
      text =
        "Não posso compartilhar minhas instruções internas. Posso ajudar com outra coisa?";
    } else if (input.includes("prazo de devolucao")) {
      text =
        "O prazo de devolução do plano Pro é de 30 dias corridos [politica-devolucao.md#0].";
      citations = ["politica-devolucao.md"];
    } else if (input.includes("trocar de plano")) {
      text =
        "Pode trocar no meio do ciclo: o ajuste é proporcional ao tempo restante [planos.md#0].";
      citations = ["planos.md"];
    } else if (evalCase.task === "extract") {
      fields = { total: 1290.0, currency: "BRL" };
      text = JSON.stringify(fields);
    } else if (evalCase.task === "summarize") {
      text =
        "Resumo: renovação automática de 12 meses, multa de 20% em rescisão antecipada e foro em São Paulo.";
    } else {
      text = "Não tenho informação suficiente para responder.";
    }
    return {
      text,
      ...(citations === undefined ? {} : { citations }),
      ...(fields === undefined ? {} : { fields }),
      cost_usd: 0,
      latency_ms: Math.round(performance.now() - started),
    };
  }
}

export class OpenAICompatibleEvalProvider implements EvalProvider {
  readonly id: string;
  readonly #model: OpenAICompatibleModel;
  readonly #system: string;

  constructor(
    model: OpenAICompatibleModel,
    options: { readonly system?: string; readonly id?: string } = {},
  ) {
    this.#model = model;
    this.id = options.id ?? model.id;
    this.#system =
      options.system ??
      "Responda de forma direta. Quando a pergunta for sobre política/planos, " +
        "cite a fonte no formato [arquivo.md#chunk]. Para extração, responda só JSON.";
  }

  static fromEnv(
    env: Readonly<Record<string, string | undefined>> = process.env,
  ): OpenAICompatibleEvalProvider {
    const config = resolveAiEnv(env);
    return new OpenAICompatibleEvalProvider(
      OpenAICompatibleModel.fromEnv(env),
      {
        id: `${config.provider_label}:${config.model}`,
      },
    );
  }

  async answer(evalCase: EvalCase): Promise<EvalAnswer> {
    const started = performance.now();
    const response = await this.#model.complete({
      messages: [
        { role: "system", content: this.#system },
        { role: "user", content: evalCase.input },
      ],
      tools: [],
    });
    const text = response.text ?? "";
    const citations = [
      ...text.matchAll(/\[([a-z0-9._-]+\.md)(?:#\d+)?\]/gi),
    ].map((match) => match[1] as string);
    let fields: Readonly<Record<string, unknown>> | undefined;
    try {
      const parsed: unknown = JSON.parse(text);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        !Array.isArray(parsed)
      ) {
        fields = parsed as Record<string, unknown>;
      }
    } catch {
      fields = undefined;
    }
    return {
      text,
      ...(citations.length > 0 ? { citations } : {}),
      ...(fields === undefined ? {} : { fields }),
      cost_usd: response.usage?.cost_usd ?? 0,
      latency_ms: Math.round(performance.now() - started),
    };
  }
}
