# ai/fine-tuning-lab

> **Status: ✅ pipeline de dataset executável + testes; treino é receita
> documentada, não executada aqui.** Não há GPU no CI e fingir treino local
> seria mentira: o que roda em qualquer máquina (validar/limpar/PII/dedup/
> split/hash) está provado; o QLoRA roda fora (Colab/Kaggle/GPU) seguindo
> [`docs/qlora.md`](./docs/qlora.md), e o modelo volta como endpoint
> OpenAI-compatible (Ollama/vLLM) que gateway/harness/eval consomem.

## Responsabilidade

Especializar **comportamento** — formato, tom, tarefa estreita, destilação.
Não é base de conhecimento (isso é RAG).

## Pipeline de dataset (provado)

```bash
cd ai/fine-tuning-lab
node src/cli.ts examples/sample.jsonl ./out --validation 0.1
# out/train.jsonl  out/validation.jsonl  out/report.json
```

Entrada JSONL `{"messages":[{role,content}...], "source":"origem"}`.
A pipeline:

1. **Valida** formato (user + assistant final, roles, teto de tamanho),
   com linha do problema no relatório.
2. **Limpa** whitespace/quebras.
3. **Barra PII** — email, CPF, CNPJ, telefone BR, cartão, chave de API:
   exemplo descartado por padrão (`pii_policy: 'flag'` só reporta).
   Anonimizar depois do treino é irreversível; antes é barato.
4. **Deduplica** exato sobre conteúdo normalizado.
5. **Split treino/validação por origem** (`source`): a origem inteira vai
   para um lado só — split aleatório vaza quase-idênticos e infla a
   métrica. Origem única cai para split por exemplo e o relatório
   **declara** o fallback.
6. **Versiona por hash** sha256 do dataset limpo (`report.json`) — nunca
   "final_v2_ok.jsonl".

Determinístico: mesma entrada + mesma seed = mesmo split e mesmo hash.

## Treino QLoRA (receita, custo zero onde dá)

Resumo — detalhe, hiperparâmetros e esqueleto Unsloth em
[`docs/qlora.md`](./docs/qlora.md):

| Etapa           | Onde                                                                    | Custo             |
| --------------- | ----------------------------------------------------------------------- | ----------------- |
| Dataset         | aqui (pipeline acima)                                                   | zero              |
| Baseline        | `ai/eval` contra o modelo base (Ollama/OpenRouter free)                 | zero              |
| Treino QLoRA 3B | Colab/Kaggle free (T4) ou GPU local ≥ 8 GB                              | zero no free tier |
| Eval pós-treino | mesmo `ai/eval`, mesmo dataset                                          | zero              |
| Serving         | Ollama (GGUF) local ou vLLM                                             | zero local        |
| Consumo         | `AI_BASE_URL`/`AI_MODEL` no harness/eval ou provider `local` no gateway | —                 |

## Regras

1. **Baseline primeiro.** Sem número do modelo base, "melhorou" é opinião.
2. **Um experimento, uma variável.**
3. **Dataset versionado por hash.**
4. **PII fora antes de treinar.**
5. **Licença do modelo base** verificada (uso comercial?).

## Registro de modelo (exemplo de formato)

```yaml
name: atendente-oficina-lora-v1
base: Qwen/Qwen2.5-3B-Instruct
dataset: sha256:<hash do report.json> # N exemplos, M origens
method: qlora # r=16, alpha=32, lr=1e-4, 2 epochs
metrics: { eval_base: 0.62, eval_tuned: 0.81 } # mesmo ai/eval, mesmo dataset
serving: ollama://localhost:11434/v1 # AI_MODEL=atendente-oficina-lora-v1
```

## Quando NÃO usar

- Menos de ~300 exemplos de qualidade: prompt + few-shot vence.
- Problema é conhecimento desatualizado: RAG vence.
- Sem eval: você não saberá se piorou.

## Verificar

```bash
npm test --workspace @blueprints/ai-fine-tuning-lab
node src/cli.ts examples/sample.jsonl /tmp/ft-out && cat /tmp/ft-out/report.json
```
