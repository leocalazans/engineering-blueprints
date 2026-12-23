import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import type { Observable } from "rxjs";

import { API_BASE_URL } from "./config";

/**
 * Contrato único: todo erro do backend chega no envelope definido em
 * `@blueprints/kernel/errors` — `{ error: { code, message, request_id, ... }, meta }`.
 * Quem traduz o erro HTTP para `ApiError` é o `errorInterceptor`; componente
 * nenhum injeta `HttpClient` direto — usa este serviço.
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

export function isEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { error?: { code?: unknown; message?: unknown } };
  return (
    typeof candidate.error?.code === "string" &&
    typeof candidate.error.message === "string"
  );
}

export interface HealthReport {
  status: "ok" | "degraded" | "down";
  service: string;
  version: string;
  uptime_s: number;
  checks: ReadonlyArray<{ name: string; status: string; duration_ms: number }>;
}

@Injectable({ providedIn: "root" })
export class ApiService {
  private readonly http = inject(HttpClient);

  fetchHealth(): Observable<HealthReport> {
    return this.http.get<HealthReport>(`${API_BASE_URL}/healthz`);
  }
}
