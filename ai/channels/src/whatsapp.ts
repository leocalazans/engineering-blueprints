/**
 * Adaptador WhatsApp-like no formato do WhatsApp Cloud API (Meta).
 *
 * Entrada: payload `entry[].changes[].value.messages[]` (texto; outros
 * tipos viram parte de arquivo/áudio com referência de mídia, sem baixar).
 * Eventos de status (`statuses[]`) são ignorados — devolvem lista vazia.
 * Saída: payload `POST /<phone_number_id>/messages` da Graph API.
 *
 * O transporte é injetado: em teste, fake que grava; em produção,
 * `whatsappGraphTransport` com o token do app (BYOK da Meta). Nenhum
 * teste aqui fala com a Meta — o que está provado é tradução, assinatura,
 * dedup e divisão, que é onde adaptador quebra.
 *
 * @module @blueprints/ai-channels/whatsapp
 */

import type { CanonicalMessage, ContentPart } from "@blueprints/ai-sdk/types";
import { messageText } from "@blueprints/ai-sdk/types";
import { splitText } from "./types.ts";
import type {
  ChannelAdapter,
  ChannelLimits,
  ChannelTransport,
  InboundMessage,
} from "./types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function partsOf(message: Record<string, unknown>): readonly ContentPart[] {
  const type = message["type"];
  if (
    type === "text" &&
    isRecord(message["text"]) &&
    typeof message["text"]["body"] === "string"
  ) {
    return [{ type: "text", text: message["text"]["body"] }];
  }
  if (type === "audio" && isRecord(message["audio"])) {
    const audio = message["audio"];
    return [
      {
        type: "audio",
        url:
          typeof audio["id"] === "string"
            ? `whatsapp-media:${audio["id"]}`
            : "",
        ...(typeof audio["mime_type"] === "string"
          ? { mime_type: audio["mime_type"] }
          : {}),
      },
    ];
  }
  if (type === "image" && isRecord(message["image"])) {
    const image = message["image"];
    return [
      {
        type: "image",
        url:
          typeof image["id"] === "string"
            ? `whatsapp-media:${image["id"]}`
            : "",
        ...(typeof image["caption"] === "string"
          ? { alt: image["caption"] }
          : {}),
      },
    ];
  }
  if (type === "document" && isRecord(message["document"])) {
    const doc = message["document"];
    return [
      {
        type: "file",
        url: typeof doc["id"] === "string" ? `whatsapp-media:${doc["id"]}` : "",
        ...(typeof doc["filename"] === "string"
          ? { filename: doc["filename"] }
          : {}),
      },
    ];
  }
  // Tipo não suportado vira texto explícito — nunca some em silêncio.
  return [
    {
      type: "text",
      text: `[mensagem WhatsApp do tipo "${String(type)}" não suportada]`,
    },
  ];
}

export class WhatsAppChannelAdapter implements ChannelAdapter {
  readonly channel = "whatsapp" as const;
  // Limite de texto da Cloud API; template tem limite menor (1024) e é
  // outro fluxo (mensagem iniciada pela empresa fora da janela de 24h).
  readonly limits: ChannelLimits = { max_chars: 4_096, max_attachment_mb: 16 };

  toCanonical(payload: unknown): readonly InboundMessage[] {
    if (!isRecord(payload) || !Array.isArray(payload["entry"])) return [];
    const inbound: InboundMessage[] = [];
    for (const entry of payload["entry"]) {
      if (!isRecord(entry) || !Array.isArray(entry["changes"])) continue;
      for (const change of entry["changes"]) {
        if (!isRecord(change) || !isRecord(change["value"])) continue;
        const value = change["value"];
        const messages = value["messages"];
        if (!Array.isArray(messages)) continue; // statuses etc.: nada a processar
        for (const raw of messages) {
          if (!isRecord(raw)) continue;
          const id = raw["id"];
          const from = raw["from"];
          if (typeof id !== "string" || typeof from !== "string") continue;
          const timestampSeconds =
            typeof raw["timestamp"] === "string"
              ? Number(raw["timestamp"])
              : NaN;
          const receivedAt = Number.isFinite(timestampSeconds)
            ? new Date(timestampSeconds * 1000).toISOString()
            : new Date().toISOString();
          inbound.push({
            message_id: id,
            conversation_id: from,
            channel_user_id: from,
            received_at: receivedAt,
            message: {
              role: "user",
              channel: this.channel,
              channel_user_id: from,
              created_at: receivedAt,
              content: partsOf(raw),
            },
          });
        }
      }
    }
    return inbound;
  }

  toChannel(
    message: CanonicalMessage,
    target: { readonly channel_user_id: string },
  ): readonly unknown[] {
    return splitText(messageText(message), this.limits.max_chars).map(
      (text) => ({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: target.channel_user_id,
        type: "text",
        text: { body: text },
      }),
    );
  }
}

/**
 * Transporte real da Graph API. Token é do seu app Meta (BYOK) e fica no
 * servidor — nunca no cliente. `phone_number_id` vem do painel da Meta.
 */
export function whatsappGraphTransport(options: {
  readonly phone_number_id: string;
  readonly access_token: string;
  readonly graph_version?: string;
  readonly fetch_fn?: typeof fetch;
}): ChannelTransport {
  const fetchFn = options.fetch_fn ?? fetch;
  const url = `https://graph.facebook.com/${options.graph_version ?? "v21.0"}/${options.phone_number_id}/messages`;
  return {
    send: async (payload: unknown): Promise<void> => {
      const response = await fetchFn(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${options.access_token}`,
        },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(
          `WhatsApp Graph respondeu ${response.status}: ${detail.slice(0, 300)}`,
        );
      }
    },
  };
}
