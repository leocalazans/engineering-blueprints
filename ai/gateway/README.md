# AI Gateway

O único ponto da stack que fala com provider de modelo. Todo app do ecossistema chama
`POST /v1/chat` aqui — e nenhum app conhece OpenRouter, OpenAI, vLLM ou Ollama.

```
app ──► ai-sdk (contrato) ──► gateway ──► openrouter      (OpenAI-compatible)
                                  ├──────► local / vLLM   (OpenAI-compatible)
                                  └──────► [novo adaptador]
```

Sem framework: `node:http` + `@blueprints/kernel` + `@blueprints/ai-sdk`.
O que vale não é a lib HTTP, é o **contrato** — envelope de erro, `request_id`, custo por
tenant e política de fallback explícita.

## Por que existe (e o que ele NÃO é)

Existe porque três coisas sempre acabam espalhadas por `try/catch` em cada projeto:

1. **Fallback**: quando o provider primário cai, quem decide o próximo? Com que critério?
2. **Custo**: quanto o tenant X gastou este mês, por task e por modelo?
3. **Credencial**: a chave do OpenRouter não pode morar no browser nem no app.

Não é orquestrador de agentes, não faz RAG, não treina modelo. Isso é `ai/rag-engine`,
`ai/fine-tuning-lab` e `ai/eval`. Aqui é transporte com política.

| Existe pronto?                    | Trade-off                                                                              |
| --------------------------------- | -------------------------------------------------------------------------------------- |
| LiteLLM, Portkey, OpenRouter BYOK | resolvem, mas você herda o modelo de dados deles                                       |
| este gateway                      | ~3.000 linhas de `src/`, 111 testes, custo/tenant e fallback **legíveis e auditáveis** |

## Endpoints

| Método | Rota             | Para quê                                                          |
| ------ | ---------------- | ----------------------------------------------------------------- |
| `POST` | `/v1/chat`       | chat (JSON) e streaming (SSE com `stream: true`)                  |
| `POST` | `/v1/embeddings` | embeddings (`input` string ou array), contabilizado no ledger     |
| `GET`  | `/v1/models`     | rotas disponíveis: `provider:model` + tasks + se está configurado |
| `GET`  | `/v1/usage`      | gasto do tenant no mês, por modelo, task e app                    |
| `GET`  | `/healthz`       | liveness (não toca em provider)                                   |
| `GET`  | `/readyz`        | readiness — 503 se nenhum provider configurado                    |

Toda resposta de erro usa o envelope do kernel:

```json
{
  "error": {
    "code": "quota_exceeded",
    "message": "Limite de uso de IA atingido para este período.",
    "request_id": "req_9f2c…",
    "retryable": false,
    "details": []
  },
  "meta": {
    "service": "ai-gateway",
    "version": "0.1.0",
    "at": "2026-11-30T12:00:00.000Z"
  }
}
```

## Rodando — custo zero por padrão (presets)

Três jeitos de ligar IA sem pagar por token. Escolha **um** preset no `.env`:

### 1. Ollama local (sem conta, sem chave, sem rede externa)

```bash
ollama pull qwen2.5:7b && ollama pull nomic-embed-text   # uma vez
cp .env.example .env
# no .env: PROVIDER_PRESET=ollama
npm run dev
```

Chat e embeddings rodam na sua máquina (`http://127.0.0.1:11434/v1`). Troque os
modelos com `OLLAMA_MODEL` / `OLLAMA_EMBEDDING_MODEL` / `OLLAMA_BASE_URL`.

### 2. OpenRouter free (chave gratuita, sem cartão)

Crie a chave em openrouter.ai/keys e:

```bash
# no .env:
# PROVIDER_PRESET=openrouter-free
# OPENROUTER_API_KEY=sk-or-...
npm run dev
```

As rotas apontam para o router `openrouter/free`, que escolhe um modelo `:free`
disponível (ids gratuitos rotacionam — fixar um id aqui apodreceria). Custo por
token é zero; o limite da conta gratuita é de taxa/cota diária (na data desta
escrita, ~20 req/min e 50 req/dia sem créditos comprados — confira em
openrouter.ai/docs). Embeddings não têm rota gratuita assumida: combine com
Ollama, `EMBEDDING_ROUTES` explícito ou `FAKE_EMBEDDINGS=1` (dev, ver abaixo).

