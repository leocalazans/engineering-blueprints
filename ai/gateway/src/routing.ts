/**
 * Resolução de rota e política de fallback.
 *
 * @module @blueprints/ai-gateway/routing
 */

import { isAppError, validationFailed } from "@blueprints/kernel/errors";

import type { ModelRoute, RouteTable } from "./config.ts";

/**
 * `model: "auto"` escolhe a fila da tarefa (`task`, padrão `chat`).
 *
 * Modelo explícito usa `provider:model` (dois-pontos), porque ids de modelo já contêm
 * barra (`anthropic/claude-3.5-sonnet`) — usar `/` como separador seria ambíguo.
 */
export function resolveCandidates(
  routes: RouteTable,
  requestedModel: string,
  task?: string,
): readonly ModelRoute[] {
  if (requestedModel === "auto") {
    const taskName = task ?? "chat";
    const chain =
      routes[taskName] ?? (taskName === "chat" ? undefined : routes["chat"]);

    if (chain === undefined || chain.length === 0) {
      throw validationFailed([
        { field: "task", issue: `sem rota configurada para "${taskName}"` },
      ]);
    }
    return chain;
  }

  const separator = requestedModel.indexOf(":");
  if (separator > 0 && separator < requestedModel.length - 1) {
    return [
      {
        provider: requestedModel.slice(0, separator),
        model: requestedModel.slice(separator + 1),
      },
    ];
  }

  throw validationFailed([
    {
      field: "model",
      issue:
        'use "auto" ou "provider:model" (ex.: openrouter:deepseek/deepseek-chat-v3)',
    },
  ]);
}

/**
 * Só faz sentido tentar o próximo provider quando o erro é do **outro lado**:
 * limite de taxa ou falha do upstream. `bad_request`/`validation_failed` são nossos e
 * vão falhar igual em todos.
 */
export function isFallbackEligible(error: unknown): boolean {
  return (
    isAppError(error) &&
    (error.code === "rate_limited" || error.code === "upstream_error")
  );
}

/** Providers configurados que atendem a rota, na ordem da política. */
export function usableCandidates(
  candidates: readonly ModelRoute[],
  isConfigured: (providerId: string) => boolean,
): readonly ModelRoute[] {
  return candidates.filter((candidate) => isConfigured(candidate.provider));
}
