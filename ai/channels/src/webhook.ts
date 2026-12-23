/**
 * Canal webhook HTTP genérico — a referência simples e provada.
 *
 * Entrada: `POST` JSON `{ id, user_id, conversation_id?, text, timestamp? }`
 * com header `x-signature: sha256=<hmac>` quando há segredo configurado.
 * Saída: `POST` JSON `{ to, text }` para a URL de callback (ou transporte
 * injetado), dividido pelo limite de caracteres.
 *
 * É o adaptador para integrar qualquer sistema que fale HTTP (site, app
 * próprio, n8n, outro serviço) sem depender de plataforma de mensageria.
 *
 * @module @blueprints/ai-channels/webhook
 */

import type { CanonicalMessage } from "@blueprints/ai-sdk/types";
import { messageText } from "@blueprints/ai-sdk/types";
import { validationFailed } from "@blueprints/kernel/errors";
import { splitText } from "./types.ts";
import type {
  ChannelAdapter,
  ChannelLimits,
  ChannelTransport,
  InboundMessage,
} from "./types.ts";

export interface WebhookChannelOptions {
  readonly max_chars?: number;
}

export class WebhookChannelAdapter implements ChannelAdapter {
  readonly channel = "api" as const;
  readonly limits: ChannelLimits;

  constructor(options: WebhookChannelOptions = {}) {
    this.limits = {
      max_chars: options.max_chars ?? 4_000,
      max_attachment_mb: 10,
    };
  }

  toCanonical(payload: unknown): readonly InboundMessage[] {
    if (
      typeof payload !== "object" ||
      payload === null ||
      Array.isArray(payload)
    ) {
      throw validationFailed([{ field: "payload", issue: "objeto esperado" }]);
    }
    const record = payload as Record<string, unknown>;
    const id = record["id"];
    const userId = record["user_id"];
    const text = record["text"];
    const errors = [
      ...(typeof id === "string" && id.length > 0
        ? []
        : [{ field: "id", issue: "obrigatório" }]),
      ...(typeof userId === "string" && userId.length > 0
        ? []
        : [{ field: "user_id", issue: "obrigatório" }]),
      ...(typeof text === "string" && text.trim().length > 0
        ? []
        : [{ field: "text", issue: "obrigatório e não vazio" }]),
    ];
    if (errors.length > 0) throw validationFailed(errors);
    const conversationId =
      typeof record["conversation_id"] === "string" &&
      record["conversation_id"].length > 0
        ? record["conversation_id"]
        : (userId as string);
    const timestamp =
      typeof record["timestamp"] === "string"
        ? record["timestamp"]
        : new Date().toISOString();
    return [
      {
        message_id: id as string,
        conversation_id: conversationId,
        channel_user_id: userId as string,
        received_at: timestamp,
        message: {
          role: "user",
          channel: this.channel,
          channel_user_id: userId as string,
          created_at: timestamp,
          content: [{ type: "text", text: text as string }],
        },
      },
    ];
  }

  toChannel(
    message: CanonicalMessage,
    target: { readonly channel_user_id: string },
  ): readonly unknown[] {
    return splitText(messageText(message), this.limits.max_chars).map(
      (text) => ({
        to: target.channel_user_id,
        text,
      }),
    );
  }
}

/** Transporte HTTP real para o callback do webhook (fetch injetável). */
export function httpTransport(
  callbackUrl: string,
  options: {
    readonly fetch_fn?: typeof fetch;
    readonly headers?: Readonly<Record<string, string>>;
  } = {},
): ChannelTransport {
  const fetchFn = options.fetch_fn ?? fetch;
  return {
    send: async (payload: unknown): Promise<void> => {
      const response = await fetchFn(callbackUrl, {
        method: "POST",
        headers: { "content-type": "application/json", ...options.headers },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(
          `Callback do canal respondeu ${response.status} em ${callbackUrl}`,
        );
      }
    },
  };
}
