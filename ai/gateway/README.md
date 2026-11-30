# ai/gateway

> **Status: 📐** — contrato e comportamento definidos em [ADR-0002](../../docs/adr/0002-ai-gateway-agnostico-de-provider.md).
> O cliente já é real: [`packages/ai-sdk`](../../packages/ai-sdk).

## Responsabilidade

Ponto único entre aplicação e modelos. Faz roteamento, fallback, orçamento, medição de custo
e aplicação de política. Não faz RAG nem orquestração de agente.

## Contrato

```
POST /v1/chat          (JSON ou SSE com stream: true)
POST /v1/embeddings    (indexação e busca — provider separado do chat)
GET  /v1/models        (catálogo com preço, contexto, capacidades)
GET  /healthz /readyz
```

Corpo e resposta: `packages/ai-sdk/src/types.ts`. Erro: envelope do kernel. Sem exceções.

## Comportamento esperado

| Capacidade | Regra |
|---|---|
| Roteamento | `model: "auto"` + `task` → tabela `task → [modelos por ordem]` |
| Fallback | por modelo e por provider, em erro `5xx`/timeout/`429` |
| Budget | `max_cost_usd` por request; se exceder, `rate_limited` antes de chamar |
| Retry | só em idempotente, com backoff; streaming **não** re-tenta após primeiro delta |
| Custo | lido de `usage` do provider; nunca estimado por tabela própria |
| Privacidade | provider allowlist por tenant; `data_retention: none` quando exigido |
| Observabilidade | span por tentativa, com provider, modelo, tokens, custo, latency |

## Tabela de roteamento (exemplo)

```yaml
tasks:
  chat:      [fast-cheap, strong-reasoning]
  summarize: [strong-reasoning, fast-cheap]
  extract:   [fast-cheap]           # structured output obrigatório
  embed:     [local-bge-m3]         # NUNCA pelo chat provider
```

## Anti-padrões que este módulo existe para evitar

- Chave de provider no front ou em 5 serviços.
- `try/catch` de retry espalhado na aplicação.
- Estimativa de custo por "tokens × preço" (o provider sabe o número real).
- Streaming com fallback silencioso: o usuário recebe texto duplicado.

## O que falta para `✅`

- [ ] Serviço (Fastify) com `/v1/chat` streaming + `/v1/embeddings`
- [ ] Adaptador `openrouter` + `openai-compatible` (vLLM/Ollama)
- [ ] Orçamento por chave de app e por tenant
- [ ] Teste de contrato contra o `ai-sdk`
- [ ] Trace + custo agregado (ver [`ai/eval`](../eval))
