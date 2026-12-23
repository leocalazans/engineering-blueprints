/**
 * Helpers HTTP: corpo, envelope, SSE, autenticação por chave de aplicação.
 *
 * @module @blueprints/ai-gateway/http
 */

import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import {
  badRequest,
  isAppError,
  toEnvelope,
  unauthorized,
} from "@blueprints/kernel/errors";
import type { AppError, ErrorEnvelope } from "@blueprints/kernel/errors";
import type { AppKeyRecord } from "./config.ts";

export const MAX_BODY_BYTES = 1_048_576;

export function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

const SAFE_REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** `x-request-id` do cliente, se presente e seguro para ecoar em header/log. */
export function explicitRequestIdOf(req: IncomingMessage): string | undefined {
  const header = req.headers["x-request-id"];
  const candidate = Array.isArray(header) ? header[0] : header;
  return typeof candidate === "string" && SAFE_REQUEST_ID.test(candidate)
    ? candidate
    : undefined;
}

export function requestIdOf(req: IncomingMessage): string {
  return explicitRequestIdOf(req) ?? `req_${randomUUID()}`;
}

/** Lê e faz parse do corpo JSON. Limite de 1 MB para não aceitar payload absurdo. */
export async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk as Uint8Array);
    size += buffer.byteLength;
    if (size > MAX_BODY_BYTES) {
      throw badRequest(`Corpo excede ${MAX_BODY_BYTES} bytes.`);
    }
    chunks.push(buffer);
  }

  if (size === 0) throw badRequest("Corpo vazio: esperado JSON.");

  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    return JSON.parse(raw);
  } catch {
    throw badRequest("JSON inválido no corpo da requisição.");
  }
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(Buffer.byteLength(payload)),
    "cache-control": "no-store",
    ...headers,
  });
  res.end(payload);
}

export function sendEnvelope(
  res: ServerResponse,
  status: number,
  envelope: ErrorEnvelope,
  headers: Readonly<Record<string, string>> = {},
): void {
  sendJson(res, status, envelope, headers);
}

export function envelopeFor(
  error: unknown,
  ctx: { request_id: string; service: string; version: string },
): ErrorEnvelope {
  return toEnvelope(error, { ...ctx, expose_internal: false });
}

export function statusFor(error: unknown): number {
  if (isAppError(error)) return error.status;
  return 500;
}

export function headerFor(error: unknown): Readonly<Record<string, string>> {
  if (isAppError(error) && error.headers !== undefined) return error.headers;
  return {};
}

/**
 * Autentica pelo header `Authorization: Bearer <chave da aplicação>`.
 * Comparação é por digest SHA-256 com `timingSafeEqual` — o comprimento é constante,
 * então o tempo de comparação não revela prefixo da chave.
 */
export function authenticate(
  req: IncomingMessage,
  keys: readonly AppKeyRecord[],
): AppKeyRecord {
  const header = req.headers["authorization"];
  const raw = Array.isArray(header) ? header[0] : header;
  // Scheme é case-insensitive (RFC 9110): `bearer` minúsculo também autentica.
  if (typeof raw !== "string" || !/^bearer\s+/i.test(raw)) {
    throw unauthorized("Header Authorization ausente.", {
      publicMessage: "Informe a chave da aplicação no header Authorization.",
    });
  }

  const presented = digest(raw.replace(/^bearer\s+/i, "").trim());
  let match: AppKeyRecord | undefined;
  for (const key of keys) {
    const expected = digest(key.key);
    if (
      expected.length === presented.length &&
      timingSafeEqual(expected, presented)
    ) {
      match = key;
    }
  }

  if (match === undefined) {
    throw unauthorized("Chave de aplicação inválida.", {
      publicMessage: "Chave de aplicação inválida.",
    });
  }
  return match;
}

export interface WriteErrorOptions {
  readonly request_id: string;
  readonly service: string;
  readonly version: string;
}

export function writeError(
  res: ServerResponse,
  error: unknown,
  options: WriteErrorOptions,
): void {
  const envelope = envelopeFor(error, options);
  sendEnvelope(res, statusFor(error), envelope, headerFor(error));
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.name === "TimeoutError")
  );
}

export type KnownAppError = AppError;
