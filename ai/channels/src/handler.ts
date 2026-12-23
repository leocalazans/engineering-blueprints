/**
 * Handler HTTP de webhook: assinatura → tradução → dedup → identidade →
 * motor → resposta pelo transporte. É a fiação provada de ponta a ponta
 * (servidor real em teste, transporte fake).
 *
 * Respostas: 200 sempre que o payload é autêntico (mesmo duplicado ou sem
 * identidade — plataforma que recebe erro reentrega para sempre); 401 para
 * assinatura inválida; 422 para payload malformado. Erro no envelope do
 * kernel, como todo o ecossistema.
 *
 * @module @blueprints/ai-channels/handler
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { CanonicalMessage } from "@blueprints/ai-sdk/types";
import {
  toEnvelope,
  unauthorized,
  validationFailed,
} from "@blueprints/kernel/errors";
import { verifySignature } from "./signature.ts";
import { MessageDedup } from "./types.ts";
import type {
  ChannelAdapter,
  ChannelTransport,
  Identity,
  IdentityResolver,
  InboundMessage,
} from "./types.ts";

export interface EngineInput {
  readonly inbound: InboundMessage;
  readonly identity: Identity;
}

/** O motor (harness/RAG) recebe mensagem + identidade e devolve a resposta. */
export type ChannelEngine = (
  input: EngineInput,
) => Promise<CanonicalMessage | undefined>;

export interface WebhookHandlerOptions {
  readonly adapter: ChannelAdapter;
  readonly transport: ChannelTransport;
  readonly engine: ChannelEngine;
  readonly identity_resolver: IdentityResolver;
  /** Segredo HMAC do webhook. Sem segredo, assinatura não é exigida (dev). */
  readonly secret?: string;
  readonly signature_header?: string;
  readonly dedup?: MessageDedup;
  readonly service?: string;
  readonly max_body_bytes?: number;
}

export interface WebhookOutcome {
  readonly received: number;
  readonly processed: number;
  readonly duplicates: number;
  readonly unknown_identity: number;
  readonly replied: number;
}

async function readBody(
  request: IncomingMessage,
  maxBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    total += buffer.length;
    if (total > maxBytes) {
      throw validationFailed([
        { field: "body", issue: `acima de ${maxBytes} bytes` },
      ]);
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

export function createWebhookHandler(
  options: WebhookHandlerOptions,
): (
  request: IncomingMessage,
  response: ServerResponse,
) => Promise<WebhookOutcome> {
  const dedup = options.dedup ?? new MessageDedup();
  const signatureHeader = (
    options.signature_header ?? "x-signature"
  ).toLowerCase();
  const service = options.service ?? "ai-channels";

  return async (request, response) => {
    const requestId = `req_${Math.random().toString(36).slice(2, 10)}`;
    const outcome: {
      -readonly [K in keyof WebhookOutcome]: WebhookOutcome[K];
    } = {
      received: 0,
      processed: 0,
      duplicates: 0,
      unknown_identity: 0,
      replied: 0,
    };
    try {
      const rawBody = await readBody(
        request,
        options.max_body_bytes ?? 1_000_000,
      );
      if (options.secret !== undefined && options.secret.length > 0) {
        const header = request.headers[signatureHeader];
        const signature = Array.isArray(header) ? header[0] : header;
        if (!verifySignature(options.secret, rawBody, signature)) {
          throw unauthorized("Assinatura do webhook inválida.");
        }
      }
      let payload: unknown;
      try {
        payload = JSON.parse(rawBody.toString("utf8"));
      } catch {
        throw validationFailed([{ field: "body", issue: "JSON inválido" }]);
      }
      const inbound = options.adapter.toCanonical(payload);
      outcome.received = inbound.length;
      for (const message of inbound) {
        if (!dedup.firstSeen(message.message_id)) {
          outcome.duplicates += 1;
          continue;
        }
        const identity = await options.identity_resolver.resolve(
          options.adapter.channel,
          message.channel_user_id,
        );
        if (identity === undefined) {
          outcome.unknown_identity += 1;
          continue;
        }
        outcome.processed += 1;
        const reply = await options.engine({ inbound: message, identity });
        if (reply !== undefined) {
          for (const payloadOut of options.adapter.toChannel(reply, {
            channel_user_id: message.channel_user_id,
          })) {
            await options.transport.send(payloadOut);
            outcome.replied += 1;
          }
        }
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true, ...outcome }));
    } catch (error) {
      const envelope = toEnvelope(error, {
        service,
        version: "0.1.0",
        request_id: requestId,
      });
      const status =
        envelope.error.code === "unauthorized"
          ? 401
          : envelope.error.code === "validation_failed"
            ? 422
            : 500;
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(envelope));
    }
    return outcome;
  };
}
