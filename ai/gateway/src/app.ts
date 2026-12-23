/**
 * Composition root do gateway: rotas HTTP, fallback, orçamento, streaming.
 *
 * Sem framework. `node:http` + kernel + ai-sdk. O que importa não é a lib, é o contrato:
 * `/v1/chat` com o mesmo envelope de erro do resto do ecossistema.
 *
 * @module @blueprints/ai-gateway/app
 */

import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import type {
  ChatRequest,
  ChatResponse,
  EmbeddingResponse,
  StreamEvent,
  Usage,
} from "@blueprints/ai-sdk/types";
import { assertScope } from "@blueprints/kernel/auth";
import type { Claims } from "@blueprints/kernel/auth";
import {
  AppError,
  ERROR_CODES,
  isAppError,
  methodNotAllowed,
  notFound,
  quotaExceeded,
  upstreamError,
} from "@blueprints/kernel/errors";
import type { ErrorCode } from "@blueprints/kernel/errors";
import {
  healthReport,
  httpStatusForReport,
  liveness,
} from "@blueprints/kernel/health";
import type { Logger } from "@blueprints/kernel/logger";

import { DEFAULT_EMBEDDING_ROUTES } from "./config.ts";
import type { AppKeyRecord, GatewayConfig, ModelRoute } from "./config.ts";
import {
  authenticate,
  envelopeFor,
  explicitRequestIdOf,
  readJsonBody,
  requestIdOf,
  sendEnvelope,
  sendJson,
  writeError,
} from "./http.ts";
import type {
  ProviderAdapter,
  ProviderEmbeddingRequest,
  ProviderRequest,
} from "./providers/types.ts";
import { createRateLimiter, DEFAULT_RATE_LIMIT } from "./rate-limit.ts";
import type { RateLimiter } from "./rate-limit.ts";
import { DEFAULT_RETRY, withRetry } from "./retry.ts";
import { isFallbackEligible, resolveCandidates } from "./routing.ts";
import type { UsageLedger } from "./usage.ts";
import { parseChatRequest, parseEmbeddingRequest } from "./validate.ts";
import type { ParsedChatRequest, ParsedEmbeddingRequest } from "./validate.ts";

const SERVICE = "ai-gateway";

export interface GatewayDeps {
  readonly config: GatewayConfig;
  readonly providers: ReadonlyMap<string, ProviderAdapter>;
  readonly ledger: UsageLedger;
  readonly logger: Logger;
  readonly now?: () => Date;
  /** Injetável para teste de retry não dormir de verdade. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Injetável para backoff determinístico em teste. */
  readonly random?: () => number;
  /** Injetável para teste de rate-limit com relógio falso. */
  readonly rate_limiter?: RateLimiter;
}

export type GatewayHandler = (
  req: IncomingMessage,
  res: ServerResponse,
) => Promise<void>;

function claimsFromKey(key: AppKeyRecord): Claims {
  // Claims internas: já autenticadas pelo digest da chave; `exp` não se aplica.
  return {
    sub: key.app_id,
    tenant_id: key.tenant_id,
    scopes: key.scopes,
    exp: Number.MAX_SAFE_INTEGER,
    iss: SERVICE,
  };
}

interface OpenedStream {
  readonly first: StreamEvent;
  readonly iterator: AsyncIterator<StreamEvent>;
  readonly provider: string;
  readonly model: string;
}

function providerRequestOf(
  request: ParsedChatRequest,
  route: ModelRoute,
  signal: AbortSignal,
  key: AppKeyRecord,
): ProviderRequest {
  const byok = key.provider_keys?.[route.provider];
  return {
    model: route.model,
    messages: request.messages,
    signal,
    ...(byok === undefined ? {} : { api_key: byok }),
    ...(request.temperature === undefined
      ? {}
      : { temperature: request.temperature }),
    ...(request.max_tokens === undefined
      ? {}
      : { max_tokens: request.max_tokens }),
    ...(request.tools === undefined ? {} : { tools: request.tools }),
    ...(request.response_format === undefined
      ? {}
      : { response_format: request.response_format }),
  };
}

