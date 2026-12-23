/**
 * Health check com um formato único para todo o ecossistema.
 *
 * - `GET /healthz` → liveness: o processo está vivo. Nunca checa dependência.
 * - `GET /readyz`  → readiness: as dependências necessárias estão de pé.
 *
 * @module @blueprints/kernel/health
 */

export const HEALTH_PATHS = {
  liveness: "/healthz",
  readiness: "/readyz",
} as const;

export type CheckStatus = "up" | "down" | "degraded";
export type OverallStatus = "ok" | "degraded" | "down";

export interface CheckResult {
  readonly name: string;
  readonly status: CheckStatus;
  readonly duration_ms: number;
  readonly error?: string;
}

export interface HealthReport {
  readonly status: OverallStatus;
  readonly service: string;
  readonly version: string;
  readonly uptime_s: number;
  readonly at: string;
  readonly checks: readonly CheckResult[];
}

/**
 * Uma dependência verificável.
 * `critical: false` significa: se cair, o serviço continua servindo (status `degraded`).
 */
export interface Check {
  readonly name: string;
  readonly critical?: boolean;
  /**
   * Resolve sem valor (ou `'up'`) quando saudável; resolve `'degraded'` quando
   * responde mas mal (lento, réplica atrasada) — degradar não é cair.
   * Lançar (ou resolver `'down'`) marca a dependência como caída.
   */
  readonly run: (signal: AbortSignal) => Promise<void | CheckStatus>;
}

export interface HealthOptions {
  readonly service: string;
  readonly version: string;
  /** `performance.now()`-compatível; default `Date.now()`. */
  readonly started_at?: number;
  readonly checks?: readonly Check[];
  readonly timeout_ms?: number;
  readonly now?: () => Date;
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.name === "AbortError" ? "timeout" : error.message;
  }
  return typeof error === "string" ? error : "erro desconhecido";
}

async function runOne(check: Check, timeoutMs: number): Promise<CheckResult> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();

  try {
    const outcome = await Promise.race([
      check.run(controller.signal),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener(
          "abort",
          () => reject(new Error(`timeout após ${timeoutMs}ms`)),
          { once: true },
        );
      }),
    ]);
    return {
      name: check.name,
      status: outcome === "degraded" || outcome === "down" ? outcome : "up",
      duration_ms: Math.round(performance.now() - started),
    };
  } catch (error) {
    return {
      name: check.name,
      status: "down",
      duration_ms: Math.round(performance.now() - started),
      error: describeError(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runChecks(
  checks: readonly Check[],
  options: { readonly timeout_ms?: number } = {},
): Promise<readonly CheckResult[]> {
  const timeoutMs = options.timeout_ms ?? 2_000;
  return Promise.all(checks.map((check) => runOne(check, timeoutMs)));
}

/**
 * Monta o relatório. `critical` ausente = `true`.
 *
 * Agregação: qualquer critical `down` → `down`; qualquer `down`/`degraded` não-crítico → `degraded`.
 */
export async function healthReport(
  options: HealthOptions,
): Promise<HealthReport> {
  const checks = options.checks ?? [];
  const results = await runChecks(checks, {
    ...(options.timeout_ms === undefined
      ? {}
      : { timeout_ms: options.timeout_ms }),
  });
  const now = options.now ?? (() => new Date());
  const startedAt = options.started_at ?? performance.now();

  let status: OverallStatus = "ok";
  for (let i = 0; i < results.length; i += 1) {
    const result = results[i];
    const check = checks[i];
    if (result === undefined) continue;
    if (result.status === "up") continue;
    const isCritical = check?.critical ?? true;
    if (isCritical && result.status === "down") {
      status = "down";
      break;
    }
    if (status === "ok") status = "degraded";
  }

  return {
    status,
    service: options.service,
    version: options.version,
    uptime_s: Math.max(0, Math.round((performance.now() - startedAt) / 1000)),
    at: now().toISOString(),
    checks: results,
  };
}

/** Corpo do `/healthz`: barato, sem I/O, nunca falha se o processo respondeu. */
export function liveness(
  service: string,
  version: string,
): { status: "ok"; service: string; version: string } {
  return { status: "ok", service, version };
}

/** Status HTTP recomendado para o relatório. */
export function httpStatusForReport(report: HealthReport): 200 | 503 {
  return report.status === "down" ? 503 : 200;
}
