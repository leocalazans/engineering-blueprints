# AI Engineering

A camada que separa "chamar uma API de modelo" de **engenharia de IA**.

Quatro problemas diferentes, quatro módulos — misturá-los é a origem da maior parte do
retrabalho em projetos de IA:

| Módulo | Resolve | Não confundir com |
|---|---|---|
| [`gateway`](./gateway) | roteamento, fallback, custo, política | orquestração de agentes |
| [`rag-engine`](./rag-engine) | conhecimento externo recuperável | fine-tuning |
| [`fine-tuning-lab`](./fine-tuning-lab) | comportamento especializado | prompt engineering |
| [`channels`](./channels) | multicanal (WhatsApp/Web/voz) | multi-provider |
| [`eval`](./eval) | medir qualidade | "testei na mão e pareceu bom" |

**Status honesto:**

| Módulo | Status | O que existe de verdade |
|---|---|---|
| `gateway` | ✅ | Código + testes: `/v1/chat` com SSE, fallback entre providers, orçamento por tenant, `GET /v1/models`, `GET /v1/usage`, health. Ledger de uso ainda em memória |
| `rag-engine` | 📐 | Só README (pipeline e regras). Sem ingestão, índice ou busca |
| `channels` | 📐 | Só README + o tipo `CanonicalMessage` em `packages/ai-sdk`. Nenhum adaptador (WhatsApp/Telegram/Web) |
| `eval` | 📐 | README + `datasets/example.jsonl` (5 casos de exemplo). Sem runner, sem juiz, sem gate no CI |
| `fine-tuning-lab` | 📐 | Só README (pipeline e regras). Sem script de dataset, treino ou serving |

```
app → ai-sdk → gateway ─┬─ openrouter ── providers
                        ├─ openai-compatible (vLLM local / modelo tunado)
                        └─ embeddings (provider próprio, indexado)
                                   │
                                rag-engine ── pgvector / qdrant
```

## Regras da camada

1. **Nenhum app conhece provider.** Só `/v1` do gateway.
2. **Embedding é decisão de índice**, não de request: trocar modelo de embedding exige
   reindexação. Por isso o `rag-engine` tem provider próprio, separado do chat.
3. **Fine-tuning não acontece no gateway.** Treina fora, serve em endpoint OpenAI-compatible,
   registra no gateway.
4. **Toda chamada tem `tenant_id` e `task`.** Sem isso, custo e qualidade são anedota.
5. **Eval roda no CI** *(regra-alvo, ainda não implementada — ver `eval` 📐 acima)*. Dataset dourado em JSONL, score mínimo versionado.
6. **Prompt injection é dado, não instrução.** Conteúdo recuperado nunca entra no system prompt
   como comando.

## RAG × fine-tuning × prompt (a distinção que economiza meses)

| Precisa… | Use | Por quê |
|---|---|---|
| conhecimento novo, mutável, citável | RAG | atualiza sem treinar; rastreável |
| formato/estilo/tom consistente | fine-tuning (ou prompt) | é comportamento, não conhecimento |
| tarefa simples e estável | prompt + few-shot | mais barato, mais rápido de iterar |
| reduzir custo/latência com modelo menor | fine-tuning (destilação) | troca capacidade por especialização |

Ordem de tentativa: **prompt → RAG → fine-tuning**. Quase sempre a terceira etapa é prematura.