### 3. BYOK — sua chave, seu endpoint

```bash
# no .env:
# PROVIDER_PRESET=byok
# BYOK_BASE_URL=https://api.exemplo.com/v1   # qualquer OpenAI-compatible
# BYOK_API_KEY=sk-...
# BYOK_MODEL=modelo-x
# BYOK_EMBEDDING_MODEL=embed-x               # opcional
npm run dev
```

**BYOK por tenant** (o cliente final traz a própria chave do provider, ex. a
oficina com a conta OpenRouter dela): campo `provider_keys` na chave de app em
`GATEWAY_KEYS` — `{"provider_keys":{"openrouter":"sk-or-..."}}`. Essa chave vence
a do operador só nas chamadas daquele tenant, mora só no env do gateway e nunca
aparece em log, erro ou resposta (testado).

Sem preset, o comportamento clássico continua: `OPENROUTER_API_KEY` e/ou
`LOCAL_BASE_URL` (vLLM/Ollama) com `DEFAULT_ROUTES`. `ROUTES`/`EMBEDDING_ROUTES`
explícitos sempre vencem preset e padrão.

```bash
cp .env.example .env
npm run dev                # node --watch src/server.ts (porta 8080; .env é carregado se existir)
```

```bash
curl -s localhost:8080/v1/chat \
  -H "authorization: Bearer dev_app_key_change_me_0001" \
  -H "content-type: application/json" \
  -d '{"model":"auto","task":"chat","messages":[{"role":"user","content":[{"type":"text","text":"oi"}]}]}'
```

Streaming é o mesmo request com `"stream": true`:

```
data: {"type":"delta","text":"ol"}
data: {"type":"delta","text":"á"}
data: {"type":"usage","usage":{"input_tokens":9,"output_tokens":3,"cost_usd":0.000021}}
data: {"type":"done","id":"chatcmpl_…","model":"deepseek/deepseek-chat-v3"}
data: [DONE]
```

`tool_calls` em streaming: os fragmentos do provider (`delta.tool_calls` com
`arguments` em pedaços de string JSON, possivelmente intercalados entre chamadas)
são montados pelo gateway e emitidos como evento do contrato do ai-sdk, já com
`arguments` objeto, antes de `usage`/`done`:

```
data: {"type":"tool_call","call":{"type":"tool_call","id":"call_1","name":"buscar_peca","arguments":{"placa":"ABC1D23"}}}
```

## Embeddings

```bash
curl -s localhost:8080/v1/embeddings \
  -H "authorization: Bearer dev_app_key_change_me_0001" \
  -H "content-type: application/json" \
  -d '{"model":"auto","input":["texto um","texto dois"]}'
# {"object":"list","data":[{"object":"embedding","index":0,"embedding":[...]}],
#  "model":"nomic-embed-text","provider":"ollama","usage":{...},"request_id":"req_..."}
```

`model: "auto"` usa a fila `EMBEDDING_ROUTES`/preset; `provider:model` fixa.
Scope `embeddings` ou `chat`. Retry, fallback, rate-limit, orçamento e ledger
valem igual ao chat (task padrão `embed` no summary). Provider sem `embed()` é
pulado; nenhum configurado = `502 upstream_error` no envelope, nunca vetor inventado.

`FAKE_EMBEDDINGS=1` registra um provider fake local determinístico (hash de
palavras, 384 dims, custo zero) como último recurso da fila — para dev/teste e
para o caminho gratuito funcionar offline. **Não é embedding semântico**: não
use para RAG de verdade.

## Roteamento

`model` aceita duas formas:

| Valor              | Comportamento                                                                      |
| ------------------ | ---------------------------------------------------------------------------------- |
| `"auto"`           | usa a fila da `task` (padrão `chat`); a ordem da fila **é** a política de fallback |
| `"provider:model"` | fixa um provider; sem fallback (você pediu aquele modelo)                          |

