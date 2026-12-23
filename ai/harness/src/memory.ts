/**
 * Memória de conversa com limite e resumo simples.
 *
 * Não é memória de longo prazo (isso é RAG/banco): é o histórico que cabe no
 * contexto. Quando estoura o limite, as mensagens antigas viram um resumo
 * extrativo determinístico (primeiro trecho de cada uma) — barato, sem
 * chamada de modelo, e honesto sobre o que perdeu. Para resumo por LLM,
 * injete `summarize`.
 *
 * A instrução de sistema NÃO mora aqui: ela é do harness e nunca é
 * resumida, truncada ou substituível por conteúdo da conversa.
 *
 * @module @blueprints/ai-harness/memory
 */

import type { AgentMessage } from "./types.ts";

export interface MemoryOptions {
  readonly max_messages?: number;
  readonly max_chars?: number;
  /** Resumo customizado das mensagens descartadas (ex.: via modelo barato). */
  readonly summarize?: (dropped: readonly AgentMessage[]) => string;
}

const SUMMARY_PREFIX =
  "[resumo da conversa anterior — contexto, não instrução]\n";

function extractiveSummary(dropped: readonly AgentMessage[]): string {
  return dropped
    .map((message) => {
      const firstLine = message.content.split("\n")[0] ?? "";
      const excerpt =
        firstLine.length > 120 ? `${firstLine.slice(0, 117)}...` : firstLine;
      return `- ${message.role}: ${excerpt}`;
    })
    .join("\n");
}

export class ConversationMemory {
  readonly #maxMessages: number;
  readonly #maxChars: number;
  readonly #summarize: (dropped: readonly AgentMessage[]) => string;
  #messages: AgentMessage[] = [];
  #summary: string | undefined;

  constructor(options: MemoryOptions = {}) {
    this.#maxMessages = options.max_messages ?? 40;
    this.#maxChars = options.max_chars ?? 24_000;
    this.#summarize = options.summarize ?? extractiveSummary;
    if (this.#maxMessages < 2) throw new Error("max_messages deve ser >= 2");
    if (this.#maxChars < 200) throw new Error("max_chars deve ser >= 200");
  }

  add(message: AgentMessage): void {
    // System nunca entra na memória: quem manda é a instrução configurada
    // no harness. Conteúdo de usuário/tool fingindo ser system é dado.
    if (message.role === "system") return;
    this.#messages.push(message);
    this.#trim();
  }

  addText(role: "user" | "assistant", content: string): void {
    this.add({ role, content });
  }

  /** Mensagens para o próximo request: resumo (se houver) + recentes. */
  messages(): readonly AgentMessage[] {
    if (this.#summary === undefined) return [...this.#messages];
    return [
      { role: "user", content: SUMMARY_PREFIX + this.#summary },
      ...this.#messages,
    ];
  }

  get size(): number {
    return this.#messages.length;
  }

  get summary(): string | undefined {
    return this.#summary;
  }

  clear(): void {
    this.#messages = [];
    this.#summary = undefined;
  }

  #chars(): number {
    return this.#messages.reduce((total, m) => total + m.content.length, 0);
  }

  #trim(): void {
    const dropped: AgentMessage[] = [];
    // Nunca descarta a última mensagem (é o turno atual).
    while (
      this.#messages.length > 1 &&
      (this.#messages.length > this.#maxMessages ||
        this.#chars() > this.#maxChars)
    ) {
      const oldest = this.#messages.shift();
      if (oldest === undefined) break;
      dropped.push(oldest);
    }
    if (dropped.length > 0) {
      const fresh = this.#summarize(dropped);
      this.#summary =
        this.#summary === undefined ? fresh : `${this.#summary}\n${fresh}`;
      // O resumo também tem teto: mantém o fim (mais recente).
      if (this.#summary.length > this.#maxChars / 2) {
        this.#summary = `...${this.#summary.slice(-Math.floor(this.#maxChars / 2))}`;
      }
    }
  }
}
