/**
 * Configuração do gateway: chaves de app, tabela de rotas e providers.
 *
 * Boot falha rápido e com todos os erros de uma vez (`defineEnv` do kernel).
 *
 * @module @blueprints/ai-gateway/config
 */

import { defineEnv } from "@blueprints/kernel/env";
import { LOG_LEVELS } from "@blueprints/kernel/logger";

import {
  FAKE_EMBEDDING_MODEL,
  FAKE_PROVIDER_ID,
} from "./providers/fake-local.ts";
import { byokPreset, ollamaPreset, openRouterFreePreset } from "./presets.ts";
import type { ProviderPreset } from "./presets.ts";
import { DEFAULT_RATE_LIMIT } from "./rate-limit.ts";
import type { RateLimitPolicy } from "./rate-limit.ts";
import { DEFAULT_RETRY } from "./retry.ts";
import type { RetryPolicy } from "./retry.ts";

export type { RateLimitPolicy, RetryPolicy };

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
  /**
   * BYOK por tenant: chave do provider do próprio cliente final, por id de provider
   * (ex.: `{ "openrouter": "sk-or-..." }`). Vence a chave do operador nas chamadas
   * deste tenant. Segredo: mora só no env do gateway, nunca em log/erro/resposta.
   */
  readonly provider_keys?: Readonly<Record<string, string>>;
  /** Override do rate-limit padrão para este tenant. */
  readonly rate_limit?: RateLimitPolicy;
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
  readonly log_level: "debug" | "info" | "warn" | "error";
  readonly request_timeout_ms: number;
  readonly service_version: string;
  readonly keys: readonly AppKeyRecord[];
  readonly routes: RouteTable;
  readonly providers: Readonly<Record<string, ProviderSettings>>;
  /** Fila de `POST /v1/embeddings` com `model: "auto"`. Ausente = padrão derivado. */
  readonly embedding_routes?: readonly ModelRoute[];
  /** Rate-limit por tenant. Ausente = `DEFAULT_RATE_LIMIT`. */
  readonly rate_limit?: RateLimitPolicy;
  /** Retry com backoff por candidato. Ausente = `DEFAULT_RETRY`. */
  readonly retry?: RetryPolicy;
  /** Arquivo SQLite do ledger (`:memory:` = em memória). */
  readonly ledger_path?: string;
  /** Registra o provider fake local de embeddings (dev/teste, custo zero). */
  readonly fake_embeddings?: boolean;
}

/** Fila padrão de embeddings quando nada foi configurado explicitamente. */
export const DEFAULT_EMBEDDING_ROUTES: readonly ModelRoute[] = [
  { provider: "openrouter", model: "openai/text-embedding-3-small" },
  { provider: "local", model: "nomic-embed-text" },
];

/**
 * Rotas padrão. `local` no fim de cada fila é fallback barato: se o provider pago
 * cair, a resposta degrada em vez de falhar.
 */
export const DEFAULT_ROUTES: RouteTable = {
  chat: [
    { provider: "openrouter", model: "deepseek/deepseek-chat-v3" },
    { provider: "local", model: "qwen2.5:7b-instruct" },
  ],
  summarize: [
    { provider: "openrouter", model: "anthropic/claude-3.5-haiku" },
    { provider: "local", model: "qwen2.5:7b-instruct" },
  ],
  extract: [
    { provider: "openrouter", model: "openai/gpt-4o-mini" },
    { provider: "local", model: "qwen2.5:7b-instruct" },
  ],
  classify: [{ provider: "local", model: "qwen2.5:7b-instruct" }],
};

