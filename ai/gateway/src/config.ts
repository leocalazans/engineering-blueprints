/**
 * Configuração do gateway: chaves de app, tabela de rotas e providers.
 *
 * Boot falha rápido e com todos os erros de uma vez (`defineEnv` do kernel).
 *
 * @module @blueprints/ai-gateway/config
 */

import { defineEnv } from '@blueprints/kernel/env';
import { LOG_LEVELS } from '@blueprints/kernel/logger';

export interface ModelRoute {
  readonly provider: string;
  readonly model: string;
}

/** `task → fila de candidatos`. A ordem **é** a política de fallback. */
export type RouteTable = Readonly<Record<string, readonly ModelRoute[]>>;

export interface AppKeyRecord {
  readonly key: string;
  readonly app_id: string;
  readonly tenant_id: string;
  readonly scopes: readonly string[];
  /** Teto de custo mensal, em USD. `0` = sem teto (use só em dev). */
  readonly budget_usd: number;
  /** Allowlist de providers. Ausente = todos os configurados. */
  readonly providers?: readonly string[];
}

export interface ProviderSettings {
  readonly id: string;
  readonly base_url: string;
  readonly api_key: string;
  readonly extra_headers?: Readonly<Record<string, string>>;
  readonly timeout_ms?: number;
}

export interface GatewayConfig {
  readonly port: number;
  readonly host: string;
  readonly log_level: 'debug' | 'info' | 'warn' | 'error';
  readonly request_timeout_ms: number;
  readonly service_version: string;
  readonly keys: readonly AppKeyRecord[];
  readonly routes: RouteTable;
  readonly providers: Readonly<Record<string, ProviderSettings>>;
}

/**
 * Rotas padrão. `local` no fim de cada fila é fallback barato: se o provider pago
 * cair, a resposta degrada em vez de falhar.
 */
export const DEFAULT_ROUTES: RouteTable = {
  chat: [
    { provider: 'openrouter', model: 'deepseek/deepseek-chat-v3' },
    { provider: 'local', model: 'qwen2.5:7b-instruct' },
  ],
  summarize: [
    { provider: 'openrouter', model: 'anthropic/claude-3.5-haiku' },
    { provider: 'local', model: 'qwen2.5:7b-instruct' },
  ],
  extract: [
    { provider: 'openrouter', model: 'openai/gpt-4o-mini' },
    { provider: 'local', model: 'qwen2.5:7b-instruct' },
  ],
  classify: [{ provider: 'local', model: 'qwen2.5:7b-instruct' }],
};

