/**
 * Entrypoint do gateway.
 *
 * `node src/server.ts` — sem transpile, sem framework, sem dependência de runtime além do
 * kernel e do ai-sdk.
 *
 * @module @blueprints/ai-gateway/server
 */

import { createServer } from 'node:http';

import { toEnvelope } from '@blueprints/kernel/errors';
import { createLogger } from '@blueprints/kernel/logger';

import { createGateway } from './app.ts';
import { loadConfig } from './config.ts';
import { createOpenAiCompatibleProvider } from './providers/openai-compatible.ts';
import type { ProviderAdapter } from './providers/types.ts';
import { createMemoryLedger } from './usage.ts';

// `cp .env.example .env` precisa funcionar: carrega o .env do diretório atual
// quando existir (variáveis já no ambiente têm precedência, loadEnvFile não sobrescreve).
try {
  process.loadEnvFile();
} catch {
  // Sem .env: configuração vem só do ambiente (container/CI).
}

const config = loadConfig();
const logger = createLogger({ service: 'ai-gateway', version: config.service_version, level: config.log_level });

const providers = new Map<string, ProviderAdapter>();
for (const settings of Object.values(config.providers)) {
  providers.set(settings.id, createOpenAiCompatibleProvider(settings));
}

if (providers.size === 0) {
  logger.warn('nenhum provider configurado: /v1/chat responderá 502 até configurar OPENROUTER_API_KEY ou LOCAL_BASE_URL', {});
}

const ledger = createMemoryLedger();
const handler = createGateway({ config, providers, ledger, logger });

const server = createServer((req, res) => {
  void handler(req, res).catch((error: unknown) => {
    logger.error('falha não tratada no handler', { error });
    if (!res.headersSent) {
      // Mesmo envelope do resto do ecossistema, mesmo no erro não tratado.
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify(
          toEnvelope(error, {
            service: 'ai-gateway',
            version: config.service_version,
            request_id: 'req_unhandled',
          }),
        ),
      );
    } else if (!res.writableEnded) {
      res.end();
    }
  });
});

server.listen(config.port, config.host, () => {
  logger.info('gateway ouvindo', {
    host: config.host,
    port: config.port,
    providers: [...providers.keys()],
    routes: Object.keys(config.routes),
    keys: config.keys.length,
  });
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    logger.info('encerrando', { signal });
    server.close(() => process.exit(0));
    // Se conexões SSE não fecharem, não travamos o processo.
    setTimeout(() => process.exit(0), 5_000).unref();
  });
}
