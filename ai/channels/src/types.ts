/**
 * Contrato de adaptador de canal.
 *
 * Adaptador traduz canal ↔ CanonicalMessage e nada mais: não decide
 * comportamento, não chama LLM, não guarda histórico. Quem processa é o
 * motor (harness/RAG), que recebe a mensagem já com identidade resolvida.
 *
 * @module @blueprints/ai-channels/types
 */

import type { CanonicalMessage, Channel } from "@blueprints/ai-sdk/types";

export interface InboundMessage {
  /** Id da mensagem NO canal — chave de deduplicação de entrega repetida. */
  readonly message_id: string;
  readonly conversation_id: string;
  /** Id do usuário no canal (telefone/chat id). PII: log só com hash. */
  readonly channel_user_id: string;
  readonly message: CanonicalMessage;
  readonly received_at: string;
}

export interface ChannelLimits {
  readonly max_chars: number;
  readonly max_attachment_mb: number;
}

export interface ChannelAdapter {
  readonly channel: Channel;
  readonly limits: ChannelLimits;
  /** Payload cru do webhook → mensagens canônicas (pode ser 0: status etc.). */
  readonly toCanonical: (payload: unknown) => readonly InboundMessage[];
  /** Mensagem canônica → payload(s) do canal, já divididos pelo limite. */
  readonly toChannel: (
    message: CanonicalMessage,
    target: { readonly channel_user_id: string },
  ) => readonly unknown[];
}

/** Transporte de saída injetável: fake em teste, HTTP real em produção. */
export interface ChannelTransport {
  readonly send: (payload: unknown) => Promise<void>;
}

export interface Identity {
  readonly sub: string;
  readonly tenant_id: string;
}

/**
 * Resolve `channel_user_id` → identidade do ecossistema ANTES do motor.
 * Desconhecido devolve `undefined` (o chamador decide: onboarding, recusa).
 */
export interface IdentityResolver {
  readonly resolve: (
    channel: Channel,
    channelUserId: string,
  ) => Promise<Identity | undefined> | Identity | undefined;
}

export class InMemoryIdentityResolver implements IdentityResolver {
  readonly #map = new Map<string, Identity>();

  link(channel: Channel, channelUserId: string, identity: Identity): void {
    this.#map.set(`${channel}:${channelUserId}`, identity);
  }

  resolve(channel: Channel, channelUserId: string): Identity | undefined {
    return this.#map.get(`${channel}:${channelUserId}`);
  }
}

/**
 * Deduplicação de entrega: webhook entrega at-least-once, o motor deve
 * processar uma vez. Em memória com teto (produção: tabela com TTL).
 */
export class MessageDedup {
  readonly #seen = new Map<string, number>();
  readonly #maxEntries: number;

  constructor(maxEntries = 10_000) {
    this.#maxEntries = maxEntries;
  }

  /** `true` se é a primeira vez que vemos este id (deve processar). */
  firstSeen(messageId: string): boolean {
    if (this.#seen.has(messageId)) return false;
    this.#seen.set(messageId, Date.now());
    if (this.#seen.size > this.#maxEntries) {
      const oldest = this.#seen.keys().next().value;
      if (oldest !== undefined) this.#seen.delete(oldest);
    }
    return true;
  }

  get size(): number {
    return this.#seen.size;
  }
}

/** Divide texto respeitando limite do canal, preferindo quebra de linha/espaço. */
export function splitText(text: string, maxChars: number): readonly string[] {
  if (maxChars < 20) throw new Error("max_chars deve ser >= 20");
  if (text.length <= maxChars) return [text];
  const parts: string[] = [];
  let rest = text;
  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars);
    const cut = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(" "));
    const at = cut > maxChars * 0.5 ? cut : maxChars;
    parts.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  if (rest.length > 0) parts.push(rest);
  return parts;
}
