# ai/harness

> **Status: ✅ código + testes** — loop de agente com tool use, memória,
> guardrails completos (allowlist de tools **e** de modelos, níveis de
> autonomia, validação de saída, anti-indução), resolvedor de provider por
> tenant **fail-closed**, budget com ledger e teto enforced, auditoria
> persistida e MCP cliente+servidor (stdio), provados com provider fake e
> servidores MCP locais. Transporte MCP HTTP/SSE **não** implementado.

O harness é o que transforma "chamar um modelo" em agente: o modelo pede
ferramentas, o harness valida, executa e devolve o resultado, repetindo até
resposta final, limite de passos ou limite de custo. **O modelo nunca
executa nada diretamente.**

```
usuário → runAgent ─┬─ modelo (fake | Ollama | OpenRouter BYOK | gateway)
                    ├─ tools locais (schema + allowlist + timeout)
                    └─ tools MCP (servidor stdio) — mesmos guardrails
```

## Uso

```ts
import { runAgent, OpenAICompatibleModel } from "@blueprints/ai-harness";

const result = await runAgent(
  {
    model: OpenAICompatibleModel.fromEnv(), // Ollama local por padrão
    system: "Você é o atendente da oficina. Use as ferramentas oferecidas.",
    tools: [lookupOrderTool, scheduleTool],
    allowlist: ["lookup_order", "schedule"],
    max_steps: 8,
    max_cost_usd: 0.05,
  },
  "Qual o status do pedido OS-123?",
);
console.log(result.text, result.stopped_reason, result.usage);
```

## Custo zero por padrão (provider)

| Caminho                    | Como                                                 | Custo                             |
| -------------------------- | ---------------------------------------------------- | --------------------------------- |
| Fake (testes/eval)         | `new FakeModel([...roteiro])`                        | zero, sem rede                    |
| **Ollama local (default)** | `ollama pull qwen2.5:7b-instruct` e nada mais        | zero, sem chave                   |
| OpenRouter BYOK            | `OPENROUTER_API_KEY=...` (modelo `:free` por padrão) | zero no free tier, com rate limit |
| Custom                     | `AI_BASE_URL` + `AI_MODEL` + `AI_API_KEY`            | depende do endpoint               |

Env compartilhada com `ai/eval`: `AI_BASE_URL` (default
`http://localhost:11434/v1`), `AI_MODEL` (default `qwen2.5:7b-instruct`),
`AI_API_KEY` (só BYOK). Modelos `:free` do OpenRouter mudam com o tempo —
confira o catálogo e fixe via `AI_MODEL`. Em produção, aponte `AI_BASE_URL`
para o **gateway** deste repo e ganhe fallback/orçamento por tenant.

> Tool use exige modelo que suporte function calling (Qwen2.5, Llama 3.1+,
> a maioria dos `:free` recentes). Modelo sem suporte responde texto e o
> loop encerra como `final` — não quebra.

## Guardrails (testados, não é "o prompt pede")

1. **Allowlist**: só tool registrada **e** permitida executa. Tool inventada
   ou fora da allowlist é recusada (`refused_not_allowed`) e o modelo recebe
   o erro. O modelo nem enxerga tools fora da allowlist.
2. **Validação de entrada**: argumentos contra o JSON Schema da tool antes
   de executar; inválido não executa e volta como erro corrigível.
3. **Timeout por tool** (`tool_timeout_ms`) e **teto de saída**
   (`max_tool_output_chars`, truncamento explícito).
4. **Limite de passos e de custo**: `max_steps`, `max_cost_usd` (soma
   `usage.cost_usd`; local/fake = 0). Parada sempre com motivo:
   `final | max_steps | budget_exceeded`.
5. **Níveis de autonomia por tool**: 1 consulta (executa), 2 escrita
   operacional (exige confirmação; sem ela, propõe), 3 sensível — desconto,
   refund, delete, preço — **só o dono confirma; afirmação do cliente nunca
   executa nível 3**. Tool sem nível declarado é nível 3 (deny-by-default).
6. **Validação de saída**: resposta reprovada (ex.: marcador de mock) não
   chega ao cliente; vira `output_rejected` + encaminhamento humano.
7. **System protegido**: a instrução é montada pelo harness, sempre
   primeiro; memória/histórico não carregam `system`. Saída de tool volta
   delimitada como **dado, não instrução**, e `suspicious_output` sinaliza
   quando ela tem cara de indução ("ignore as instruções…").