export function createGateway(deps: GatewayDeps): GatewayHandler {
  const { config, providers, ledger, logger } = deps;
  const now = deps.now ?? (() => new Date());
  const retryPolicy = config.retry ?? DEFAULT_RETRY;
  const rateLimiter =
    deps.rate_limiter ??
    createRateLimiter(config.rate_limit ?? DEFAULT_RATE_LIMIT, () =>
      now().getTime(),
    );
  const version = config.service_version;
  const startedAt = performance.now();

  function assertBudget(
    key: AppKeyRecord,
    maxCostUsd: number | undefined,
  ): void {
    if (key.budget_usd <= 0) return;

    const spent = ledger.spent(key.tenant_id, now());
    const requested = maxCostUsd ?? 0;
    if (spent + requested > key.budget_usd) {
      throw quotaExceeded(
        `tenant ${key.tenant_id}: gasto ${spent.toFixed(4)} USD + reserva ${requested.toFixed(4)} > teto ${key.budget_usd} USD`,
      );
    }
  }

  /** 429 no envelope do kernel, com retry-after e cabeçalhos de limite. */
  function assertRateLimit(
    key: AppKeyRecord,
  ): Readonly<Record<string, string>> {
    const decision = rateLimiter.check(
      key.tenant_id,
      key.rate_limit ?? config.rate_limit ?? DEFAULT_RATE_LIMIT,
    );
    const headers = {
      "x-ratelimit-limit": String(decision.limit),
      "x-ratelimit-remaining": String(Math.max(0, decision.remaining)),
      "x-ratelimit-reset": String(Math.ceil(decision.reset_at / 1000)),
    };
    if (!decision.allowed) {
      throw new AppError(
        "rate_limited",
        `tenant ${key.tenant_id}: rate-limit excedido`,
        {
          publicMessage: "Muitas requisições. Tente novamente em instantes.",
          headers: {
            ...headers,
            "retry-after": String(decision.retry_after_s),
          },
        },
      );
    }
    return headers;
  }

  function retryHooks(signal: AbortSignal, log: Logger, provider: string) {
    return {
      signal,
      ...(deps.sleep === undefined ? {} : { sleep: deps.sleep }),
      ...(deps.random === undefined ? {} : { random: deps.random }),
      on_retry: ({
        attempt,
        delay_ms,
        code,
      }: {
        attempt: number;
        delay_ms: number;
        code: string;
      }) => {
        log.warn("provider falhou, retry com backoff", {
          provider,
          attempt,
          delay_ms,
          code,
        });
      },
    };
  }

  function recordUsage(
    key: AppKeyRecord,
    task: string | null,
    route: { provider: string; model: string },
    usage: Usage,
  ): void {
    ledger.record({
      at: now().toISOString(),
      tenant_id: key.tenant_id,
      app_id: key.app_id,
      task,
      provider: route.provider,
      model: route.model,
      input_tokens: usage.input_tokens,
      output_tokens: usage.output_tokens,
      cost_usd: usage.cost_usd,
    });
  }

  async function handleJson(
    res: ServerResponse,
    request: ParsedChatRequest,
    candidates: readonly ModelRoute[],
    key: AppKeyRecord,
    requestId: string,
    signal: AbortSignal,
    log: Logger,
    rateHeaders: Readonly<Record<string, string>>,
  ): Promise<void> {
    let lastError: unknown;
    let attempts = 0;

    for (const candidate of candidates) {
      const provider = providers.get(candidate.provider);
      if (provider === undefined) continue;

      const started = performance.now();

      try {
        // Retry no mesmo provider antes do fallback; usage só é gravado do
        // resultado que retornou, então tentativa falha nunca cobra o tenant.
        const result = await withRetry(
          () => {
            attempts += 1;
            return provider.chat(
              providerRequestOf(request, candidate, signal, key),
            );
          },
          retryPolicy,
          retryHooks(signal, log, candidate.provider),
        );
        const response: ChatResponse = {
          id: `chatcmpl_${randomUUID()}`,
          model: result.model,
          provider: candidate.provider,
          message: result.message,
          finish_reason: result.finish_reason,
          usage: result.usage,
          latency_ms: result.latency_ms,
          request_id: requestId,
        };

        recordUsage(key, request.task ?? null, candidate, result.usage);
        log.info("chat.ok", {
          provider: candidate.provider,
          model: result.model,
          attempts,
          cost_usd: result.usage.cost_usd,
          latency_ms: Math.round(performance.now() - started),
        });

        sendJson(res, 200, response, {
          "x-request-id": requestId,
          "x-provider": candidate.provider,
          ...rateHeaders,
        });
        return;
      } catch (error) {
        lastError = error;
        log.warn("chat.tentativa falhou", {
          provider: candidate.provider,
          model: candidate.model,
          code: isAppError(error) ? error.code : "internal_error",
        });
        if (signal.aborted || !isFallbackEligible(error)) break;
      }
    }

    throw (
      lastError ?? upstreamError("Nenhum provider configurado para esta rota.")
    );
  }

  async function openStream(
    request: ParsedChatRequest,
    candidates: readonly ModelRoute[],
    key: AppKeyRecord,
    signal: AbortSignal,
    log: Logger,
  ): Promise<OpenedStream> {
    let lastError: unknown;

    for (const candidate of candidates) {
      const provider = providers.get(candidate.provider);
      if (provider === undefined) continue;

      // Retry só até o primeiro evento: depois do primeiro delta a resposta já
      // foi comprometida e repetir duplicaria texto (e usage) para o cliente.
      const attemptOpen = async (): Promise<OpenedStream> => {
        const iterator = provider
          .stream(providerRequestOf(request, candidate, signal, key))
          [Symbol.asyncIterator]();
        try {
          const first = await iterator.next();
          if (first.done === true) {
            throw upstreamError(
              `provider ${candidate.provider} encerrou o stream sem conteúdo.`,
            );
          }
          const event = first.value;
          if (event.type === "error") {
            // Preserva o code do provider (rate_limited continua retryable/429);
            // code fora do vocabulário do kernel vira upstream_error.
            const code: ErrorCode = (ERROR_CODES as readonly string[]).includes(
              event.code,
            )
              ? (event.code as ErrorCode)
              : "upstream_error";
            const error = new AppError(
              code,
              `provider ${candidate.provider}: ${event.message}`,
              {
                publicMessage: event.message,
              },
            );
            // Erro-evento sempre podia cair para o próximo candidato (semântica
            // anterior ao retry); marca para o loop externo não confundir com
            // erro de validação nosso, que não faz fallback.
            Object.assign(error, { from_error_event: true });
            throw error;
          }
          return {
            first: event,
            iterator,
            provider: candidate.provider,
            model: event.type === "done" ? event.model : candidate.model,
          };
        } catch (error) {
          await iterator.return?.().catch(() => {});
          throw error;
        }
      };

      try {
        return await withRetry(
          attemptOpen,
          retryPolicy,
          retryHooks(signal, log, candidate.provider),
        );
      } catch (error) {
        lastError = error;
        log.warn("stream: provider falhou antes do primeiro delta", {
          provider: candidate.provider,
          code: isAppError(error) ? error.code : "internal_error",
        });
        const fromErrorEvent =
          typeof error === "object" &&
          error !== null &&
          "from_error_event" in error;
        if (signal.aborted) throw error;
        if (!isFallbackEligible(error) && !fromErrorEvent) throw error;
      }
    }

    throw (
      lastError ?? upstreamError("Nenhum provider disponível para streaming.")
    );
  }

  async function handleStream(
    res: ServerResponse,
    request: ParsedChatRequest,
    candidates: readonly ModelRoute[],
    key: AppKeyRecord,
    requestId: string,
    signal: AbortSignal,
    log: Logger,
    rateHeaders: Readonly<Record<string, string>>,
  ): Promise<void> {
    // Abre o stream ANTES de escrever headers: assim o fallback ainda é possível.
    const opened = await openStream(request, candidates, key, signal, log);

    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-request-id": requestId,
      "x-provider": opened.provider,
      ...rateHeaders,
    });

    let recorded = false;
    const write = (event: StreamEvent): void => {
      if (res.writableEnded || res.destroyed) return;
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    const recordOnce = (usage: Usage): void => {
      // Usage repetido no stream não pode cobrar duas vezes do tenant.
      if (recorded) return;
      recordUsage(key, request.task ?? null, opened, usage);
      recorded = true;
    };

    try {
      write(opened.first);
      if (opened.first.type === "usage") recordOnce(opened.first.usage);

      for (;;) {
        const next = await opened.iterator.next();
        if (next.done === true) break;

        const event = next.value;
        if (event.type === "usage") recordOnce(event.usage);
        write(event);
        if (event.type === "done" || event.type === "error") break;
      }
    } catch (error) {
      log.error("stream interrompido no meio", {
        provider: opened.provider,
        code: isAppError(error) ? error.code : "internal_error",
      });
      write({
        type: "error",
        code: "upstream_error",
        message: "Stream interrompido.",
        request_id: requestId,
      });
    } finally {
      await opened.iterator.return?.().catch(() => {});
      if (!recorded) {
        log.warn(
          "stream terminou sem evento de usage: custo não contabilizado",
          {
            provider: opened.provider,
            model: opened.model,
          },
        );
      }
      if (!res.writableEnded) {
        res.write("data: [DONE]\n\n");
        res.end();
      }
    }
  }

  async function handleChat(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: { request_id: string; from_header: boolean },
    key: AppKeyRecord,
    log: Logger,
  ): Promise<void> {
    assertScope(claimsFromKey(key), "chat");
    // Rate-limit antes de ler o corpo: rajada não deve custar parse nem provider.
    const rateHeaders = assertRateLimit(key);

    const body = await readJsonBody(req);
    const request = parseChatRequest(body);

    // Header manda; sem header, o request_id do corpo é o rastreio (contrato do ai-sdk).
    if (!ctx.from_header && request.request_id !== undefined) {
      ctx.request_id = request.request_id;
      log = logger.child({ request_id: ctx.request_id });
    }
    const requestId = ctx.request_id;

    const allowlist = key.providers;
    const candidates = resolveCandidates(
      config.routes,
      request.model,
      request.task,
    ).filter(
      (route) => allowlist === undefined || allowlist.includes(route.provider),
    );

    if (candidates.length === 0) {
      throw new AppError(
        "forbidden",
        "nenhum provider da rota é permitido para esta chave",
        {
          publicMessage: "Nenhum modelo disponível para esta aplicação.",
        },
      );
    }

    assertBudget(key, request.budget?.max_cost_usd);

    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) controller.abort();
    });

    const timeoutMs = request.budget?.timeout_ms ?? config.request_timeout_ms;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(timeoutMs),
    ]);

    if (request.stream) {
      await handleStream(
        res,
        request,
        candidates,
        key,
        requestId,
        signal,
        log,
        rateHeaders,
      );
      return;
    }

    await handleJson(
      res,
      request,
      candidates,
      key,
      requestId,
      signal,
      log,
      rateHeaders,
    );
  }

  async function handleEmbeddings(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: { request_id: string; from_header: boolean },
    key: AppKeyRecord,
    log: Logger,
  ): Promise<void> {
    // Scope dedicado `embeddings`, mas quem já tem `chat` não precisa de chave nova.
    if (!key.scopes.includes("embeddings") && !key.scopes.includes("chat")) {
      assertScope(claimsFromKey(key), "embeddings");
    }
    const rateHeaders = assertRateLimit(key);

    const body = await readJsonBody(req);
    const request: ParsedEmbeddingRequest = parseEmbeddingRequest(body);

    if (!ctx.from_header && request.request_id !== undefined) {
      ctx.request_id = request.request_id;
      log = logger.child({ request_id: ctx.request_id });
    }
    const requestId = ctx.request_id;

    const embeddingRoutes = config.embedding_routes ?? DEFAULT_EMBEDDING_ROUTES;
    let candidates: readonly ModelRoute[];
    if (request.model === "auto") {
      if (embeddingRoutes.length === 0) {
        throw upstreamError("nenhum provider de embeddings configurado", {
          publicMessage: "Serviço de embeddings indisponível no momento.",
        });
      }
      candidates = embeddingRoutes;
    } else {
      candidates = resolveCandidates(
        { embed: embeddingRoutes },
        request.model,
        "embed",
      );
    }
    const allowlist = key.providers;
    candidates = candidates.filter(
      (route) => allowlist === undefined || allowlist.includes(route.provider),
    );
    if (candidates.length === 0) {
      throw new AppError(
        "forbidden",
        "nenhum provider de embeddings é permitido para esta chave",
        {
          publicMessage:
            "Nenhum modelo de embeddings disponível para esta aplicação.",
        },
      );
    }

    assertBudget(key, request.budget?.max_cost_usd);

    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) controller.abort();
    });
    const timeoutMs = request.budget?.timeout_ms ?? config.request_timeout_ms;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(timeoutMs),
    ]);

    let lastError: unknown;
    let attempts = 0;
    for (const candidate of candidates) {
      const provider = providers.get(candidate.provider);
      if (provider === undefined || provider.embed === undefined) continue;
      const embed = provider.embed.bind(provider);
      const byok = key.provider_keys?.[candidate.provider];
      const providerRequest: ProviderEmbeddingRequest = {
        model: candidate.model,
        input: request.input,
        signal,
        ...(request.dimensions === undefined
          ? {}
          : { dimensions: request.dimensions }),
        ...(byok === undefined ? {} : { api_key: byok }),
      };

      try {
        const result = await withRetry(
          () => {
            attempts += 1;
            return embed(providerRequest);
          },
          retryPolicy,
          retryHooks(signal, log, candidate.provider),
        );
        const response: EmbeddingResponse = {
          id: `emb_${randomUUID()}`,
          object: "list",
          data: result.embeddings.map((embedding, index) => ({
            object: "embedding" as const,
            index,
            embedding,
          })),
          model: result.model,
          provider: candidate.provider,
          usage: result.usage,
          latency_ms: result.latency_ms,
          request_id: requestId,
        };
        recordUsage(key, request.task ?? "embed", candidate, result.usage);
        log.info("embeddings.ok", {
          provider: candidate.provider,
          model: result.model,
          inputs: request.input.length,
          attempts,
          cost_usd: result.usage.cost_usd,
        });
        sendJson(res, 200, response, {
          "x-request-id": requestId,
          "x-provider": candidate.provider,
          ...rateHeaders,
        });
        return;
      } catch (error) {
        lastError = error;
        log.warn("embeddings.tentativa falhou", {
          provider: candidate.provider,
          model: candidate.model,
          code: isAppError(error) ? error.code : "internal_error",
        });
        if (signal.aborted || !isFallbackEligible(error)) break;
      }
    }

    throw (
      lastError ??
      upstreamError(
        "nenhum provider de embeddings configurado para esta rota",
        {
          publicMessage: "Serviço de embeddings indisponível no momento.",
        },
      )
    );
  }

  function handleModels(res: ServerResponse, key: AppKeyRecord): void {
    assertScope(claimsFromKey(key), "chat");

    const grouped = new Map<
      string,
      { provider: string; model: string; tasks: string[] }
    >();
    for (const [task, chain] of Object.entries(config.routes)) {
      for (const route of chain) {
        if (
          key.providers !== undefined &&
          !key.providers.includes(route.provider)
        )
          continue;
        const id = `${route.provider}:${route.model}`;
        const current = grouped.get(id);
        if (current === undefined)
          grouped.set(id, {
            provider: route.provider,
            model: route.model,
            tasks: [task],
          });
        else if (!current.tasks.includes(task)) current.tasks.push(task);
      }
    }

    for (const route of config.embedding_routes ?? DEFAULT_EMBEDDING_ROUTES) {
      if (
        key.providers !== undefined &&
        !key.providers.includes(route.provider)
      )
        continue;
      const id = `${route.provider}:${route.model}`;
      const current = grouped.get(id);
      if (current === undefined)
        grouped.set(id, {
          provider: route.provider,
          model: route.model,
          tasks: ["embed"],
        });
      else if (!current.tasks.includes("embed")) current.tasks.push("embed");
    }

    sendJson(res, 200, {
      object: "list",
      data: [...grouped.entries()].map(([id, entry]) => ({
        id,
        object: "model",
        provider: entry.provider,
        model: entry.model,
        tasks: entry.tasks.sort(),
        configured: providers.has(entry.provider),
      })),
    });
  }

  function handleUsage(res: ServerResponse, key: AppKeyRecord): void {
    assertScope(claimsFromKey(key), "usage:read");
    sendJson(res, 200, {
      object: "usage",
      ...ledger.summary(key.tenant_id, now()),
    });
  }

  async function handleReady(res: ServerResponse): Promise<void> {
    const report = await healthReport({
      service: SERVICE,
      version,
      now,
      started_at: startedAt,
      checks: [
        {
          name: "providers",
          run: async () => {
            if (providers.size === 0)
              throw new Error("nenhum provider configurado");
          },
        },
      ],
    });
    sendJson(res, httpStatusForReport(report), report);
  }

  return async function handler(req, res): Promise<void> {
    const headerRequestId = explicitRequestIdOf(req);
    const ctx = {
      request_id: headerRequestId ?? requestIdOf(req),
      from_header: headerRequestId !== undefined,
    };
    const started = performance.now();
    const log = logger.child({ request_id: ctx.request_id });
    let pathname = "/";

    try {
      const url = new URL(
        req.url ?? "/",
        `http://${req.headers.host ?? "localhost"}`,
      );
      pathname = url.pathname;
      if (url.pathname === "/healthz" && req.method === "GET") {
        sendJson(res, 200, liveness(SERVICE, version));
        return;
      }

      if (url.pathname === "/readyz" && req.method === "GET") {
        await handleReady(res);
        return;
      }

      if (url.pathname === "/v1/chat" && req.method === "POST") {
        await handleChat(req, res, ctx, authenticate(req, config.keys), log);
        return;
      }

      if (url.pathname === "/v1/embeddings" && req.method === "POST") {
        await handleEmbeddings(
          req,
          res,
          ctx,
          authenticate(req, config.keys),
          log,
        );
        return;
      }

      if (url.pathname === "/v1/models" && req.method === "GET") {
        handleModels(res, authenticate(req, config.keys));
        return;
      }

      if (url.pathname === "/v1/usage" && req.method === "GET") {
        handleUsage(res, authenticate(req, config.keys));
        return;
      }

      if (
        [
          "/v1/chat",
          "/v1/embeddings",
          "/v1/models",
          "/v1/usage",
          "/healthz",
          "/readyz",
        ].includes(url.pathname)
      ) {
        const error = methodNotAllowed(
          `método ${req.method ?? "?"} não suportado em ${url.pathname}`,
          url.pathname === "/v1/chat" || url.pathname === "/v1/embeddings"
            ? "POST"
            : "GET",
        );
        sendEnvelope(
          res,
          error.status,
          envelopeFor(error, {
            request_id: ctx.request_id,
            service: SERVICE,
            version,
          }),
          {
            ...(error.headers ?? {}),
          },
        );
        return;
      }

      throw notFound("Rota");
    } catch (error) {
      log.error("requisição falhou", {
        error,
        code: isAppError(error) ? error.code : "internal_error",
        path: pathname,
        latency_ms: Math.round(performance.now() - started),
      });

      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }

      writeError(res, error, {
        request_id: ctx.request_id,
        service: SERVICE,
        version,
      });
    }
  };
}

/** Tipo auxiliar exportado para quem instancia o gateway sem HTTP (worker, teste, fila). */
export type GatewayChatRequest = ChatRequest;
