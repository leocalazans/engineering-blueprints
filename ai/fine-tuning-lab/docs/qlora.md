# Receita QLoRA — o que roda onde (honesto)

> **Status:** receita documentada, **não executada neste repositório**. Não há
> GPU no CI e fingir treino local seria mentira. O que está provado aqui é o
> pipeline de dataset (`src/dataset.ts`, testes verdes). O treino roda fora,
> onde houver GPU, e o modelo volta como endpoint OpenAI-compatible que o
> gateway/harness consomem sem mudar código.

## Onde treinar com custo zero

| Opção                      | GPU típica    | Limite prático                                            |
| -------------------------- | ------------- | --------------------------------------------------------- |
| Google Colab (free)        | T4 16 GB      | sessão com timeout; salve o adapter no Drive a cada epoch |
| Kaggle Notebooks           | T4/P100 16 GB | cota semanal de GPU                                       |
| Sua máquina com GPU ≥ 8 GB | —             | modelo 3B em 4-bit cabe; 7B pede ~10–12 GB                |
| Sem GPU                    | —             | não treine. Prompt + RAG vencem; volte quando houver GPU  |

QLoRA = modelo base congelado em 4-bit (NF4) + adaptadores LoRA treináveis.
É o que faz um 3B–7B caber numa T4 gratuita.

## Passo a passo

### 1. Prepare o dataset (aqui, provado)

```bash
cd ai/fine-tuning-lab
node src/cli.ts meu-dataset.jsonl ./out --validation 0.1
# out/train.jsonl, out/validation.jsonl, out/report.json (hash = versão)
```

300–2.000 exemplos limpos valem mais que 50 mil ruidosos. PII fora **antes**
(a pipeline barra email/CPF/CNPJ/telefone/cartão/chave; revise o relatório).

### 2. Baseline antes de treinar (obrigatório)

Rode o eval (`ai/eval`) contra o modelo base no mesmo dataset de validação e
guarde o número. Sem baseline, "melhorou" é opinião.

```bash
cd ../eval
AI_BASE_URL=http://localhost:11434/v1 AI_MODEL=qwen2.5:3b-instruct \
  node src/cli.ts datasets/example.jsonl --provider openai
```

### 3. Treine (Colab/Kaggle/GPU local)

Stack recomendada: **Unsloth** (mais rápido, menos VRAM) ou TRL + PEFT
(mais explícito). Hiperparâmetros de partida para 3B, dataset ~1k exemplos:

| Parâmetro          | Valor inicial                              | Por quê                                                                 |
| ------------------ | ------------------------------------------ | ----------------------------------------------------------------------- |
| base               | `Qwen/Qwen2.5-3B-Instruct` ou Llama 3.2 3B | licença permissiva p/ uso comercial — **confira a do modelo escolhido** |
| quantização        | 4-bit NF4, double quant                    | é o "Q" do QLoRA                                                        |
| LoRA `r` / `alpha` | 16 / 32                                    | capacidade suficiente p/ formato/tom                                    |
| target modules     | q,k,v,o,gate,up,down                       | padrão atual                                                            |
| lr                 | 1e-4 (cosine, warmup 3%)                   | LoRA tolera lr maior que full FT                                        |
| epochs             | 2–3                                        | mais que isso memoriza dataset pequeno                                  |
| batch efetivo      | 16 (per-device 2 × grad-accum 8)           | cabe na T4                                                              |
| max_seq_length     | 1024–2048                                  | pelo tamanho real dos exemplos                                          |
| masking            | treinar só na resposta do assistant        | não ensinar o modelo a imitar o usuário                                 |

Esqueleto com Unsloth (rode no notebook, não aqui):

```python
# pip install unsloth trl datasets
from unsloth import FastLanguageModel
from trl import SFTTrainer, SFTConfig
from datasets import load_dataset

model, tokenizer = FastLanguageModel.from_pretrained(
    "unsloth/Qwen2.5-3B-Instruct-bnb-4bit", max_seq_length=2048, load_in_4bit=True)
model = FastLanguageModel.get_peft_model(
    model, r=16, lora_alpha=32, lora_dropout=0,
    target_modules=["q_proj","k_proj","v_proj","o_proj","gate_proj","up_proj","down_proj"])

dataset = load_dataset("json", data_files={"train": "train.jsonl",
                                           "validation": "validation.jsonl"})
# Aplique o chat template do tokenizer sobre "messages" antes do trainer.
trainer = SFTTrainer(model=model, tokenizer=tokenizer, train_dataset=dataset["train"],
                     eval_dataset=dataset["validation"],
                     args=SFTConfig(per_device_train_batch_size=2,
                                    gradient_accumulation_steps=8,
                                    num_train_epochs=2, learning_rate=1e-4,
                                    logging_steps=10, output_dir="out"))
trainer.train()
model.save_pretrained("adapter")  # só o LoRA, dezenas de MB
```

Um experimento, uma variável: mudou dataset **e** lr, o resultado não diz nada.

### 4. Avalie contra o baseline

Sirva o adapter (passo 5) e rode o **mesmo** eval do passo 2 apontando para
ele. Só promova se ganhar no dataset de validação — e confira 20 respostas
na mão, porque métrica automática não vê tom.

### 5. Sirva como endpoint OpenAI-compatible

- **Ollama** (mais simples, local): exporte GGUF do modelo mergeado
  (`model.save_pretrained_gguf(...)` no Unsloth) e `ollama create meu-modelo -f Modelfile`.
  Depois: `AI_BASE_URL=http://localhost:11434/v1 AI_MODEL=meu-modelo` no
  harness/eval, ou registre como provider `local` no gateway.
- **vLLM** (produção/GPU): `vllm serve <modelo-mergeado>` expõe `/v1` igual.

### 6. Registre o run

Guarde junto do adapter: hash do dataset (`report.json`), base, hiperparâmetros,
métricas do eval (base × tunado) e custo em GPU-hora. Exemplo de registro no
README do módulo. Sem isso, ninguém reproduz o modelo daqui a 3 meses.

## Checklist antes de treinar

- [ ] Licença do modelo base permite o uso pretendido (comercial?)
- [ ] Dataset sem PII (relatório da pipeline limpo) e versionado por hash
- [ ] Baseline medido no `ai/eval`
- [ ] O problema é comportamento/formato — se é conhecimento, é RAG
- [ ] Pelo menos ~300 exemplos de qualidade (menos: prompt + few-shot)
