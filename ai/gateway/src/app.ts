/**
 * Composition root do gateway: rotas HTTP, fallback, orçamento, streaming.
 *
 * Sem framework. `node:http` + kernel + ai-sdk. O que importa não é a lib, é o contrato:
 * `/v1/chat` com o mesmo envelope de erro do resto do ecossistema.
 *
 * @module @blueprints/ai-gateway/app
 */

import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { ChatRequest, ChatResponse, StreamEvent, Usage } from '@blueprints/ai-sdk/types';
import { assertScope } from '@blueprints/kernel/auth';
import type { Claims } from '@blueprints/kernel/auth';
import {
  AppError,
  ERROR_CODES,
  isAppError,
  methodNotAllowed,
  notFound,
  quotaExceeded,
  upstreamError,
} from '@blueprints/kernel/errors';
import type { ErrorCode } from '@blueprints/kernel/errors';
import { healthReport, httpStatusForReport, liveness } from '@blueprints/kernel/health';
import type { Logger } from '@blueprints/kernel/logger';

import type { AppKeyRecord, GatewayConfig, ModelRoute } from './config.ts';
import {
  authenticate,
  envelopeFor,
  explicitRequestIdOf,
  readJsonBody,
  requestIdOf,
  sendEnvelope,
  sendJson,
  writeError,
} from './http.ts';
import type { ProviderAdapter, ProviderRequest } from './providers/types.ts';
import { isFallbackEligible, resolveCandidates } from './routing.ts';
import type { UsageLedger } from './usage.ts';
import { parseChatRequest } from './validate.ts';
import type { ParsedChatRequest } from './validate.ts';

const SERVICE = 'ai-gateway';

export interface GatewayDeps {
  readonly config: GatewayConfig;
  readonly providers: ReadonlyMap<string, ProviderAdapter>;
  readonly ledger: UsageLedger;
  readonly logger: Logger;
  readonly now?: () => Date;
}

export type GatewayHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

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

function providerRequestOf(request: ParsedChatRequest, route: ModelRoute, signal: AbortSignal): ProviderRequest {
  return {
    model: route.model,
    messages: request.messages,
    signal,
    ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
    ...(request.max_tokens === undefined ? {} : { max_tokens: request.max_tokens }),
    ...(request.tools === undefined ? {} : { tools: request.tools }),
    ...(request.response_format === undefined ? {} : { response_format: request.response_format }),
  };
}