Ids de modelo já contêm barra (`anthropic/claude-3.5-sonnet`), por isso o separador é `:`.

```ts
// src/config.ts — a ordem é a política, não um detalhe
chat: [
  { provider: 'openrouter', model: 'deepseek/deepseek-chat-v3' },
  { provider: 'local',      model: 'qwen2.5:7b-instruct' },
],
```

### Quando o fallback acontece

| Erro                                     | Fallback? | Por quê                        |
| ---------------------------------------- | --------- | ------------------------------ |
| `rate_limited` (429)                     | sim       | o outro provider pode ter cota |
| `upstream_error` (5xx, credencial, rede) | sim       | é falha do outro lado          |
| `validation_failed` (422)                | não       | falharia igual em todos        |
| `bad_request` (400)                      | não       | é erro do cliente              |
| `quota_exceeded` (402)                   | não       | é nosso teto, não do provider  |

Em streaming o fallback acontece **antes do primeiro byte**. Depois do primeiro `delta` a
resposta já foi comprometida: emitimos `{"type":"error"}` e fechamos — nunca trocamos de
modelo no meio de uma frase.

### Retry com backoff (antes do fallback)

Falha transitória (`rate_limited`/`upstream_error`) repete **no mesmo provider**
até `RETRY_MAX_ATTEMPTS` (padrão 3), com backoff exponencial + jitter
(`RETRY_BASE_DELAY_MS`/`RETRY_MAX_DELAY_MS`; `retry-after` do provider manda,
com teto). Esgotou, aí sim o fallback troca de candidato. `bad_request` não
repete. Usage só é gravado do resultado que retornou — tentativa que falhou
nunca cobra o tenant, e stream que já entregou delta nunca repete.

## Orçamento por tenant

`GATEWAY_KEYS` define `budget_usd` por chave (**obrigatório** — ausente reprova no boot,
não vira teto infinito). O gateway soma o gasto do **mês corrente** (UTC) e responde
`402 quota_exceeded` **antes** de chamar o provider quando `gasto + reserva > teto`, onde a
reserva é o `budget.max_cost_usd` da requisição (0 se omitido). A reserva não é teto do
custo real: o provider pode cobrar mais, e o custo real entra no ledger do mesmo jeito.
`budget_usd: 0` desliga o teto (só dev).

O custo vem do provider (`usage.cost` no OpenRouter). O gateway **não** estima por tabela
própria: tabela de preço desatualizada mente com confiança.

### Ledger persistente

O padrão é SQLite em arquivo via `node:sqlite` (`LEDGER_PATH`, padrão
`data/usage-ledger.sqlite`, WAL + `synchronous=FULL`, sem dependência nova):
cada uso é um INSERT síncrono antes da resposta sair, e o gasto por tenant
**sobrevive a restart** (provado em teste fechando e reabrindo o arquivo, e com
gateway novo sobre o mesmo arquivo). `LEDGER_PATH=:memory:` volta ao volátil
(dev/teste). Limite honesto: um arquivo SQLite = **um processo escritor**;
réplicas do gateway pedem Postgres/Redis atrás da mesma interface `UsageLedger`.

### Rate-limit por tenant

Janela fixa configurável (`RATE_LIMIT_MAX_REQUESTS` por `RATE_LIMIT_WINDOW_MS`,
padrão 120/min por tenant; `0` desliga; override por chave com
`"rate_limit":{"max_requests":5,"window_ms":60000}` em `GATEWAY_KEYS`). Vale
para `/v1/chat` e `/v1/embeddings` na mesma janela, antes de ler o corpo.
Estourou: `429 rate_limited` no envelope do kernel, com `retry-after` e
`x-ratelimit-limit/remaining/reset`. Limites honestos: janela fixa permite até
2× na virada, e o contador é em memória por processo.

## Autenticação

Uma chave por aplicação, comparada por digest SHA-256 com `timingSafeEqual` (tempo
constante — não vaza prefixo). Cada chave carrega:

