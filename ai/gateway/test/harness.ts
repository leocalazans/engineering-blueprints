import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { silentLogger } from "@blueprints/kernel/logger";

import { createGateway } from "../src/app.ts";
import type { GatewayDeps } from "../src/app.ts";
import type { GatewayConfig } from "../src/config.ts";
import type { ProviderAdapter } from "../src/providers/types.ts";
import { createMemoryLedger } from "../src/usage.ts";
import type { MemoryLedger, UsageLedger } from "../src/usage.ts";

export const DAY = new Date("2026-11-30T12:00:00.000Z");

export function testConfig(
  overrides: Partial<GatewayConfig> = {},
): GatewayConfig {
  return {
    port: 0,
    host: "127.0.0.1",
    log_level: "error",
    request_timeout_ms: 5_000,
    service_version: "0.1.0",
    keys: [
      {
        key: "app_key_with_scope_0001",
        app_id: "web",
        tenant_id: "tenant_a",
        scopes: ["chat", "usage:read", "embeddings"],
        budget_usd: 0,
      },
      {
        key: "app_key_tenant_b_000001",
        app_id: "web",
        tenant_id: "tenant_b",
        scopes: ["chat", "usage:read", "embeddings"],
        budget_usd: 0,
      },
    ],
    routes: {
      chat: [
        { provider: "openrouter", model: "deepseek/deepseek-chat-v3" },
        { provider: "local", model: "qwen2.5:7b-instruct" },
      ],
    },
    providers: {},
    // Retry sem espera real por padrão nos testes novos; quem testa backoff
    // injeta sleep/random próprios.
    retry: { max_attempts: 3, base_delay_ms: 1, max_delay_ms: 2 },
    ...overrides,
  };
}

export interface Harness {
  readonly url: string;
  readonly ledger: UsageLedger;
  close(): Promise<void>;
}

export async function startGateway(
  adapters: readonly ProviderAdapter[],
  options: {
    readonly cfg?: GatewayConfig;
    readonly ledger?: UsageLedger;
    readonly deps?: Partial<GatewayDeps>;
  } = {},
): Promise<Harness> {
  const ledger: UsageLedger = options.ledger ?? createMemoryLedger(() => DAY);
  const providers = new Map<string, ProviderAdapter>();
  for (const adapter of adapters) providers.set(adapter.id, adapter);

  const handler = createGateway({
    config: options.cfg ?? testConfig(),
    providers,
    ledger,
    logger: silentLogger(),
    now: () => DAY,
    sleep: () => Promise.resolve(),
    random: () => 1,
    ...options.deps,
  });
  const server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    ledger,
    async close() {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

export function memoryLedgerOf(harness: Harness): MemoryLedger {
  return harness.ledger as MemoryLedger;
}

export async function postJson(
  url: string,
  path: string,
  key: string,
  payload: unknown,
): Promise<Response> {
  return fetch(`${url}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(payload),
  });
}

export const CHAT_BODY = {
  model: "auto",
  messages: [{ role: "user", content: [{ type: "text", text: "oi" }] }],
};
