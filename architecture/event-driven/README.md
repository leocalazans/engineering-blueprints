# Event-driven

> **Status: 📐 guia, com fatia executável** — outbox + relay + consumidor
> idempotente rodam em memória dentro do
> [modular monolith](../modular-monolith) (`platform/events.ts`,
> `order.placed.v1`, reentrega testada sem efeito duplicado). Broker, DLQ
> persistente e relay com lock em Postgres seguem como guia abaixo.

## Problema

Efeito colateral no caminho do request: e-mail, cobrança, indexação, chamada de IA. Um falha,
o usuário perde a ação; todos falham, o request fica lento; e cada módulo chama o outro
diretamente, criando acoplamento temporal.

## Decisão

**Outbox transacional + entrega at-least-once + consumidor idempotente.**

```mermaid
flowchart LR
  API -->|tx| DB[(postgres)]
  DB -->|outbox row| R[relay]
  R --> Q[[fila / broker]]
  Q --> C1[consumer: e-mail]
  Q --> C2[consumer: índice]
  Q --> C3[consumer: IA]
  C1 --> DLQ[(DLQ)]
```

Regras não negociáveis:

1. **Outbox**: grava o evento na mesma transação do estado. Publicar direto no broker perde
   evento se o processo cair entre o commit e o publish.
2. **Idempotência**: todo consumidor tem chave de deduplicação (`event_id`), persistida.
3. **Retry com backoff + DLQ**. Sem DLQ, o evento problemático é reprocessado para sempre.
4. **Evento é fato no passado**, imutável, versionado (`event_type: "order.created.v1"`).
   Mudança incompatível = `.v2`, nunca reinterpretação do `.v1`.
5. **Sem chamada síncrona dentro de consumer** para outro domínio — emite novo evento.

## Envelope de evento

```json
{
  "event_id": "evt_01J...",
  "event_type": "order.created.v1",
  "occurred_at": "2026-11-30T12:00:00.000Z",
  "tenant_id": "t_1",
  "trace_id": "req_abc",
  "producer": "billing",
  "payload": {}
}
```

## Custo aceito

- Consistência eventual: a tela pode mostrar "processando".
- Debug distribuído exigido (trace_id em tudo).
- Duplicação possível: é o preço de at-least-once; idempotência é obrigatória, não opcional.

## Quando NÃO usar

- Um único consumidor, síncrono, no mesmo processo: uma função basta.
- Quando o usuário precisa da resposta imediata e consistente (ex.: pagamento com
  confirmação na mesma tela) → chamada síncrona + evento para efeitos secundários.
- Time sem observabilidade madura: você não vai conseguir depurar.

## O que falta para `✅`

- [ ] Outbox em Postgres (tabela + relay com lock)
- [ ] Consumer com dedup por `event_id` e DLQ
- [ ] Teste de reentrega (mesmo evento 2×, efeito 1×)
- [ ] Diagrama de falha: broker fora, consumer fora, DLQ cheia
