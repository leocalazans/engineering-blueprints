/**
 * Cliente HTTP da API.
 *
 * Contrato único: todo erro do backend chega no envelope definido em
 * `@blueprints/kernel/errors` — `{ error: { code, message, request_id, ... }, meta }`.
 * Este arquivo é o **único** lugar que faz `fetch`: componentes não montam URL.
 */

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    request_id: string;
    retryable: boolean;
    details: ReadonlyArray<{ field?: string; issue: string }>;
  };
  meta: { service: string; version: string; at: string };
}

export class ApiError extends Error {
  readonly code: string;
  readonly requestId: string;
  readonly retryable: boolean;
  readonly details: ReadonlyArray<{ field?: string; issue: string }>;

  constructor(envelope: ApiErrorEnvelope) {
    super(envelope.error.message);
    this.name = "ApiError";
    this.code = envelope.error.code;
    this.requestId = envelope.error.request_id;
    this.retryable = envelope.error.retryable;
    this.details = envelope.error.details;
  }
}

const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "/api";

function isEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { error?: { code?: unknown; message?: unknown } };
  return (
    typeof candidate.error?.code === "string" &&
    typeof candidate.error.message === "string"
  );
}

export async function request<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      accept: "application/json",
      ...(init.body === undefined
        ? {}
        : { "content-type": "application/json" }),
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    if (isEnvelope(body)) throw new ApiError(body);
    throw new Error(`Falha ${response.status} em ${path}`);
  }

  return (await response.json()) as T;
}

export interface HealthReport {
  status: "ok" | "degraded" | "down";
  service: string;
  version: string;
  uptime_s: number;
  checks: ReadonlyArray<{ name: string; status: string; duration_ms: number }>;
}

export function fetchHealth(): Promise<HealthReport> {
  return request<HealthReport>("/healthz");
}