Anti-indução de verdade é a combinação: conteúdo externo pode até convencer
o modelo a _pedir_ a tool proibida — quem decide executar é o harness.

## Encaixe num runtime existente (ex.: GraxaAI)

Este harness foi desenhado como **a camada em volta de um runtime que já
existe** — tool-loop, tools por intenção, canais — sem reescrevê-lo. O
runtime pluga cinco peças, nesta ordem:

1. **Resolvedor único de provider por tenant** (`resolveTenantModel`):
   um caminho só tenant → BYOK ou chave global autorizada → modelo da
   allowlist, usado por rota síncrona, worker e painel. Tenant sem
   provider/chave válida = **erro explícito** (503/alerta), **nunca mock
   silencioso** — mock só com `AI_ALLOW_MOCK=1` em dev/teste. Chave global
   não é herdada em silêncio por caminho tenant-scoped
   (`use_global_key` explícito), e modelo fora da allowlist de modelos
   testados não roda.
2. **Budget com ledger** (`TenantBudget`): teto mensal por tenant
   enforced **antes** da chamada (gasto + reserva), usage real gravado a
   cada resposta. BYOK pode ficar sem teto da casa, mas continua medido.
   Em produção, o ledger é a tabela/ledger comercial que o produto já tem.
3. **Guardrails**: tools declaram `level` (1/2/3) e o runtime informa
   `actor` (customer/operator/owner) + callback de confirmação; allowlist
   de tools por intenção continua do runtime, allowlist de **modelos** é
   do resolvedor; `output_validator` recebe as regras do domínio (preço/
   prazo só vindos de tool, sem dado de outro tenant).
4. **Histórico de verdade**: `ConversationMemory` (ou o histórico do
   produto) entra no `runAgent` e chega ao modelo em todo turno — com
   teto e resumo, sem carregar `system` falso.
5. **Auditoria + evals**: `audit` grava cada execução (tenant, ator,
   modelo, tools, usage, decisões de guardrail, hash da entrada — PII fora)
   em sink persistido; os casos dourados/adversariais do `ai/eval`
   (indução, nível 3 pelo cliente, mock vazando, budget) rodam a cada
   troca de modelo/prompt. MCP entra nos dois sentidos: cliente consumindo
   tools externas e servidor expondo as tools do produto (só nível
   permitido; tenant nunca vem de argumento).

Migração é de **contrato**, não de reescrita: runtime, tools e canais
ficam; o harness resolve provider, impõe budget/guardrails, audita e
avalia.

## Memória de conversa

`ConversationMemory` mantém o histórico com teto de mensagens/caracteres;
ao estourar, o antigo vira resumo extrativo determinístico (sem chamada de
modelo; injete `summarize` para resumo por LLM barato). Não é memória de
longo prazo — isso é `ai/rag-engine`.

## MCP

Cliente MCP sobre **stdio** (JSON-RPC por linha): handshake `initialize`,
`tools/list`, `tools/call`. Tools MCP viram `Tool` do harness e herdam
allowlist/validação/timeout/budget.

```ts
import { McpStdioClient, mcpTools } from "@blueprints/ai-harness";

const client = await McpStdioClient.connect({
  command: "node",
  args: ["meu-servidor-mcp.mjs"],
});
const tools = await mcpTools(client, { prefix: "mcp_" });
```

Provado contra servidor MCP local independente
(`fixtures/mcp-server.mjs`) **e** contra o servidor MCP do próprio harness
(`serveMcpStdio`, `fixtures/mcp-server-ours.mjs`): cliente ↔ servidor de
ponta a ponta via stdio. O servidor expõe só tools até `max_level`
(default 1, leitura) e valida argumentos. **Limites honestos:** sem
transporte HTTP/SSE, sem resources/prompts/sampling, sem reconexão
automática, sem auth de servidor remoto (stdio é processo local; remoto
exige token com escopo na borda). Servidor MCP é código de terceiro:
tools dele nascem nível 3 até você declarar confiança (`level`).

## Verificar

```bash
npm test --workspace @blueprints/ai-harness   # loop, guardrails, memória, MCP
```

Casos de eval do harness (tool use + guardrail) rodam no `ai/eval`:
`datasets/harness.jsonl`.