| Campo                  | Uso                                                                        |
| ---------------------- | -------------------------------------------------------------------------- |
| `app_id` / `tenant_id` | atribuição de custo e log                                                  |
| `scopes`               | `chat`, `embeddings`, `usage:read` — validados pelo kernel (`assertScope`) |
| `provider_keys`        | BYOK por tenant (opcional)                                                 |
| `rate_limit`           | override de rate-limit do tenant (opcional)                                |
| `budget_usd`           | teto mensal                                                                |
| `providers`            | allowlist opcional de providers                                            |

A chave do provider fica **só** no gateway. O cliente nunca vê `OPENROUTER_API_KEY`.

## Adicionar um provider

Implemente `ProviderAdapter` (`src/providers/types.ts`):

```ts
interface ProviderAdapter {
  readonly id: string;
  readonly supports_streaming: boolean;
  chat(request: ProviderRequest): Promise<ProviderChatResult>;
  stream(request: ProviderRequest): AsyncIterable<StreamEvent>;
  embed?(request: ProviderEmbeddingRequest): Promise<ProviderEmbeddingResult>; // opcional
}
```

Regra: **erros devem ser `AppError` do kernel**. Se o adaptador jogar `Error` genérico, o
fallback não sabe decidir e quebra. `openai-compatible.ts` já cobre OpenRouter, vLLM,
Ollama, LM Studio e Together — o que muda é `base_url`.

## Conversão de mensagens (perdas explícitas)

`toOpenAiMessages` não inventa dado. Áudio sem `transcript` e `file` **falham** com
`validation_failed` dizendo quem deve resolver: transcrição é `ai/channels`, extração de
texto é `ai/rag-engine`. Silenciar isso produz um modelo respondendo sobre um binário.

## Testes

```bash
npm test        # 111 testes, node:test puro
```

| Arquivo                   | Prova                                                                          |
| ------------------------- | ------------------------------------------------------------------------------ |
| `test/routing.test.ts`    | fila por task, `provider:model`, erro malformado, elegibilidade de fallback    |
| `test/validate.test.ts`   | agrega **todos** os erros, áudio com transcript, budget inválido               |
| `test/usage.test.ts`      | custo por tenant/mês, agregação por modelo/task/app, sem drift de float        |
| `test/provider.test.ts`   | mapeamento OpenAI, 429/401, SSE partido entre chunks, erro no meio do stream   |
| `test/app.test.ts`        | HTTP real: 401, 402 antes do provider, fallback, SSE, allowlist, 405, health   |
| `test/config.test.ts`     | boot: budget obrigatório, chave duplicada, base_url inválida reprova           |
| `test/http.test.ts`       | request_id seguro, Bearer case-insensitive, limite de corpo                    |
| `test/ledger.test.ts`     | SQLite sobrevive a restart, summary idêntico ao de memória                     |
| `test/rate-limit.test.ts` | janela, 429 no envelope, isolamento por tenant, chat+embeddings                |
| `test/retry.test.ts`      | backoff/jitter/retry-after, usage uma vez, sem retry após delta, SSE tool_call |
| `test/embeddings.test.ts` | fake determinístico, endpoint, fallback, BYOK no header, 502 honesto           |
| `test/presets.test.ts`    | presets ollama/openrouter-free/byok, boot fail-fast, BYOK sem vazamento        |

Os testes de `app.test.ts` sobem um servidor em porta efêmera e usam `fetch` de verdade —
não mockam o roteador.

## O que ainda falta (honesto)

- Métricas Prometheus/OTel (`/metrics`) e tracing.
- Ledger e rate-limit multi-processo (Postgres/Redis atrás das interfaces atuais);
  hoje SQLite + contador em memória servem **um** processo do gateway.
- `tool_call` em streaming é emitido **montado** (contrato atual do ai-sdk não tem
  delta parcial de arguments); quem precisa token a token da chamada espera um ADR.
- Embeddings gratuitos de verdade dependem de Ollama local; o fake é só dev/teste e
  o preset OpenRouter free não inventa rota de embedding.
- Rotação de chave de app sem restart e revogação (hoje: editar env e reiniciar).