function parseJson(raw: string, what: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `${what}: JSON inválido (${error instanceof Error ? error.message : "erro"})`,
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseAppKeys(raw: string): readonly AppKeyRecord[] {
  const parsed = parseJson(raw, "GATEWAY_KEYS");
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("GATEWAY_KEYS: deve ser um array com pelo menos uma chave");
  }

  const seen = new Set<string>();
  return parsed.map((item, index) => {
    if (!isRecord(item))
      throw new Error(`GATEWAY_KEYS[${index}]: deve ser objeto`);
    const {
      key,
      app_id,
      tenant_id,
      scopes,
      budget_usd,
      providers,
      provider_keys,
      rate_limit,
    } = item;

    if (typeof key !== "string" || key.length < 16) {
      throw new Error(
        `GATEWAY_KEYS[${index}].key: string com pelo menos 16 caracteres`,
      );
    }
    if (typeof app_id !== "string" || app_id.length === 0) {
      throw new Error(`GATEWAY_KEYS[${index}].app_id: obrigatório`);
    }
    if (typeof tenant_id !== "string" || tenant_id.length === 0) {
      throw new Error(`GATEWAY_KEYS[${index}].tenant_id: obrigatório`);
    }
    if (
      !Array.isArray(scopes) ||
      scopes.length === 0 ||
      !scopes.every((s): s is string => typeof s === "string" && s.length > 0)
    ) {
      throw new Error(
        `GATEWAY_KEYS[${index}].scopes: array não vazio de strings`,
      );
    }
    // budget_usd é obrigatório: ausente NÃO pode virar 0 (= sem teto) em silêncio.
    if (
      typeof budget_usd !== "number" ||
      !Number.isFinite(budget_usd) ||
      budget_usd < 0
    ) {
      throw new Error(
        `GATEWAY_KEYS[${index}].budget_usd: número >= 0 obrigatório (0 = sem teto, só dev)`,
      );
    }
    const budget = budget_usd;

    let parsedProviders: readonly string[] | undefined;
    if (providers !== undefined) {
      if (
        !Array.isArray(providers) ||
        !providers.every((p): p is string => typeof p === "string")
      ) {
        throw new Error(`GATEWAY_KEYS[${index}].providers: array de strings`);
      }
      parsedProviders = providers;
    }

    let parsedProviderKeys: Readonly<Record<string, string>> | undefined;
    if (provider_keys !== undefined) {
      if (
        !isRecord(provider_keys) ||
        !Object.entries(provider_keys).every(
          ([provider, value]) =>
            provider.length > 0 &&
            typeof value === "string" &&
            value.length > 0,
        )
      ) {
        throw new Error(
          `GATEWAY_KEYS[${index}].provider_keys: objeto { provider: chave } de strings não vazias`,
        );
      }
      parsedProviderKeys = provider_keys as Record<string, string>;
    }

    let parsedRateLimit: RateLimitPolicy | undefined;
    if (rate_limit !== undefined) {
      if (
        !isRecord(rate_limit) ||
        typeof rate_limit["max_requests"] !== "number" ||
        !Number.isInteger(rate_limit["max_requests"]) ||
        rate_limit["max_requests"] < 0 ||
        typeof rate_limit["window_ms"] !== "number" ||
        !Number.isInteger(rate_limit["window_ms"]) ||
        rate_limit["window_ms"] < 1
      ) {
        throw new Error(
          `GATEWAY_KEYS[${index}].rate_limit: { max_requests: inteiro >= 0, window_ms: inteiro >= 1 }`,
        );
      }
      parsedRateLimit = {
        max_requests: rate_limit["max_requests"],
        window_ms: rate_limit["window_ms"],
      };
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
      ...(parsedProviderKeys === undefined
        ? {}
        : { provider_keys: parsedProviderKeys }),
      ...(parsedRateLimit === undefined ? {} : { rate_limit: parsedRateLimit }),
    };
  });
}

export function parseRouteTable(raw: string): RouteTable {
  const parsed = parseJson(raw, "ROUTES");
  if (!isRecord(parsed) || Object.keys(parsed).length === 0) {
    throw new Error(
      "ROUTES: deve ser objeto não vazio { task: [{provider, model}] }",
    );
  }

  const out: Record<string, readonly ModelRoute[]> = {};
  for (const [task, chain] of Object.entries(parsed)) {
    if (!Array.isArray(chain) || chain.length === 0) {
      throw new Error(`ROUTES.${task}: deve ser array não vazio`);
    }
    out[task] = chain.map((route, index) => {
      if (!isRecord(route))
        throw new Error(`ROUTES.${task}[${index}]: deve ser objeto`);
      const { provider, model } = route;
      if (typeof provider !== "string" || provider.length === 0) {
        throw new Error(`ROUTES.${task}[${index}].provider: obrigatório`);
      }
      if (typeof model !== "string" || model.length === 0) {
        throw new Error(`ROUTES.${task}[${index}].model: obrigatório`);
      }
      return { provider, model };
    });
  }
  return out;
}

