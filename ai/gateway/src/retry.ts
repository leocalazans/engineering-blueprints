/**
 * Retry com backoff exponencial + jitter, no mesmo provider, antes do fallback.
 *
 * Só falha transitória repete (`rate_limited`/`upstream_error` — a mesma elegibilidade
 * do fallback): `bad_request` repetido falha igual e só gasta cota do provider.
 * `retry-after` do provider, quando presente, manda no atraso (com teto).
 *
 * Usage não duplica por construção: quem chama só contabiliza o resultado que
 * **retornou** — tentativa que lançou não produziu usage para cobrar.
 *
 * @module @blueprints/ai-gateway/retry
 */

import { isAppError } from "@blueprints/kernel/errors";

import { isFallbackEligible } from "./routing.ts";

export interface RetryPolicy {
  /** Tentativas no total por candidato (1 = sem retry). */
  readonly max_attempts: number;
  readonly base_delay_ms: number;
  readonly max_delay_ms: number;
}

export const DEFAULT_RETRY: RetryPolicy = {
  max_attempts: 3,
  base_delay_ms: 200,
  max_delay_ms: 5_000,
};

export interface RetryHooks {
  /** Injetável para teste não dormir de verdade. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Injetável para teste determinístico. Padrão `Math.random`. */
  readonly random?: () => number;
  readonly signal?: AbortSignal;
  readonly on_retry?: (info: {
    attempt: number;
    delay_ms: number;
    code: string;
  }) => void;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(
        signal.reason instanceof Error ? signal.reason : new Error("aborted"),
      );
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(
        signal?.reason instanceof Error ? signal.reason : new Error("aborted"),
      );
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Atraso antes da tentativa `attempt + 1`: `base × 2^(attempt-1)`, teto em
 * `max_delay_ms`, equal jitter (metade fixa, metade aleatória) para tenants que
 * falharam juntos não voltarem juntos. `retry-after` válido substitui a conta.
 */
export function backoffDelayMs(
  policy: RetryPolicy,
  attempt: number,
  error: unknown,
  random: () => number = Math.random,
): number {
  if (isAppError(error)) {
    const retryAfter = error.headers?.["retry-after"];
    const seconds = retryAfter === undefined ? Number.NaN : Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(policy.max_delay_ms, Math.ceil(seconds * 1000));
    }
  }
  const exponential = Math.min(
    policy.max_delay_ms,
    policy.base_delay_ms * 2 ** (attempt - 1),
  );
  return Math.round(exponential / 2 + (random() * exponential) / 2);
}

export async function withRetry<T>(
  operation: (attempt: number) => Promise<T>,
  policy: RetryPolicy,
  hooks: RetryHooks = {},
): Promise<T> {
  const sleep = hooks.sleep ?? defaultSleep;
  const random = hooks.random ?? Math.random;
  const maxAttempts = Math.max(1, Math.trunc(policy.max_attempts));

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      const aborted = hooks.signal?.aborted === true;
      if (aborted || attempt === maxAttempts || !isFallbackEligible(error))
        throw error;

      const delay = backoffDelayMs(policy, attempt, error, random);
      hooks.on_retry?.({
        attempt,
        delay_ms: delay,
        code: isAppError(error) ? error.code : "internal_error",
      });
      await sleep(delay, hooks.signal);
    }
  }
  // Inalcançável (o loop ou retorna ou lança), mas o tipo exige.
  throw lastError;
}
