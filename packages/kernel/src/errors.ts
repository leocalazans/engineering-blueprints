/**
 * Contrato único de erro do ecossistema.
 *
 * Nenhum módulo pode inventar outro formato. Quem consome a API — front, app, agente de IA —
 * precisa saber que todo erro tem a mesma forma, sempre.
 *
 * @module @blueprints/kernel/errors
 */

export const ERROR_CODES = [
  "bad_request",
  "validation_failed",
  "unauthorized",
  "forbidden",
  "not_found",
  "method_not_allowed",
  "conflict",
  "quota_exceeded",
  "rate_limited",
  "upstream_error",
  "internal_error",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Detalhe de validação, associado a um campo quando possível. */
export interface ErrorDetail {
  readonly field?: string;
  readonly issue: string;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface ErrorBody {
  readonly code: ErrorCode;
  readonly message: string;
  readonly request_id: string;
  readonly retryable: boolean;
  readonly details: readonly ErrorDetail[];
}

export interface ErrorMeta {
  readonly service: string;
  readonly version: string;
  /** ISO-8601 UTC. */
  readonly at: string;
}

/** Formato de resposta de erro. Estável. Quebrar isto exige ADR + major. */
export interface ErrorEnvelope {
  readonly error: ErrorBody;
  readonly meta: ErrorMeta;
}

const HTTP_STATUS: Readonly<Record<ErrorCode, number>> = {
  bad_request: 400,
  validation_failed: 422,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  conflict: 409,
  quota_exceeded: 402,
  rate_limited: 429,
  upstream_error: 502,
  internal_error: 500,
};

/** Códigos que o cliente pode tentar de novo com segurança (com backoff). */
const RETRYABLE: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  "rate_limited",
  "upstream_error",
]);

export function httpStatusFor(code: ErrorCode): number {
  return HTTP_STATUS[code];
}

export function isRetryableCode(code: ErrorCode): boolean {
  return RETRYABLE.has(code);
}

export interface AppErrorOptions {
  readonly details?: readonly ErrorDetail[];
  readonly cause?: unknown;
  /** Sobrescreve a mensagem pública devolvida ao cliente. */
  readonly publicMessage?: string;
  /** Headers que o adaptador HTTP deve incluir (ex.: Retry-After). */
  readonly headers?: Readonly<Record<string, string>>;
  /** `request_id` da requisição que originou o erro, quando conhecido (ex.: envelope remoto). */
  readonly request_id?: string;
}

/**
 * Erro de domínio. Sempre carrega um `ErrorCode` canônico.
 *
 * A `message` é para log/observabilidade. O que sai para o cliente é
 * `publicMessage ?? message`, e nunca inclui stack ou texto de erro interno
 * quando `exposeInternal` está desligado (padrão).
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details: readonly ErrorDetail[];
  readonly publicMessage: string | undefined;
  readonly headers: Readonly<Record<string, string>> | undefined;
  readonly request_id: string | undefined;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    if (options.cause === undefined) {
      super(message);
    } else {
      super(message, { cause: options.cause });
    }
    this.name = "AppError";
    this.code = code;
    this.details = options.details ?? [];
    this.publicMessage = options.publicMessage;
    this.headers = options.headers;
    this.request_id = options.request_id;
  }

  get status(): number {
    return httpStatusFor(this.code);
  }

  get retryable(): boolean {
    return isRetryableCode(this.code);
  }
}

// ── Atalhos de construção ────────────────────────────────────────────────────

export function badRequest(
  message: string,
  details?: readonly ErrorDetail[],
): AppError {
  return new AppError(
    "bad_request",
    message,
    details === undefined ? {} : { details },
  );
}

export function validationFailed(
  details: readonly ErrorDetail[],
  message = "Dados inválidos.",
): AppError {
  return new AppError("validation_failed", message, { details });
}

export function unauthorized(
  message = "Credenciais inválidas.",
  options: AppErrorOptions = {},
): AppError {
  return new AppError("unauthorized", message, options);
}

export function forbidden(
  message = "Acesso negado.",
  options: AppErrorOptions = {},
): AppError {
  return new AppError("forbidden", message, options);
}

export function notFound(what = "Recurso"): AppError {
  return new AppError("not_found", `${what} não encontrado.`);
}

export function methodNotAllowed(
  message = "Método não permitido.",
  allow?: string,
): AppError {
  return new AppError("method_not_allowed", message, {
    publicMessage: "Método não permitido.",
    ...(allow === undefined ? {} : { headers: { allow } }),
  });
}

export function conflict(message: string): AppError {
  return new AppError("conflict", message);
}

/**
 * Orçamento do tenant/app esgotado. 402 — não é erro do cliente nem do provider,
 * e **não** é retryable: tentar de novo só gasta processamento.
 */
export function quotaExceeded(
  message: string,
  options: AppErrorOptions = {},
): AppError {
  return new AppError("quota_exceeded", message, {
    publicMessage: "Limite de uso de IA atingido para este período.",
    ...options,
  });
}

export function rateLimited(retryAfterSeconds?: number): AppError {
  const valid =
    retryAfterSeconds !== undefined &&
    Number.isFinite(retryAfterSeconds) &&
    retryAfterSeconds >= 0;
  const headers = valid
    ? { "retry-after": String(Math.ceil(retryAfterSeconds)) }
    : undefined;
  return new AppError("rate_limited", "Limite de requisições excedido.", {
    publicMessage: "Muitas requisições. Tente novamente em instantes.",
    ...(headers === undefined ? {} : { headers }),
  });
}

export function upstreamError(
  message: string,
  options: AppErrorOptions = {},
): AppError {
  return new AppError("upstream_error", message, options);
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

/** Normaliza qualquer coisa lançada em um `AppError`. */
export function asAppError(value: unknown): AppError {
  if (isAppError(value)) return value;
  if (value instanceof Error) {
    return new AppError("internal_error", value.message, { cause: value });
  }
  return new AppError("internal_error", "Erro interno.", { cause: value });
}

export interface EnvelopeContext {
  readonly service: string;
  readonly version: string;
  readonly request_id: string;
  /** ISO-8601. Injetável para testes determinísticos. */
  readonly at?: string;
  /** Em produção mantenha `false`: não vaze mensagem/stack de erro interno. */
  readonly expose_internal?: boolean;
}

/**
 * Converte qualquer erro no envelope público.
 *
 * Erros não-`AppError` viram `internal_error` com mensagem genérica — a mensagem real
 * vai para o log, não para o cliente.
 */
export function toEnvelope(
  error: unknown,
  ctx: EnvelopeContext,
): ErrorEnvelope {
  const appError = asAppError(error);
  const at = ctx.at ?? new Date().toISOString();
  const expose = ctx.expose_internal === true;

  const isInternal = appError.code === "internal_error";
  const message =
    appError.publicMessage ??
    (isInternal && !expose
      ? "Erro interno. Tente novamente mais tarde."
      : appError.message);

  return {
    error: {
      code: appError.code,
      message,
      request_id: ctx.request_id,
      retryable: appError.retryable,
      // Details de erro interno podem carregar SQL/stack: só saem com expose_internal.
      details: isInternal && !expose ? [] : appError.details,
    },
    meta: {
      service: ctx.service,
      version: ctx.version,
      at,
    },
  };
}