export function createGateway(deps: GatewayDeps): GatewayHandler {
  const { config, providers, ledger, logger } = deps;
  const now = deps.now ?? (() => new Date());
  const version = config.service_version;
  const startedAt = performance.now();

  function assertBudget(key: AppKeyRecord, maxCostUsd: number | undefined): void {
    if (key.budget_usd <= 0) return;

    const spent = ledger.spent(key.tenant_id, now());
    const requested = maxCostUsd ?? 0;
    if (spent + requested > key.budget_usd) {
      throw quotaExceeded(
        `tenant ${key.tenant_id}: gasto ${spent.toFixed(4)} USD + reserva ${requested.toFixed(4)} > teto ${key.budget_usd} USD`,
      );
    }
  }

  function recordUsage(key: AppKeyRecord, request: ParsedChatRequest, route: { provider: string; model: string }, usage: Usage): void {
    ledger.record({
      at: now().toISOString(),
      tenant_id: key.tenant_id,
      app_id: key.app_id,
      task: request.task ?? null,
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
  ): Promise<void> {
    let lastError: unknown;
    let attempts = 0;

    for (const candidate of candidates) {
      const provider = providers.get(candidate.provider);
      if (provider === undefined) continue;

      attempts += 1;
      const started = performance.now();

      try {
        const result = await provider.chat(providerRequestOf(request, candidate, signal));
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

        recordUsage(key, request, candidate, result.usage);
        log.info('chat.ok', {
          provider: candidate.provider,
          model: result.model,
          attempts,
          cost_usd: result.usage.cost_usd,
          latency_ms: Math.round(performance.now() - started),
        });

        sendJson(res, 200, response, { 'x-request-id': requestId, 'x-provider': candidate.provider });
        return;
      } catch (error) {
        lastError = error;
        log.warn('chat.tentativa falhou', {
          provider: candidate.provider,
          model: candidate.model,
          code: isAppError(error) ? error.code : 'internal_error',
        });
        if (!isFallbackEligible(error)) break;
      }
    }

    throw lastError ?? upstreamError('Nenhum provider configurado para esta rota.');
  }

  async function openStream(
    request: ParsedChatRequest,
    candidates: readonly ModelRoute[],
    signal: AbortSignal,
    log: Logger,
  ): Promise<OpenedStream> {
    let lastError: unknown;

    for (const candidate of candidates) {
      const provider = providers.get(candidate.provider);
      if (provider === undefined) continue;

      const iterator = provider.stream(providerRequestOf(request, candidate, signal))[Symbol.asyncIterator]();

      try {
        const first = await iterator.next();
        if (first.done === true) {
          lastError = upstreamError(`provider ${candidate.provider} encerrou o stream sem conteúdo.`);
          continue;
        }

        const event = first.value;
        if (event.type === 'error') {
          // Preserva o code do provider (rate_limited continua retryable/429);
          // code fora do vocabulário do kernel vira upstream_error.
          const code: ErrorCode = (ERROR_CODES as readonly string[]).includes(event.code)
            ? (event.code as ErrorCode)
            : 'upstream_error';
          lastError = new AppError(code, `provider ${candidate.provider}: ${event.message}`, {
            publicMessage: event.message,
          });
          log.warn('stream: provider retornou erro no primeiro evento', { provider: candidate.provider });
          await iterator.return?.().catch(() => {});
          continue;
        }

        return { first: event, iterator, provider: candidate.provider, model: event.type === 'done' ? event.model : candidate.model };
      } catch (error) {
        lastError = error;
        log.warn('stream: provider falhou antes do primeiro delta', {
          provider: candidate.provider,
          code: isAppError(error) ? error.code : 'internal_error',
        });
        await iterator.return?.().catch(() => {});
        if (!isFallbackEligible(error)) throw error;
      }
    }

    throw lastError ?? upstreamError('Nenhum provider disponível para streaming.');
  }

  async function handleStream(
    res: ServerResponse,
    request: ParsedChatRequest,
    candidates: readonly ModelRoute[],
    key: AppKeyRecord,
    requestId: string,
    signal: AbortSignal,
    log: Logger,
  ): Promise<void> {
    // Abre o stream ANTES de escrever headers: assim o fallback ainda é possível.
    const opened = await openStream(request, candidates, signal, log);

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-request-id': requestId,
      'x-provider': opened.provider,
    });

    let recorded = false;
    const write = (event: StreamEvent): void => {
      if (res.writableEnded || res.destroyed) return;
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    const recordOnce = (usage: Usage): void => {
      // Usage repetido no stream não pode cobrar duas vezes do tenant.
      if (recorded) return;
      recordUsage(key, request, opened, usage);
      recorded = true;
    };

    try {
      write(opened.first);
      if (opened.first.type === 'usage') recordOnce(opened.first.usage);

      for (;;) {
        const next = await opened.iterator.next();
        if (next.done === true) break;

        const event = next.value;
        if (event.type === 'usage') recordOnce(event.usage);
        write(event);
        if (event.type === 'done' || event.type === 'error') break;
      }
    } catch (error) {
      log.error('stream interrompido no meio', {
        provider: opened.provider,
        code: isAppError(error) ? error.code : 'internal_error',
      });
      write({ type: 'error', code: 'upstream_error', message: 'Stream interrompido.', request_id: requestId });
    } finally {
      await opened.iterator.return?.().catch(() => {});
      if (!recorded) {
        log.warn('stream terminou sem evento de usage: custo não contabilizado', {
          provider: opened.provider,
          model: opened.model,
        });
      }
      if (!res.writableEnded) {
        res.write('data: [DONE]\n\n');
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
    assertScope(claimsFromKey(key), 'chat');

    const body = await readJsonBody(req);
    const request = parseChatRequest(body);

    // Header manda; sem header, o request_id do corpo é o rastreio (contrato do ai-sdk).
    if (!ctx.from_header && request.request_id !== undefined) {
      ctx.request_id = request.request_id;
      log = logger.child({ request_id: ctx.request_id });
    }
    const requestId = ctx.request_id;

    const allowlist = key.providers;
    const candidates = resolveCandidates(config.routes, request.model, request.task).filter(
      (route) => allowlist === undefined || allowlist.includes(route.provider),
    );

    if (candidates.length === 0) {
      throw new AppError('forbidden', 'nenhum provider da rota é permitido para esta chave', {
        publicMessage: 'Nenhum modelo disponível para esta aplicação.',
      });
    }

    assertBudget(key, request.budget?.max_cost_usd);

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    const timeoutMs = request.budget?.timeout_ms ?? config.request_timeout_ms;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]);

    if (request.stream) {
      await handleStream(res, request, candidates, key, requestId, signal, log);
      return;
    }

    await handleJson(res, request, candidates, key, requestId, signal, log);
  }

  function handleModels(res: ServerResponse, key: AppKeyRecord): void {
    assertScope(claimsFromKey(key), 'chat');

    const grouped = new Map<string, { provider: string; model: string; tasks: string[] }>();
    for (const [task, chain] of Object.entries(config.routes)) {
      for (const route of chain) {
        if (key.providers !== undefined && !key.providers.includes(route.provider)) continue;
        const id = `${route.provider}:${route.model}`;
        const current = grouped.get(id);
        if (current === undefined) grouped.set(id, { provider: route.provider, model: route.model, tasks: [task] });
        else if (!current.tasks.includes(task)) current.tasks.push(task);
      }
    }

    sendJson(res, 200, {
      object: 'list',
      data: [...grouped.entries()].map(([id, entry]) => ({
        id,
        object: 'model',
        provider: entry.provider,
        model: entry.model,
        tasks: entry.tasks.sort(),
        configured: providers.has(entry.provider),
      })),
    });
  }

  function handleUsage(res: ServerResponse, key: AppKeyRecord): void {
    assertScope(claimsFromKey(key), 'usage:read');
    sendJson(res, 200, { object: 'usage', ...ledger.summary(key.tenant_id, now()) });
  }

  async function handleReady(res: ServerResponse): Promise<void> {
    const report = await healthReport({
      service: SERVICE,
      version,
      now,
      started_at: startedAt,
      checks: [
        {
          name: 'providers',
          run: async () => {
            if (providers.size === 0) throw new Error('nenhum provider configurado');
          },
        },
      ],
    });
    sendJson(res, httpStatusForReport(report), report);
  }

  return async function handler(req, res): Promise<void> {
    const headerRequestId = explicitRequestIdOf(req);
    const ctx = { request_id: headerRequestId ?? requestIdOf(req), from_header: headerRequestId !== undefined };
    const started = performance.now();
    const log = logger.child({ request_id: ctx.request_id });
    let pathname = '/';

    try {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      pathname = url.pathname;
      if (url.pathname === '/healthz' && req.method === 'GET') {
        sendJson(res, 200, liveness(SERVICE, version));
        return;
      }

      if (url.pathname === '/readyz' && req.method === 'GET') {
        await handleReady(res);
        return;
      }

      if (url.pathname === '/v1/chat' && req.method === 'POST') {
        await handleChat(req, res, ctx, authenticate(req, config.keys), log);
        return;
      }

      if (url.pathname === '/v1/models' && req.method === 'GET') {
        handleModels(res, authenticate(req, config.keys));
        return;
      }

      if (url.pathname === '/v1/usage' && req.method === 'GET') {
        handleUsage(res, authenticate(req, config.keys));
        return;
      }

      if (['/v1/chat', '/v1/models', '/v1/usage', '/healthz', '/readyz'].includes(url.pathname)) {
        const error = methodNotAllowed(
          `método ${req.method ?? '?'} não suportado em ${url.pathname}`,
          url.pathname === '/v1/chat' ? 'POST' : 'GET',
        );
        sendEnvelope(res, error.status, envelopeFor(error, { request_id: ctx.request_id, service: SERVICE, version }), {
          ...(error.headers ?? {}),
        });
        return;
      }

      throw notFound('Rota');
    } catch (error) {
      log.error('requisição falhou', {
        error,
        code: isAppError(error) ? error.code : 'internal_error',
        path: pathname,
        latency_ms: Math.round(performance.now() - started),
      });

      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }

      writeError(res, error, { request_id: ctx.request_id, service: SERVICE, version });
    }
  };
}

/** Tipo auxiliar exportado para quem instancia o gateway sem HTTP (worker, teste, fila). */
export type GatewayChatRequest = ChatRequest;
