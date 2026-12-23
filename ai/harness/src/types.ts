/**
 * Tipos do harness de agente.
 *
 * O harness é o loop que transforma "chamar um modelo" em agente: o modelo
 * pede ferramentas, o harness valida/executa/devolve, e repete até resposta
 * final, limite de passos ou limite de custo. O modelo nunca executa nada
 * diretamente — quem executa é o harness, sob guardrails.
 *
 * @module @blueprints/ai-harness/types
 */

/** Subconjunto de JSON Schema aceito na definição de uma tool. */
export interface JsonSchema {
  readonly type?:
    "object" | "string" | "number" | "integer" | "boolean" | "array";
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly items?: JsonSchema;
  readonly enum?: readonly unknown[];
  readonly additionalProperties?: boolean;
  readonly description?: string;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
}

export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: Readonly<Record<string, unknown>>;
}

export type AgentRole = "system" | "user" | "assistant" | "tool";

export interface AgentMessage {
  readonly role: AgentRole;
  readonly content: string;
  /** Presente em mensagens `tool`: qual chamada esta mensagem responde. */
  readonly tool_call_id?: string;
  /** Presente em mensagens `assistant` que pediram ferramentas. */
  readonly tool_calls?: readonly ToolCall[];
}

export interface ToolContext {
  readonly signal: AbortSignal;
}

/**
 * Nível de autonomia da tool:
 * 1 = consulta/leitura, executa direto;
 * 2 = escrita operacional (orçamento, agendamento), exige confirmação;
 * 3 = sensível (desconto, refund, delete, preço), só dono confirma —
 *     afirmação do cliente NUNCA executa nível 3.
 * Tool sem nível declarado é tratada como nível 3 (deny-by-default).
 */
export type AutonomyLevel = 1 | 2 | 3;

export interface Tool {
  readonly name: string;
  readonly description: string;
  readonly parameters: JsonSchema;
  readonly level?: AutonomyLevel;
  readonly execute: (
    args: Readonly<Record<string, unknown>>,
    ctx: ToolContext,
  ) => Promise<unknown> | unknown;
}

/** O que o modelo enxerga de uma tool (sem o `execute`). */
export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: JsonSchema;
}

export interface ModelUsage {
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cost_usd: number;
}

export interface ModelRequest {
  readonly messages: readonly AgentMessage[];
  readonly tools: readonly ToolSpec[];
  readonly signal?: AbortSignal;
}

export interface ModelResponse {
  readonly text?: string;
  readonly tool_calls?: readonly ToolCall[];
  readonly usage?: ModelUsage;
}

/**
 * Provider de modelo do harness. Implementações: `FakeModel` (testes,
 * determinístico, custo zero) e `OpenAICompatibleModel` (Ollama local,
 * OpenRouter BYOK, vLLM — qualquer endpoint `/chat/completions`).
 */
export interface ModelProvider {
  readonly id: string;
  /** Id do modelo (allowlist/auditoria), quando conhecido. */
  readonly model_id?: string;
  readonly complete: (request: ModelRequest) => Promise<ModelResponse>;
}