export function parseEmbeddingRoutes(raw: string): readonly ModelRoute[] {
  const parsed = parseJson(raw, "EMBEDDING_ROUTES");
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error(
      "EMBEDDING_ROUTES: deve ser array não vazio [{provider, model}]",
    );
  }
  return parsed.map((route, index) => {
    if (!isRecord(route))
      throw new Error(`EMBEDDING_ROUTES[${index}]: deve ser objeto`);
    const { provider, model } = route;
    if (typeof provider !== "string" || provider.length === 0) {
      throw new Error(`EMBEDDING_ROUTES[${index}].provider: obrigatório`);
    }
    if (typeof model !== "string" || model.length === 0) {
      throw new Error(`EMBEDDING_ROUTES[${index}].model: obrigatório`);
    }
    return { provider, model };
  });
}

function assertHttpUrl(raw: string, name: string): void {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name}: não é uma URL válida`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(
      `${name}: protocolo deve ser http:/https:, não "${url.protocol}"`,
    );
  }
}

export function loadConfig(
  source: Readonly<Record<string, string | undefined>> = process.env,
): GatewayConfig {
  const env = defineEnv(
    {
      PORT: {
        type: "number",
        default: 8080,
        min: 1,
        max: 65535,
        integer: true,
      },
      HOST: { type: "string", default: "127.0.0.1" },
      LOG_LEVEL: { type: "enum", values: LOG_LEVELS, default: "info" },
      GATEWAY_KEYS: { type: "string", min_length: 2, secret: true },
      ROUTES: { type: "string", default: "" },
      EMBEDDING_ROUTES: { type: "string", default: "" },
      REQUEST_TIMEOUT_MS: { type: "number", default: 60_000, min: 1_000 },
      SERVICE_VERSION: { type: "string", default: "0.1.0" },
      // Preset de provider (custo zero por padrão): ollama | openrouter-free | byok.
      PROVIDER_PRESET: {
        type: "enum",
        values: ["", "ollama", "openrouter-free", "byok"],
        default: "",
      },
      OPENROUTER_API_KEY: { type: "string", default: "", secret: true },
      OPENROUTER_BASE_URL: {
        type: "url",
        protocols: ["http:", "https:"],
        default: "https://openrouter.ai/api/v1",
      },
      LOCAL_BASE_URL: { type: "string", default: "" },
      LOCAL_API_KEY: { type: "string", default: "local", secret: true },
      OLLAMA_BASE_URL: { type: "string", default: "" },
      OLLAMA_MODEL: { type: "string", default: "" },
      OLLAMA_EMBEDDING_MODEL: { type: "string", default: "" },
      BYOK_BASE_URL: { type: "string", default: "" },
      BYOK_API_KEY: { type: "string", default: "", secret: true },
      BYOK_MODEL: { type: "string", default: "" },
      BYOK_EMBEDDING_MODEL: { type: "string", default: "" },
      FAKE_EMBEDDINGS: { type: "boolean", default: false },
      LEDGER_PATH: { type: "string", default: "data/usage-ledger.sqlite" },
      RATE_LIMIT_MAX_REQUESTS: {
        type: "number",
        default: DEFAULT_RATE_LIMIT.max_requests,
        min: 0,
        integer: true,
      },
      RATE_LIMIT_WINDOW_MS: {
        type: "number",
        default: DEFAULT_RATE_LIMIT.window_ms,
        min: 1,
        integer: true,
      },
      RETRY_MAX_ATTEMPTS: {
        type: "number",
        default: DEFAULT_RETRY.max_attempts,
        min: 1,
        max: 10,
        integer: true,
      },
      RETRY_BASE_DELAY_MS: {
        type: "number",
        default: DEFAULT_RETRY.base_delay_ms,
        min: 0,
        integer: true,
      },
      RETRY_MAX_DELAY_MS: {
        type: "number",
        default: DEFAULT_RETRY.max_delay_ms,
        min: 0,
        integer: true,
      },
    },
    source,
  );

  // Preset primeiro; provider explícito (OPENROUTER_*/LOCAL_*) sobrescreve o dele.
  let preset: ProviderPreset | undefined;
  if (env.PROVIDER_PRESET === "ollama") {
    if (env.OLLAMA_BASE_URL.length > 0)
      assertHttpUrl(env.OLLAMA_BASE_URL, "OLLAMA_BASE_URL");
    preset = ollamaPreset({
      ...(env.OLLAMA_BASE_URL.length > 0
        ? { base_url: env.OLLAMA_BASE_URL }
        : {}),
      ...(env.OLLAMA_MODEL.length > 0 ? { model: env.OLLAMA_MODEL } : {}),
      ...(env.OLLAMA_EMBEDDING_MODEL.length > 0
        ? { embedding_model: env.OLLAMA_EMBEDDING_MODEL }
        : {}),
    });
  } else if (env.PROVIDER_PRESET === "openrouter-free") {
    if (env.OPENROUTER_API_KEY.length === 0) {
      throw new Error(
        "PROVIDER_PRESET=openrouter-free exige OPENROUTER_API_KEY (chave gratuita, sem cartão: openrouter.ai/keys)",
      );
    }
    preset = openRouterFreePreset(env.OPENROUTER_API_KEY);
  } else if (env.PROVIDER_PRESET === "byok") {
    const missing = [
      ...(env.BYOK_BASE_URL.length === 0 ? ["BYOK_BASE_URL"] : []),
      ...(env.BYOK_API_KEY.length === 0 ? ["BYOK_API_KEY"] : []),
      ...(env.BYOK_MODEL.length === 0 ? ["BYOK_MODEL"] : []),
    ];
    if (missing.length > 0) {
      throw new Error(`PROVIDER_PRESET=byok exige ${missing.join(", ")}`);
    }
    assertHttpUrl(env.BYOK_BASE_URL, "BYOK_BASE_URL");
    preset = byokPreset({
      base_url: env.BYOK_BASE_URL,
      api_key: env.BYOK_API_KEY,
      model: env.BYOK_MODEL,
      ...(env.BYOK_EMBEDDING_MODEL.length > 0
        ? { embedding_model: env.BYOK_EMBEDDING_MODEL }
        : {}),
    });
  }

  const providers: Record<string, ProviderSettings> = {
    ...(preset?.providers ?? {}),
  };
  if (env.OPENROUTER_API_KEY.length > 0) {
    providers["openrouter"] = {
      id: "openrouter",
      base_url: env.OPENROUTER_BASE_URL,
      api_key: env.OPENROUTER_API_KEY,
      extra_headers: {
        "HTTP-Referer": "https://github.com/leocalazans/engineering-blueprints",
        "X-Title": "engineering-blueprints",
      },
    };
  }
  if (env.LOCAL_BASE_URL.length > 0) {
    // Opcional-vazio não cabe no tipo url do kernel: valida aqui, ainda no boot.
    assertHttpUrl(env.LOCAL_BASE_URL, "LOCAL_BASE_URL");
    providers["local"] = {
      id: "local",
      base_url: env.LOCAL_BASE_URL,
      api_key: env.LOCAL_API_KEY,
    };
  }

  // Precedência de rotas: explícito > preset > padrão.
  const routes =
    env.ROUTES.trim().length > 0
      ? parseRouteTable(env.ROUTES)
      : (preset?.routes ?? DEFAULT_ROUTES);

  let embeddingRoutes: readonly ModelRoute[] =
    env.EMBEDDING_ROUTES.trim().length > 0
      ? parseEmbeddingRoutes(env.EMBEDDING_ROUTES)
      : preset !== undefined
        ? preset.embedding_routes
        : DEFAULT_EMBEDDING_ROUTES.filter(
            (route) => providers[route.provider] !== undefined,
          );
  if (env.FAKE_EMBEDDINGS) {
    // Fake explícito entra como último recurso (ou único, se nada mais existe):
    // nunca rouba a vez de embedding real configurado.
    embeddingRoutes = [
      ...embeddingRoutes,
      { provider: FAKE_PROVIDER_ID, model: FAKE_EMBEDDING_MODEL },
    ];
  }

  return {
    port: env.PORT,
    host: env.HOST,
    log_level: env.LOG_LEVEL,
    request_timeout_ms: env.REQUEST_TIMEOUT_MS,
    service_version: env.SERVICE_VERSION,
    keys: parseAppKeys(env.GATEWAY_KEYS),
    routes,
    providers,
    embedding_routes: embeddingRoutes,
    rate_limit: {
      max_requests: env.RATE_LIMIT_MAX_REQUESTS,
      window_ms: env.RATE_LIMIT_WINDOW_MS,
    },
    retry: {
      max_attempts: env.RETRY_MAX_ATTEMPTS,
      base_delay_ms: env.RETRY_BASE_DELAY_MS,
      max_delay_ms: env.RETRY_MAX_DELAY_MS,
    },
    ledger_path: env.LEDGER_PATH,
    fake_embeddings: env.FAKE_EMBEDDINGS,
  };
}
