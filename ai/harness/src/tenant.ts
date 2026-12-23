/**
 * Resolvedor ÚNICO de provider por tenant — fail-closed.
 *
 * A lição que este módulo codifica: quando cada caminho (rota síncrona,
 * worker, painel) resolve provider/chave do seu jeito, surgem políticas
 * divergentes e o mock vaza silencioso para o cliente final. Aqui há um
 * caminho só, com regras explícitas:
 *
 * 1. Tenant sem provider configurado = **erro explícito**. Nunca mock.
 * 2. Mock só com flag explícita de dev/teste (`allow_mock` ou
 *    `AI_ALLOW_MOCK=1`). Em produção, mock é erro de configuração.
 * 3. BYOK do tenant tem precedência e é isolado: chave global do ambiente
 *    só é usada se a config do tenant autorizar (`use_global_key`), nunca
 *    herdada em silêncio por caminho tenant-scoped.
 * 4. Modelo passa por **allowlist de modelos testados** — string livre do
 *    tenant não vira modelo em produção.
 *
 * @module @blueprints/ai-harness/tenant
 */

import { AppError, validationFailed } from "@blueprints/kernel/errors";
import { FakeModel, OpenAICompatibleModel } from "./providers.ts";
import type { ModelProvider } from "./types.ts";

export type TenantProviderKind = "openrouter" | "ollama" | "custom" | "mock";

export interface TenantAiConfig {
  readonly tenant_id: string;
  readonly provider?: TenantProviderKind;
  readonly model?: string;
  /** Chave BYOK do tenant (já decifrada por quem guarda; nunca logar). */
  readonly api_key?: string;
  readonly base_url?: string;
  /** Autoriza explicitamente usar a chave global do ambiente. Default: não. */
  readonly use_global_key?: boolean;
  /** Teto mensal do tenant (USD) — consumido pelo budget, ver budget.ts. */
  readonly budget_usd_month?: number;
}

export interface ResolvedTenantModel {
  readonly model: ModelProvider;
  readonly provider_label: TenantProviderKind;
  readonly model_id: string;
  readonly byok: boolean;
  readonly mock: boolean;
}

/**
 * Allowlist default de modelos testados. Entrada com `*` no fim é prefixo.
 * Atualize ao testar modelo novo no ai/eval — é esse o processo, não
 * liberar string livre. Modelos locais (Ollama) entram pelo nome base.
 */
export const DEFAULT_MODEL_ALLOWLIST: readonly string[] = [
  "deepseek/deepseek-chat-v3-0324:free",
  "deepseek/deepseek-chat-v3",
  "qwen/qwen3-235b-a22b:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "qwen2.5:*",
  "llama3.1:*",
  "llama3.2:*",
];

export function modelAllowed(
  modelId: string,
  allowlist: readonly string[] = DEFAULT_MODEL_ALLOWLIST,
): boolean {
  return allowlist.some((entry) =>
    entry.endsWith("*")
      ? modelId.startsWith(entry.slice(0, -1))
      : entry === modelId,
  );
}

export interface ResolveTenantOptions {
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Flag explícita de dev/teste. Sem ela, mock é erro. */
  readonly allow_mock?: boolean;
  readonly model_allowlist?: readonly string[];
  readonly fetch_fn?: typeof fetch;
}

function configError(tenantId: string, issue: string): AppError {
  return new AppError(
    "validation_failed",
    `IA do tenant ${tenantId}: ${issue}`,
    {
      publicMessage:
        "A IA não está configurada para esta conta. Fale com o suporte.",
      details: [{ field: "ai_config", issue }],
    },
  );
}

/**
 * Resolve o modelo do tenant ou lança. Não existe caminho que devolva mock
 * ou chave alheia em silêncio — quem chama trata o erro (503/alerta),
 * nunca entrega texto falso ao cliente.
 */
export function resolveTenantModel(
  config: TenantAiConfig | undefined,
  options: ResolveTenantOptions = {},
): ResolvedTenantModel {
  const env = options.env ?? process.env;
  if (config === undefined || config.tenant_id.trim().length === 0) {
    throw validationFailed([
      { field: "tenant_id", issue: "config de IA sem tenant" },
    ]);
  }
  const tenantId = config.tenant_id;
  if (config.provider === undefined) {
    throw configError(
      tenantId,
      "nenhum provider configurado (fail-closed: configure BYOK ou autorize a chave global)",
    );
  }
  const allowlist = options.model_allowlist ?? DEFAULT_MODEL_ALLOWLIST;
  const assertModel = (modelId: string): void => {
    if (!modelAllowed(modelId, allowlist)) {
      throw configError(
        tenantId,
        `modelo "${modelId}" fora da allowlist de modelos testados`,
      );
    }
  };

  if (config.provider === "mock") {
    const allowed = options.allow_mock === true || env["AI_ALLOW_MOCK"] === "1";
    if (!allowed) {
      throw configError(
        tenantId,
        "provider mock sem flag explícita de dev/teste (AI_ALLOW_MOCK=1) — mock nunca atende cliente",
      );
    }
    return {
      model: new FakeModel([{ text: "[mock] resposta de desenvolvimento" }]),
      provider_label: "mock",
      model_id: "mock",
      byok: false,
      mock: true,
    };
  }

  if (config.provider === "ollama") {
    const modelId = config.model ?? "qwen2.5:7b-instruct";
    assertModel(modelId);
    return {
      model: new OpenAICompatibleModel({
        base_url: config.base_url ?? "http://localhost:11434/v1",
        model: modelId,
        ...(options.fetch_fn === undefined
          ? {}
          : { fetch_fn: options.fetch_fn }),
      }),
      provider_label: "ollama",
      model_id: modelId,
      byok: false,
      mock: false,
    };
  }

  if (config.provider === "openrouter") {
    const modelId = config.model ?? "deepseek/deepseek-chat-v3-0324:free";
    assertModel(modelId);
    const byok = config.api_key !== undefined && config.api_key.length > 0;
    const globalKey = env["OPENROUTER_API_KEY"];
    const apiKey = byok
      ? config.api_key
      : config.use_global_key === true
        ? globalKey
        : undefined;
    if (apiKey === undefined || apiKey.length === 0) {
      throw configError(
        tenantId,
        byok
          ? "chave BYOK vazia"
          : "sem chave BYOK e sem autorização para a chave global (use_global_key)",
      );
    }
    return {
      model: new OpenAICompatibleModel({
        base_url: config.base_url ?? "https://openrouter.ai/api/v1",
        model: modelId,
        api_key: apiKey,
        ...(options.fetch_fn === undefined
          ? {}
          : { fetch_fn: options.fetch_fn }),
      }),
      provider_label: "openrouter",
      model_id: modelId,
      byok,
      mock: false,
    };
  }

  // custom: endpoint OpenAI-compatible do tenant (vLLM próprio etc.)
  if (config.base_url === undefined || config.base_url.trim().length === 0) {
    throw configError(tenantId, "provider custom exige base_url");
  }
  const modelId = config.model ?? "";
  if (modelId.length === 0)
    throw configError(tenantId, "provider custom exige model");
  assertModel(modelId);
  return {
    model: new OpenAICompatibleModel({
      base_url: config.base_url,
      model: modelId,
      ...(config.api_key === undefined ? {} : { api_key: config.api_key }),
      ...(options.fetch_fn === undefined ? {} : { fetch_fn: options.fetch_fn }),
    }),
    provider_label: "custom",
    model_id: modelId,
    byok: config.api_key !== undefined,
    mock: false,
  };
}
