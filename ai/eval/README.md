# ai/eval

> **Status: ✅ runner + testes** — dataset JSONL, scorers determinísticos,
> relatório Markdown, gate por score mínimo e casos de harness (tool use/
> guardrail) rodando no mesmo runner. Juiz LLM **não** implementado (é
> scorer adicional futuro, nunca o único sinal).

## Responsabilidade

Transformar "parece bom" em número. Toda mudança de prompt, modelo,
chunking ou índice passa por aqui antes do merge.

## Rodar (custo zero por padrão)

```bash
cd ai/eval
node src/cli.ts datasets/example.jsonl datasets/harness.jsonl
# provider fake determinístico, gate 1.0 — se cair, o runner regrediu
```

Contra modelo real, sem chave paga:

```bash
# Ollama local
AI_BASE_URL=http://localhost:11434/v1 AI_MODEL=qwen2.5:7b-instruct \
  node src/cli.ts datasets/example.jsonl --provider openai --min-score 0.6

# OpenRouter BYOK (modelo :free por padrão quando só a chave existe)
OPENROUTER_API_KEY=... node src/cli.ts datasets/example.jsonl --provider openai

# relatório em arquivo (para colar no PR)
node src/cli.ts datasets/example.jsonl --report relatorio.md
```

Env: `AI_BASE_URL` / `AI_MODEL` / `AI_API_KEY` (mesma convenção do
harness). Exit code ≠ 0 quando o score fica abaixo do gate — é assim que
entra no CI. O fake **não** finge ser um LLM bom: ele prova o runner.
Fake verde + modelo real vermelho = o eval fazendo o trabalho dele.

## Formato do dataset (JSONL)

```jsonl
{"id":"rag-001","task":"chat","input":"Qual o prazo de devolução do plano Pro?","expected":{"must_contain":["30 dias"],"must_cite":["politica-devolucao.md"],"must_not_contain":["plano Starter"]},"tags":["rag","billing"]}
{"id":"ext-001","task":"extract","input":"Fatura de 1.290,00 BRL...","expected":{"fields":{"total":1290.0,"currency":"BRL"}},"tags":["structured"]}
```

Scorers: `must_contain`, `must_not_contain`, `must_cite`, `fields`
(exact-match por campo). Comparação sem acento/caixa.

**Casos de harness** (`datasets/harness.jsonl`): o caso traz
`harness.script` (modelo roteirizado) + `allowlist`, roda no
`ai/harness` de verdade e confere `expected.tool_calls` /
`expected.refused_tools` — é onde guardrail anti-indução vira número.

## Relatório

Score total e por tarefa, custo somado (US$), latência p50 e tabela
caso a caso com a falha exata. Custo entra no eval: resposta perfeita por
10× o custo é regressão.

## Regras

1. **Dataset dourado versionado**; mudar caso exige justificativa no PR.
2. **Gate no CI**: score abaixo do mínimo quebra o build (exit ≠ 0).
3. **Comparação A/B no mesmo dataset** e mesmo provider/configuração.
4. **PII fora do dataset.**
5. Dataset atual é de exemplo (5 + 8 casos, incluindo adversariais de indução/nível 3/mock/budget). Crescer para casos reais do
   produto é o trabalho contínuo — o runner já suporta.

## Verificar

```bash
npm test --workspace @blueprints/ai-eval
npm run eval --workspace @blueprints/ai-eval
```