function parseJson(raw: string, what: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${what}: JSON inválido (${error instanceof Error ? error.message : 'erro'})`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseAppKeys(raw: string): readonly AppKeyRecord[] {
  const parsed = parseJson(raw, 'GATEWAY_KEYS');
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('GATEWAY_KEYS: deve ser um array com pelo menos uma chave');
  }

  const seen = new Set<string>();
  return parsed.map((item, index) => {
    if (!isRecord(item)) throw new Error(`GATEWAY_KEYS[${index}]: deve ser objeto`);
    const { key, app_id, tenant_id, scopes, budget_usd, providers } = item;

    if (typeof key !== 'string' || key.length < 16) {
      throw new Error(`GATEWAY_KEYS[${index}].key: string com pelo menos 16 caracteres`);
    }
    if (typeof app_id !== 'string' || app_id.length === 0) {
      throw new Error(`GATEWAY_KEYS[${index}].app_id: obrigatório`);
    }
    if (typeof tenant_id !== 'string' || tenant_id.length === 0) {
      throw new Error(`GATEWAY_KEYS[${index}].tenant_id: obrigatório`);
    }
    if (
      !Array.isArray(scopes) ||
      scopes.length === 0 ||
      !scopes.every((s): s is string => typeof s === 'string' && s.length > 0)
    ) {
      throw new Error(`GATEWAY_KEYS[${index}].scopes: array não vazio de strings`);
    }
    // budget_usd é obrigatório: ausente NÃO pode virar 0 (= sem teto) em silêncio.
    if (typeof budget_usd !== 'number' || !Number.isFinite(budget_usd) || budget_usd < 0) {
      throw new Error(`GATEWAY_KEYS[${index}].budget_usd: número >= 0 obrigatório (0 = sem teto, só dev)`);
    }
    const budget = budget_usd;

    let parsedProviders: readonly string[] | undefined;
    if (providers !== undefined) {
      if (!Array.isArray(providers) || !providers.every((p): p is string => typeof p === 'string')) {
        throw new Error(`GATEWAY_KEYS[${index}].providers: array de strings`);
      }
      parsedProviders = providers;
    }

    if (seen.has(key)) {
      throw new Error(`GATEWAY_KEYS[${index}].key: chave duplicada`);
    }
    seen.add(key);

    return {
      key,
      app_id,
      tenant_id,
      scopes,
      budget_usd: budget,
      ...(parsedProviders === undefined ? {} : { providers: parsedProviders }),
    };
  });
}

export function parseRouteTable(raw: string): RouteTable {
  const parsed = parseJson(raw, 'ROUTES');
  if (!isRecord(parsed) || Object.keys(parsed).length === 0) {
    throw new Error('ROUTES: deve ser objeto não vazio { task: [{provider, model}] }');
  }

  const out: Record<string, readonly ModelRoute[]> = {};
  for (const [task, chain] of Object.entries(parsed)) {
    if (!Array.isArray(chain) || chain.length === 0) {
      throw new Error(`ROUTES.${task}: deve ser array não vazio`);
    }
    out[task] = chain.map((route, index) => {
      if (!isRecord(route)) throw new Error(`ROUTES.${task}[${index}]: deve ser objeto`);
      const { provider, model } = route;
      if (typeof provider !== 'string' || provider.length === 0) {
        throw new Error(`ROUTES.${task}[${index}].provider: obrigatório`);
      }
      if (typeof model !== 'string' || model.length === 0) {
        throw new Error(`ROUTES.${task}[${index}].model: obrigatório`);
      }
      return { provider, model };
    });
  }
  return out;
}

export function loadConfig(source: Readonly<Record<string, string | undefined>> = process.env): GatewayConfig {
  const env = defineEnv(
    {
      PORT: { type: 'number', default: 8080, min: 1, max: 65535, integer: true },
      HOST: { type: 'string', default: '127.0.0.1' },
      LOG_LEVEL: { type: 'enum', values: LOG_LEVELS, default: 'info' },
      GATEWAY_KEYS: { type: 'string', min_length: 2, secret: true },
      ROUTES: { type: 'string', default: '' },
      REQUEST_TIMEOUT_MS: { type: 'number', default: 60_000, min: 1_000 },
      SERVICE_VERSION: { type: 'string', default: '0.1.0' },
      OPENROUTER_API_KEY: { type: 'string', default: '', secret: true },
      OPENROUTER_BASE_URL: { type: 'url', protocols: ['http:', 'https:'], default: 'https://openrouter.ai/api/v1' },
      LOCAL_BASE_URL: { type: 'string', default: '' },
      LOCAL_API_KEY: { type: 'string', default: 'local', secret: true },
    },
    source,
  );

  const providers: Record<string, ProviderSettings> = {};
  if (env.OPENROUTER_API_KEY.length > 0) {
    providers['openrouter'] = {
      id: 'openrouter',
      base_url: env.OPENROUTER_BASE_URL,
      api_key: env.OPENROUTER_API_KEY,
      extra_headers: { 'HTTP-Referer': 'https://github.com/leocalazans/engineering-blueprints', 'X-Title': 'engineering-blueprints' },
    };
  }
  if (env.LOCAL_BASE_URL.length > 0) {
    // Opcional-vazio não cabe no tipo url do kernel: valida aqui, ainda no boot.
    let localUrl: URL;
    try {
      localUrl = new URL(env.LOCAL_BASE_URL);
    } catch {
      throw new Error(`LOCAL_BASE_URL: não é uma URL válida ("${env.LOCAL_BASE_URL}")`);
    }
    if (localUrl.protocol !== 'http:' && localUrl.protocol !== 'https:') {
      throw new Error(`LOCAL_BASE_URL: protocolo deve ser http:/https:, não "${localUrl.protocol}"`);
    }
    providers['local'] = {
      id: 'local',
      base_url: env.LOCAL_BASE_URL,
      api_key: env.LOCAL_API_KEY,
    };
  }

  const routes = env.ROUTES.trim().length > 0 ? parseRouteTable(env.ROUTES) : DEFAULT_ROUTES;

  return {
    port: env.PORT,
    host: env.HOST,
    log_level: env.LOG_LEVEL,
    request_timeout_ms: env.REQUEST_TIMEOUT_MS,
    service_version: env.SERVICE_VERSION,
    keys: parseAppKeys(env.GATEWAY_KEYS),
    routes,
    providers,
  };
}
