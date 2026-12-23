# AI Engineering

A camada que separa "chamar uma API de modelo" de **engenharia de IA**.

Quatro problemas diferentes, quatro módulos — misturá-los é a origem da maior parte do
retrabalho em projetos de IA:

| Módulo                                 | Resolve                                            | Não confundir com             |
| -------------------------------------- | -------------------------------------------------- | ----------------------------- |
| [`gateway`](./gateway)                 | roteamento, fallback, custo, política              | orquestração de agentes       |
| [`rag-engine`](./rag-engine)           | conhecimento externo recuperável                   | fine-tuning                   |
| [`fine-tuning-lab`](./fine-tuning-lab) | comportamento especializado                        | prompt engineering            |
| [`channels`](./channels)               | multicanal (WhatsApp/Web/voz)                      | multi-provider                |
| [`eval`](./eval)                       | medir qualidade                                    | "testei na mão e pareceu bom" |
| [`harness`](./harness)                 | loop de agente: tool use, memória, guardrails, MCP | gateway (transporte)          |

**Status honesto:**

| Módulo            | Status | O que existe de verdade                                                                                                                                                                                                                                 |
| ----------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gateway`         | ✅     | Código + testes: `/v1/chat` com SSE, fallback entre providers, orçamento por tenant, `GET /v1/models`, `GET /v1/usage`, health. Ledger de uso ainda em memória                                                                                          |
| `harness`         | ✅     | Loop com tool use, resolvedor por tenant fail-closed (mock nunca silencioso), budget com ledger enforced, autonomia 1/2/3, allowlist de modelos, validação de saída, auditoria persistida, memória, MCP cliente+servidor stdio. Sem transporte MCP HTTP |
| `rag-engine`      | ✅     | Chunking, embedding hash local (Ollama/BYOK via env), busca híbrida em memória, tenant isolation, citações. pgvector é schema opcional não executado; sem rerank                                                                                        |
| `channels`        | ✅     | Webhook HTTP + WhatsApp-like (formato Meta) com HMAC, dedup, identidade e handler provado com transporte fake. Graph API real não exercitada; sem Telegram/voz                                                                                          |
| `eval`            | ✅     | Runner com scorers determinísticos, gate por score, relatório Markdown e casos de harness. Sem juiz LLM; dataset ainda de exemplo (5+8, com adversariais)                                                                                               |
| `fine-tuning-lab` | ✅/📐  | Pipeline de dataset executável (validação/PII/dedup/split/hash). Treino QLoRA é receita documentada p/ Colab/GPU, não executado aqui                                                                                                                    |

```
app → channels → harness ─┬─ gateway ─┬─ openrouter (BYOK, :free existe)
                          │           └─ openai-compatible (Ollama/vLLM/tunado)
                          ├─ tools locais + MCP (allowlist)
                          └─ rag-engine (embeddings próprios; memória ou pgvector)
eval mede harness/modelo/RAG · fine-tuning-lab especializa e devolve endpoint
```

## Custo zero por padrão

Toda a camada roda sem chave paga: provider **fake** determinístico em
teste/eval, **Ollama local** como default de modelo/embedding, e
**OpenRouter BYOK** (modelos `:free`) como opção. Convenção de env:
`AI_BASE_URL`/`AI_MODEL`/`AI_API_KEY` (chat/harness/eval) e
`EMBED_BASE_URL`/`EMBED_MODEL`/`EMBED_API_KEY` (embeddings). Detalhe em
cada README. Chave paga nunca é pré-requisito para provar comportamento.

## Regras da camada

1. **Nenhum app conhece provider.** Só `/v1` do gateway.
2. **Embedding é decisão de índice**, não de request: trocar modelo de embedding exige
   reindexação. Por isso o `rag-engine` tem provider próprio, separado do chat.
3. **Fine-tuning não acontece no gateway.** Treina fora, serve em endpoint OpenAI-compatible,
   registra no gateway.
4. **Toda chamada tem `tenant_id` e `task`.** Sem isso, custo e qualidade são anedota.
5. **Eval roda no CI** com gate por score mínimo (exit ≠ 0 abaixo do gate). Dataset dourado em JSONL, provider fake por padrão (custo zero).
6. **Prompt injection é dado, não instrução.** Conteúdo recuperado nunca entra no system prompt
   como comando.

## RAG × fine-tuning × prompt (a distinção que economiza meses)

| Precisa…                                | Use                      | Por quê                             |
| --------------------------------------- | ------------------------ | ----------------------------------- |
| conhecimento novo, mutável, citável     | RAG                      | atualiza sem treinar; rastreável    |
| formato/estilo/tom consistente          | fine-tuning (ou prompt)  | é comportamento, não conhecimento   |
| tarefa simples e estável                | prompt + few-shot        | mais barato, mais rápido de iterar  |
| reduzir custo/latência com modelo menor | fine-tuning (destilação) | troca capacidade por especialização |

Ordem de tentativa: **prompt → RAG → fine-tuning**. Quase sempre a terceira etapa é prematura.
