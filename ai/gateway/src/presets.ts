/**
 * Presets de provider: caminho claro e custo zero por padrão.
 *
 * Três jeitos de ligar IA sem escrever tabela de rotas na mão:
 *
 * - `openRouterFreePreset`: chave gratuita do OpenRouter + router `openrouter/free`
 *   (ele escolhe um modelo `:free` disponível; ids gratuitos rotacionam, então fixar
 *   um id aqui apodreceria). Custo por token zero; limite é de taxa/cota diária da
 *   conta gratuita, não de dinheiro.
 * - `ollamaPreset`: modelo local via Ollama (OpenAI-compatible em `/v1`), sem chave,
 *   sem rede externa. Chat + embeddings (`nomic-embed-text`) na mesma máquina.
 * - `byokPreset`: qualquer endpoint OpenAI-compatible com a chave de quem opera
 *   (BYOK do operador). BYOK **por tenant** é outra coisa: `provider_keys` na chave
 *   de app — ver README.
 *
 * Preset é só configuração nomeada: devolve providers + rotas que `loadConfig`
 * mistura com o resto do ambiente. `ROUTES`/`EMBEDDING_ROUTES` explícitos vencem.
 *
 * @module @blueprints/ai-gateway/presets
 */

import type { ModelRoute, ProviderSettings, RouteTable } from "./config.ts";

export interface ProviderPreset {
  readonly name: string;
  readonly providers: Readonly<Record<string, ProviderSettings>>;
  readonly routes: RouteTable;
  readonly embedding_routes: readonly ModelRoute[];
}

export const OPENROUTER_FREE_MODEL = "openrouter/free";
export const OLLAMA_DEFAULT_BASE_URL = "http://127.0.0.1:11434/v1";
export const OLLAMA_DEFAULT_MODEL = "qwen2.5:7b";
export const OLLAMA_DEFAULT_EMBEDDING_MODEL = "nomic-embed-text";

export function openRouterFreePreset(apiKey: string): ProviderPreset {
  const route: ModelRoute = {
    provider: "openrouter",
    model: OPENROUTER_FREE_MODEL,
  };
  return {
    name: "openrouter-free",
    providers: {
      openrouter: {
        id: "openrouter",
        base_url: "https://openrouter.ai/api/v1",
        api_key: apiKey,
        extra_headers: {
          "HTTP-Referer":
            "https://github.com/leocalazans/engineering-blueprints",
          "X-Title": "engineering-blueprints",
        },
      },
    },
    routes: {
      chat: [route],
      summarize: [route],
      extract: [route],
      classify: [route],
    },
    // Sem rota de embedding gratuita assumida: ligue Ollama, FAKE_EMBEDDINGS=1
    // (dev) ou EMBEDDING_ROUTES explícito. Inventar modelo aqui seria mentira.
    embedding_routes: [],
  };
}

export interface OllamaPresetOptions {
  readonly base_url?: string;
  readonly model?: string;
  readonly embedding_model?: string;
}

export function ollamaPreset(
  options: OllamaPresetOptions = {},
): ProviderPreset {
  const model = options.model ?? OLLAMA_DEFAULT_MODEL;
  const route: ModelRoute = { provider: "ollama", model };
  return {
    name: "ollama",
    providers: {
      ollama: {
        id: "ollama",
        base_url: options.base_url ?? OLLAMA_DEFAULT_BASE_URL,
        // Ollama local não pede chave; vazio = sem header Authorization.
        api_key: "",
      },
    },
    routes: {
      chat: [route],
      summarize: [route],
      extract: [route],
      classify: [route],
    },
    embedding_routes: [
      {
        provider: "ollama",
        model: options.embedding_model ?? OLLAMA_DEFAULT_EMBEDDING_MODEL,
      },
    ],
  };
}

export interface ByokPresetOptions {
  readonly base_url: string;
  readonly api_key: string;
  readonly model: string;
  readonly embedding_model?: string;
  /** Id do provider nas rotas/allowlist. Padrão `byok`. */
  readonly id?: string;
}

export function byokPreset(options: ByokPresetOptions): ProviderPreset {
  const id = options.id ?? "byok";
  const route: ModelRoute = { provider: id, model: options.model };
  return {
    name: "byok",
    providers: {
      [id]: { id, base_url: options.base_url, api_key: options.api_key },
    },
    routes: {
      chat: [route],
      summarize: [route],
      extract: [route],
      classify: [route],
    },
    embedding_routes:
      options.embedding_model === undefined
        ? []
        : [{ provider: id, model: options.embedding_model }],
  };
}
