/**
 * Assinatura HMAC-SHA256 de webhook (formato `sha256=<hex>`, o mesmo do
 * WhatsApp Cloud/Meta e do GitHub). Comparação em tempo constante.
 *
 * @module @blueprints/ai-channels/signature
 */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export function signPayload(secret: string, rawBody: string | Buffer): string {
  const hex = createHmac("sha256", secret).update(rawBody).digest("hex");
  return `sha256=${hex}`;
}

export function verifySignature(
  secret: string,
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
): boolean {
  if (signatureHeader === undefined || secret.length === 0) return false;
  const expected = Buffer.from(signPayload(secret, rawBody));
  const received = Buffer.from(signatureHeader.trim());
  if (expected.length !== received.length) return false;
  return timingSafeEqual(expected, received);
}

/** Hash curto para log de PII (channel_user_id nunca vai cru para log). */
export function hashForLog(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}
