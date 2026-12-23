/**
 * Rate-limit por tenant: janela fixa configurável.
 *
 * O teto de custo (`budget_usd`) não impede rajada — um tenant pode queimar o mês em
 * um minuto ou derrubar o provider gratuito compartilhado. Aqui contamos requisições
 * por janela; estourou, `429 rate_limited` no envelope do kernel, com `retry-after`.
 *
 * Limites honestos: janela fixa permite até 2× o limite na virada da janela, e o
 * contador é em memória **por processo** (réplicas pedem Redis atrás desta interface).
 * Para o gateway de um processo, é o comportamento certo sem dependência nova.
 *
 * @module @blueprints/ai-gateway/rate-limit
 */

export interface RateLimitPolicy {
  /** Requisições por janela e por tenant. `0` desliga o limite. */
  readonly max_requests: number;
  readonly window_ms: number;
}

export const DEFAULT_RATE_LIMIT: RateLimitPolicy = {
  max_requests: 120,
  window_ms: 60_000,
};

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  /** Segundos até a janela virar (só faz sentido quando `allowed` é false). */
  readonly retry_after_s: number;
  /** Epoch ms em que a janela atual termina. */
  readonly reset_at: number;
}

export interface RateLimiter {
  check(tenantId: string, policy?: RateLimitPolicy): RateLimitDecision;
}

interface Window {
  started_at: number;
  count: number;
}

export function createRateLimiter(
  defaultPolicy: RateLimitPolicy = DEFAULT_RATE_LIMIT,
  now: () => number = () => Date.now(),
): RateLimiter {
  const windows = new Map<string, Window>();

  return {
    check(
      tenantId: string,
      policy: RateLimitPolicy = defaultPolicy,
    ): RateLimitDecision {
      const at = now();

      if (policy.max_requests <= 0) {
        return {
          allowed: true,
          limit: 0,
          remaining: Number.POSITIVE_INFINITY,
          retry_after_s: 0,
          reset_at: at,
        };
      }

      // Chave inclui a política: override por chave de app não mistura com o padrão
      // do mesmo tenant nem com outro override.
      const key = `${tenantId}\n${policy.max_requests}/${policy.window_ms}`;
      let window = windows.get(key);
      if (window === undefined || at - window.started_at >= policy.window_ms) {
        window = { started_at: at, count: 0 };
        windows.set(key, window);
        // Limpeza oportunista: sem isto o Map cresce com tenants que nunca voltam.
        if (windows.size > 10_000) {
          for (const [otherKey, other] of windows) {
            if (at - other.started_at >= policy.window_ms)
              windows.delete(otherKey);
          }
        }
      }

      const resetAt = window.started_at + policy.window_ms;
      if (window.count >= policy.max_requests) {
        return {
          allowed: false,
          limit: policy.max_requests,
          remaining: 0,
          retry_after_s: Math.max(1, Math.ceil((resetAt - at) / 1000)),
          reset_at: resetAt,
        };
      }

      window.count += 1;
      return {
        allowed: true,
        limit: policy.max_requests,
        remaining: policy.max_requests - window.count,
        retry_after_s: 0,
        reset_at: resetAt,
      };
    },
  };
}
