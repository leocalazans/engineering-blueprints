# Microservices

> **Status: 📐 guia** — último da fila, de propósito. Nenhum serviço
> extraído existe neste repo; o pré-requisito executável (monólito modular
> com fronteira testada) existe em [modular-monolith](../modular-monolith).
> Extrair antes disso é pagar custo distribuído sem autonomia.

## Problema

Um time grande (ou vários) precisa de autonomia de deploy e escala independente por domínio,
e o monólito modular já tem fronteiras claras que doem.

## Decisão

Serviço por **contexto delimitado com dono**, não por camada técnica. Cada serviço:

- é dono do seu banco (nenhum serviço lê a tabela de outro);
- expõe contrato versionado (OpenAPI/AsyncAPI) ou evento;
- tem health, métrica e trace próprios;
- aceita falha do vizinho (timeout, circuit breaker, fallback explícito).

```mermaid
flowchart LR
  G[API gateway] --> O[orders]
  G --> C[catalog]
  O -->|evento| Q[[broker]]
  Q --> B[billing]
  O --> DB1[(db orders)]
  C --> DB2[(db catalog)]
  B --> DB3[(db billing)]
```

## Regras

1. Nenhum `JOIN` entre bancos. Dado de outro serviço é cópia/projeção, com `updated_at`.
2. Falha de rede é estado normal: timeout < p99 do vizinho, retry só em idempotente.
3. Contrato é versionado; campo só é removido após depreciação.
4. `request_id`/`trace_id` propagado em toda chamada e evento.
5. **Não** extraia serviço porque "microservices escalam". Escala de tráfego resolve-se
   antes com cache, réplica de leitura e fila.

## Custo aceito (o mais alto do catálogo)

- Transação distribuída (saga/compensação) em vez de transação local.
- N deploys, N observabilidades, N bancos.
- Debug entre serviços; teste de contrato passa a ser obrigatório.
- Latência de rede somada em caminhos que antes eram função.

## Quando NÃO usar

**Na maioria dos casos.** Se você tem um time, um banco e um produto: use
[modular monolith](../modular-monolith). Extrair serviço é decisão organizacional; sem
times donos distintos, você paga o custo distribuído sem nenhum benefício de autonomia.

## Pré-requisitos antes do primeiro serviço extraído

- [ ] Monólito modular com fronteira verificada por lint
- [ ] Observabilidade (trace único) funcionando
- [ ] CI/CD que faz deploy de um serviço sem tocar nos outros
- [ ] Contrato versionado e teste do consumidor
- [ ] Runbook de incidente por serviço

## O que falta para `✅`

- [ ] Os pré-requisitos acima cumpridos no monólito modular (fronteira por lint, trace único, CI/CD por serviço)
- [ ] Um serviço extraído de verdade, com contrato versionado e teste de consumidor
- [ ] Runbook de incidente exercitado (não só escrito)
