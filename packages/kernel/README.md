# @blueprints/kernel

Contratos compartilhados do ecossistema. **Zero dependências de runtime.**

Se dois módulos falam entre si, o vocabulário vem daqui — e não de um `if` combinado no chat.

```ts
import {
  AppError,
  toEnvelope, // erro
  healthReport,
  HEALTH_PATHS, // health
  defineEnv, // config tipada
  parseClaims,
  assertScope,
  assertTenant, // auth
  createLogger, // log NDJSON
  ok,
  err,
  tryCatch, // result explícito
} from "@blueprints/kernel";
```

## O envelope de erro (o contrato mais importante)

```json
{
  "error": {
    "code": "validation_failed",
    "message": "Dados inválidos.",
    "request_id": "req_01J9…",
    "retryable": false,
    "details": [{ "field": "email", "issue": "formato inválido" }]
  },
  "meta": {
    "service": "api",
    "version": "1.4.0",
    "at": "2026-11-30T12:00:00.000Z"
  }
}
```

Regras que o código garante e os testes provam:

| Regra                                                                 | Teste            |
| --------------------------------------------------------------------- | ---------------- |
| erro desconhecido **não** vaza mensagem interna                       | `errors.test.ts` |
| `code` determina status HTTP (422, 429, 502…)                         | `errors.test.ts` |
| `retryable` só em `rate_limited` e `upstream_error`                   | `errors.test.ts` |
| env agregra **todos** os erros de uma vez                             | `env.test.ts`    |
| `assertTenant` responde `not_found` (não revela existência)           | `auth.test.ts`   |
| health distingue dependência crítica de não-crítica                   | `health.test.ts` |
| log redige `password`/`token`/`api_key` em profundidade               | `logger.test.ts` |
| default de env inválido falha no boot igual a valor inválido          | `env.test.ts`    |
| `method_not_allowed` é o code do 405 (code e status sempre concordam) | `errors.test.ts` |
| check de health pode se declarar `degraded` sem lançar                | `health.test.ts` |
| `Result` captura throw/rejeição sem perder o erro                     | `result.test.ts` |

## Exemplo de uso (servidor)

```ts
const env = defineEnv({
  PORT: { type: "number", default: 3000, min: 1, max: 65535 },
  DATABASE_URL: { type: "url" },
  NODE_ENV: {
    type: "enum",
    values: ["development", "test", "production"],
    default: "development",
  },
} as const);

const log = createLogger({ service: "api", version: "1.0.0" });
const startedAt = performance.now(); // sem isto, uptime_s do relatório é sempre 0

app.get(HEALTH_PATHS.readiness, async () => {
  const report = await healthReport({
    service: "api",
    version: "1.0.0",
    started_at: startedAt,
    checks: [{ name: "db", run: (signal) => pingDb(env.DATABASE_URL, signal) }],
  });
  return { status: httpStatusForReport(report), body: report };
});

app.setErrorHandler((error, request, reply) => {
  const envelope = toEnvelope(error, {
    service: "api",
    version: "1.0.0",
    request_id: request.id,
  });
  log.error("request falhou", { error, request_id: request.id });
  reply.code(error instanceof AppError ? error.status : 500).send(envelope);
});
```

## Decisões embutidas

- **`erasableSyntaxOnly`**: sem `enum`/`namespace` — o código roda direto em `node --test`.
- **Env obrigatório por padrão**: campo sem `default` precisa existir. Falha no boot, com a
  lista completa de problemas, em vez de `undefined` em produção.
- **`request_id` no envelope**: sem isso, o usuário reporta "deu erro" e você não acha nada.
- **`expose_internal` desligado**: mensagem e stack ficam no log, não na resposta.

## Verificação

```bash
node --test
npx tsc -p tsconfig.json
```
