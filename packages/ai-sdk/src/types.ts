/**
 * Contrato de mensagem e de conversa do ecossistema.
 *
 * Estes tipos são o motivo de existir multicanal de verdade: WhatsApp, Telegram, Web, voz e
 * mobile **traduzem** para cá; o motor de IA nunca sabe de onde veio a mensagem.
 *
 * Quebrar qualquer campo público deste arquivo exige ADR + major.
 *
 * @module @blueprints/ai-sdk/types
 */

/** De onde a mensagem veio. O motor de IA não deve ramificar por isto. */
export const CHANNELS = [
  "web",
  "mobile",
  "desktop",
  "whatsapp",
  "telegram",
  "voice",
  "api",
] as const;
export type Channel = (typeof CHANNELS)[number];

export const ROLES = ["system", "user", "assistant", "tool"] as const;
export type Role = (typeof ROLES)[number];

export interface TextPart {
  readonly type: "text";
  readonly text: string;
}

export interface ImagePart {
  readonly type: "image";
  /** `data:` URL, `https:` URL assinada ou referência de storage. Nunca base64 solto no payload de log. */
  readonly url: string;
  readonly mime_type?: string;
  readonly alt?: string;
}

export interface AudioPart {
  readonly type: "audio";
  readonly url: string;
  readonly mime_type?: string;
  readonly duration_s?: number;
  /** Transcrição já realizada pelo adaptador de canal, quando existir. */
  readonly transcript?: string;
}

export interface FilePart {
  readonly type: "file";
  readonly url: string;
  readonly filename?: string;
  readonly mime_type?: string;
}

export interface ToolCallPart {
  readonly type: "tool_call";
  readonly id: string;
  readonly name: string;
  readonly arguments: Readonly<Record<string, unknown>>;
}

export interface ToolResultPart {
  readonly type: "tool_result";
  readonly tool_call_id: string;
  readonly content: string;
  readonly is_error?: boolean;
}

export type ContentPart =
  TextPart | ImagePart | AudioPart | FilePart | ToolCallPart | ToolResultPart;

/** Mensagem canônica. Todo adaptador de canal produz isto e nada mais. */
export interface CanonicalMessage {
  readonly role: Role;
  readonly content: readonly ContentPart[];
  /** Preenchido pelo adaptador de canal; ausente em mensagens do sistema. */
  readonly channel?: Channel;
  /** Identificador do usuário **no canal** (ex.: número do WhatsApp). PII: nunca logar cru. */
  readonly channel_user_id?: string;
  readonly created_at?: string;
}

export function textMessage(role: Role, text: string): CanonicalMessage {
  return { role, content: [{ type: "text", text }] };
}

/** Extrai apenas o texto concatenado (para log, title generation, busca). */
export function messageText(message: CanonicalMessage): string {
  return message.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .filter((chunk) => chunk.length > 0)
    .join("\n");
}

// ── Requisição ───────────────────────────────────────────────────────────────

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
}

export interface ResponseFormat {
  readonly type: "text" | "json_object" | "json_schema";
  readonly schema?: Readonly<Record<string, unknown>>;
  readonly name?: string;
}

export interface Budget {
  /**
   * Reserva de custo desta requisição, em USD. O gateway soma a reserva ao gasto
   * do mês do tenant e rejeita (`quota_exceeded`) se passar do teto da chave.
   * Não é teto do custo real: o provider pode cobrar mais que a reserva, e o
   * custo real é contabilizado do mesmo jeito.
   */
  readonly max_cost_usd?: number;
  readonly timeout_ms?: number;
}

export interface ChatRequest {
  /**
   * `'auto'` delega a escolha ao gateway (por tarefa, custo e latência).
   * Qualquer outro valor é tratado como id explícito de modelo (`provider/model`).
   */
  readonly model: string;
  readonly messages: readonly CanonicalMessage[];
  /** Rótulo de roteamento e agregação de custo: `chat`, `summarize`, `extract`, `embed`. */
  readonly task?: string;
  readonly temperature?: number;
  readonly max_tokens?: number;
  readonly tools?: readonly ToolDefinition[];
  readonly response_format?: ResponseFormat;
  /** Rastreabilidade ponta a ponta. O gateway devolve o mesmo `request_id`. */
  readonly request_id?: string;
  /**
   * Streaming SSE. O cliente define isto por método (`chat` → `false`,
   * `chatStream` → `true`); quem chama o gateway sem o SDK usa o campo direto.
   */
  readonly stream?: boolean;
  readonly budget?: Budget;
  readonly metadata?: Readonly<Record<string, string>>;
}

// ── Resposta ─────────────────────────────────────────────────────────────────

export interface Usage {
  readonly input_tokens: number;
  readonly output_tokens: number;
  /** Custo real informado pelo provider (OpenRouter devolve por requisição). Não estime. */
  readonly cost_usd: number;
}

export interface ChatResponse {
  readonly id: string;
  readonly model: string;
  readonly provider: string;
  readonly message: CanonicalMessage;
  readonly finish_reason: "stop" | "length" | "tool_calls" | "content_filter";
  readonly usage: Usage;
  readonly latency_ms: number;
  readonly request_id: string;
}

/** Eventos de streaming. O cliente consome até `done` ou `error`. */
export type StreamEvent =
  | { readonly type: "delta"; readonly text: string }
  | { readonly type: "tool_call"; readonly call: ToolCallPart }
  | { readonly type: "usage"; readonly usage: Usage }
  | { readonly type: "done"; readonly id: string; readonly model: string }
  | {
      readonly type: "error";
      readonly code: string;
      readonly message: string;
      readonly request_id?: string;
    };

// ── Embeddings ───────────────────────────────────────────────────────────────

export interface EmbeddingRequest {
  /** `'auto'` usa a fila de embeddings do gateway; ou `provider:model` explícito. */
  readonly model: string;
  readonly input: string | readonly string[];
  /** Rótulo de agregação de custo. Padrão do gateway: `embed`. */
  readonly task?: string;
  /** Dimensão pedida ao provider, quando ele suporta truncar/projetar. */
  readonly dimensions?: number;
  readonly request_id?: string;
  readonly budget?: Budget;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface EmbeddingVector {
  readonly object: "embedding";
  readonly index: number;
  readonly embedding: readonly number[];
}

export interface EmbeddingResponse {
  readonly id: string;
  readonly object: "list";
  readonly data: readonly EmbeddingVector[];
  readonly model: string;
  readonly provider: string;
  readonly usage: Usage;
  readonly latency_ms: number;
  readonly request_id: string;
}
