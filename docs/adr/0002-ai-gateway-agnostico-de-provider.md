# ADR-0002: AI Gateway agnóstico de provider

- **Status:** accepted
- **Data:** 2026-11-30
- **Decisores:** mantenedor do ecossistema
- **Substitui / é substituído por:** —

## Contexto

A aplicação precisa falar com modelos. Existem três caminhos óbvios:

1. chamar o SDK do provider direto do app (OpenAI/Anthropic/OpenRouter);
2. usar um agregador SaaS de LLM com SDK próprio;
3. ter um gateway próprio, interno, com contrato estável.

O primeiro acopla o app a um fornecedor e espalha `api_key` por N serviços. O segundo troca
um lock-in por outro (e coloca dados de tenant em um terceiro). Também é fato técnica que
**OpenRouter roteia inferência, não treina modelos** e não é a base natural de embeddings
para RAG — cada um desses é um adaptador, não o centro.

## Decisão

Toda aplicação fala com um **AI Gateway** próprio em `/v1/chat` (e `/v1/embeddings`),
consumido via `@blueprints/ai-sdk`. O gateway:

- expõe **um** contrato (`ChatRequest`/`ChatResponse`/`StreamEvent`, ver `packages/ai-sdk`);
- tem adaptadores por provider (`openrouter`, `openai-compatible`, `vllm-local`);
- delega roteamento (`model: "auto"` + `task`) e fallback;
- mede custo **real** por requisição (não estimado) e agrega por `tenant_id`/`app`;
- responde erro no envelope do kernel;
- mantém a chave do provider **somente no servidor**.

Fine-tuning não entra no gateway: treina-se fora (PEFT/Unsloth) e o resultado é servido em
endpoint **OpenAI-compatible** (vLLM/Ollama), registrado como mais um provider. Isso fecha o
ciclo sem inventar protocolo.

## Alternativas consideradas

| Alternativa                                          | Prós               | Contras                                                         | Por que não                                       |
| ---------------------------------------------------- | ------------------ | --------------------------------------------------------------- | ------------------------------------------------- |
| SDK do provider direto no app                        | menos código       | lock-in, chave no app, sem custo por tenant                     | não escala para multicanal                        |
| OpenRouter como "o gateway"                          | rápido de integrar | não é dono do contrato; sem controle de budget/política própria | acopla a um fornecedor específico                 |
| Framework de orquestração (LangChain etc.) no núcleo | features prontas   | peso, abstração vazada, difícil de testar                       | entra como opção **acima** do gateway, não dentro |

## Consequências

**Positivas**

- Trocar de provider = mudar config do gateway.
- Custo e latência por tenant/app/task são dados, não estimativas.
- Prompt, política e guardrails ficam em um ponto auditável.

**Negativas / custo aceito**

- Um hop de rede a mais (~5–15 ms interno).
- O gateway é um serviço a operar: precisa de health, rate limit e próprio deploy.
- Streaming SSE atravessa duas camadas; erro no meio do stream precisa ser evento `error`,
  não status HTTP (por isso `StreamEvent` inclui `error`).

**Riscos e mitigação**

- _Gateway virar gargalo_: é stateless e horizontal; budget e rate limit por chave.
- _Contrato genérico demais_: teste de contrato em `packages/ai-sdk/test` roda no CI.

## Como saberemos que erramos

- p95 de overhead do gateway > 50 ms consistentemente.
- Mais de 30% das requisições precisando de `metadata` específica de um provider → o contrato
  não cobre o caso de uso.

## Quando NÃO usar

- Protótipo de um único serviço, um único provider, uma única chave: um SDK direto resolve,
  e o gateway é custo sem retorno.
- Quando o requisito é rodar **dentro** do ambiente do cliente com compliance rígido e sem
  serviço extra: use o adaptador in-process (`vllm-local`), mantendo o mesmo contrato.
