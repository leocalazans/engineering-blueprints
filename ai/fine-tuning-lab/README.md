# ai/fine-tuning-lab

> **Status: 📐 especificado — só este README.** Não há script de preparação de dataset, run de treino, Dockerfile de serving nem registro de modelo neste diretório; o YAML abaixo é exemplo de formato, não um modelo treinado.

## Responsabilidade

Especializar **comportamento** — formato, tom, tarefa estreita, destilação. Não é base de
conhecimento (isso é RAG).

## Pipeline

```
dataset (JSONL) → limpeza/dedup → split → treino (LoRA/QLoRA) → eval → merge → serving (vLLM)
                                                                          │
                                                            endpoint OpenAI-compatible
                                                                          │
                                                          registrado no gateway
```

| Etapa | Ferramenta | Ponto de atenção |
|---|---|---|
| Dataset | JSONL `{messages:[...]}` | 300–2000 exemplos limpos valem mais que 50k ruidosos |
| Limpeza | script próprio + dedup | exemplo duplicado ensina memorização |
| Split | 90/10, **por origem** | split aleatório vaza quase-idênticos |
| Treino | PEFT (LoRA/QLoRA), Unsloth | `r`, `alpha`, `lr` documentados no run |
| Eval | mesmo harness do `ai/eval` | sem eval, não há evidência de ganho |
| Serving | vLLM (ou Ollama) | expõe `/v1` → o gateway o trata como provider |
| Registro | `model-registry` (YAML) | base, dataset, hiperparâmetros, métricas, custo |

## Regras

1. **Baseline primeiro.** Sem número do modelo base no mesmo dataset, não existe "melhorou".
2. **Um experimento, uma variável.** Mudar dataset e LR juntos torna o resultado inútil.
3. **Dataset versionado por hash**, nunca "final_v2_ok.jsonl".
4. **PII fora do dataset.** Anonimizar antes de treinar; depois é irreversível.
5. **Licença do modelo base** verificada antes do treino — alguns proíbem uso comercial.

## Registro de modelo (exemplo)

```yaml
name: support-ptbr-lora-v3
base: meta-llama/Llama-3.2-3B-Instruct
dataset: sha256:9f2c…    # 1_842 exemplos, 3 domínios
method: qlora            # r=16, alpha=32, lr=1e-4, 2 epochs
metrics: { win_rate_vs_base: 0.68, faithful: 0.94, latency_p50_ms: 410 }
serving: vllm://gpu-1/v1  # consumido pelo gateway como provider "openai-compatible"
```

## O que falta para `✅`

- [ ] Script de preparação de dataset com dedup e split por origem
- [ ] Run de QLoRA documentado (custo em GPU-hora)
- [ ] Harness de eval integrado (ver [`ai/eval`](../eval))
- [ ] Dockerfile do vLLM + registro no gateway
- [ ] Checklist de licença e de PII

## Quando NÃO usar

- Falta de dados (menos de ~300 exemplos de qualidade): prompt + few-shot vence.
- O problema é conhecimento desatualizado: RAG vence.
- Você não tem eval: você não saberá se piorou.
