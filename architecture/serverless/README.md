# Serverless

> **Status: 📐 guia** — nenhuma função serverless executável neste repo.
> O handler de webhook de `ai/channels` e o gateway são processos HTTP
> comuns; virar função é decisão de deploy (IaC + cold start medido),
> não de código — o guia abaixo diz quando vale.

## Problema

Carga intermitente (picos e silêncio) com custo por capacidade ociosa. Ex.: webhook de canal
de mensagem, geração de relatório sob demanda, fila de transcrição.

## Decisão

Função + evento + serviço gerenciado. Estado fora da função, sempre.

```mermaid
flowchart LR
  W[webhook] --> F[function]
  F --> Q[[queue]]
  Q --> F2[worker function]
  F2 --> S[(object storage)]
  F2 --> DB[(managed db)]
  F2 --> AI[AI gateway]
```

Regras:

1. Função é **stateless**; conexão de banco com pooler (não abrir conexão por invocação).
2. Timeout explícito e menor que o do gatilho; sem retry infinito.
3. Idempotência por `event_id`/`request_id` (o gatilho entrega at-least-once).
4. **Frio é parte do design**: p95 com cold start é o número que importa, não o p50.
5. Processamento > 15 min ou streaming longo → container, não função.

## Custo aceito

- Cold start e variância de latência.
- Observabilidade distribuída obrigatória (trace por invocação).
- Limite de tamanho de payload; passo por storage quando passar.
- Debug local pior que processo longo.

## Quando NÃO usar

- Latência p99 < 50 ms exigida (jogos, trading, realtime de voz).
- Processamento contínuo e longo (workers de fila com 1h de duração).
- Time sem IaC madura: serverless sem IaC vira configuração manual invisível.

## O que falta para `✅`

- [ ] Função com envelope de erro do kernel e health de dependência
- [ ] Fila + DLQ + idempotência
- [ ] IaC de referência (módulo `container_runtime`/`function` em `infra/`)
- [ ] Teste de carga que mede cold start
