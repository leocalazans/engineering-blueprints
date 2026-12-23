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

| Existe pronto? | Trade-off |
|---|---|
| LiteLLM, Portkey, OpenRouter BYOK | resolvem, mas você herda o modelo de dados deles |
| este gateway | ~1.870 linhas, 77 testes, custo/tenant e fallback **legíveis e auditáveis** |

## Endpoints

| Método | Rota | Para quê |
|---|---|---|
| `POST` | `/v1/chat` | chat (JSON) e streaming (SSE com `stream: true`) |
| `GET` | `/v1/models` | rotas disponíveis: `provider:model` + tasks + se está configurado |
| `GET` | `/v1/usage` | gasto do tenant no mês, por modelo, task e app |
| `GET` | `/healthz` | liveness (não toca em provider) |
| `GET` | `/readyz` | readiness — 503 se nenhum provider configurado |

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
  "meta": { "service": "ai-gateway", "version": "0.1.0", "at": "2026-11-30T12:00:00.000Z" }
}
```

## Rodando

```bash
cp .env.example .env       # configure OPENROUTER_API_KEY ou LOCAL_BASE_URL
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

## Roteamento

`model` aceita duas formas:

| Valor | Comportamento |
|---|---|
| `"auto"` | usa a fila da `task` (padrão `chat`); a ordem da fila **é** a política de fallback |
| `"provider:model"` | fixa um provider; sem fallback (você pediu aquele modelo) |

Ids de modelo já contêm barra (`anthropic/claude-3.5-sonnet`), por isso o separador é `:`.

```ts
// src/config.ts — a ordem é a política, não um detalhe
chat: [
  { provider: 'openrouter', model: 'deepseek/deepseek-chat-v3' },
  { provider: 'local',      model: 'qwen2.5:7b-instruct' },
],
```

### Quando o fallback acontece

| Erro | Fallback? | Por quê |
|---|---|---|
| `rate_limited` (429) | sim | o outro provider pode ter cota |
| `upstream_error` (5xx, credencial, rede) | sim | é falha do outro lado |
| `validation_failed` (422) | não | falharia igual em todos |
| `bad_request` (400) | não | é erro do cliente |
| `quota_exceeded` (402) | não | é nosso teto, não do provider |

Em streaming o fallback acontece **antes do primeiro byte**. Depois do primeiro `delta` a
resposta já foi comprometida: emitimos `{"type":"error"}` e fechamos — nunca trocamos de
modelo no meio de uma frase.

## Orçamento por tenant

`GATEWAY_KEYS` define `budget_usd` por chave (**obrigatório** — ausente reprova no boot,
não vira teto infinito). O gateway soma o gasto do **mês corrente** (UTC) e responde
`402 quota_exceeded` **antes** de chamar o provider quando `gasto + reserva > teto`, onde a
reserva é o `budget.max_cost_usd` da requisição (0 se omitido). A reserva não é teto do
custo real: o provider pode cobrar mais, e o custo real entra no ledger do mesmo jeito.
`budget_usd: 0` desliga o teto (só dev).

O custo vem do provider (`usage.cost` no OpenRouter). O gateway **não** estima por tabela
própria: tabela de preço desatualizada mente com confiança.

> Implementação atual do ledger é em memória (`src/usage.ts`). A interface `UsageLedger` é
> o contrato; trocar por Postgres/Redis não muda `app.ts` nem os testes de comportamento.

## Autenticação

Uma chave por aplicação, comparada por digest SHA-256 com `timingSafeEqual` (tempo
constante — não vaza prefixo). Cada chave carrega:

| Campo | Uso |
|---|---|
| `app_id` / `tenant_id` | atribuição de custo e log |
| `scopes` | `chat`, `usage:read` — validados pelo kernel (`assertScope`) |
| `budget_usd` | teto mensal |
| `providers` | allowlist opcional de providers |

A chave do provider fica **só** no gateway. O cliente nunca vê `OPENROUTER_API_KEY`.

## Adicionar um provider

Implemente `ProviderAdapter` (`src/providers/types.ts`):

```ts
interface ProviderAdapter {
  readonly id: string;
  readonly supports_streaming: boolean;
  chat(request: ProviderRequest): Promise<ProviderChatResult>;
  stream(request: ProviderRequest): AsyncIterable<StreamEvent>;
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
npm test        # 77 testes, node:test puro
```

| Arquivo | Prova |
|---|---|
| `test/routing.test.ts` | fila por task, `provider:model`, erro malformado, elegibilidade de fallback |
| `test/validate.test.ts` | agrega **todos** os erros, áudio com transcript, budget inválido |
| `test/usage.test.ts` | custo por tenant/mês, agregação por modelo/task/app, sem drift de float |
| `test/provider.test.ts` | mapeamento OpenAI, 429/401, SSE partido entre chunks, erro no meio do stream |
| `test/app.test.ts` | HTTP real: 401, 402 antes do provider, fallback, SSE, allowlist, 405, health |
| `test/config.test.ts` | boot: budget obrigatório, chave duplicada, base_url inválida reprova |
| `test/http.test.ts` | request_id seguro, Bearer case-insensitive, limite de corpo |

Os testes de `app.test.ts` sobem um servidor em porta efêmera e usam `fetch` de verdade —
não mockam o roteador.

## O que ainda falta (honesto)

- `POST /v1/embeddings` — hoje o `rag-engine` fala direto com o provider de embedding.
- Ledger persistente + métricas Prometheus/OTel (`/metrics`).
- Rate limit por chave (o teto de custo não impede rajada).
- Retry com backoff no mesmo provider antes de trocar (hoje: uma tentativa por candidato).
- Montagem de `tool_calls` em streaming (hoje o stream só entrega texto; fora do stream,
  `tool_calls` já viram parts canônicas `tool_call`).
