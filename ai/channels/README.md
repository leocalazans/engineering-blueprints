# ai/channels

> **Status: 📐 especificado — só este README.** Nenhum adaptador existe ainda; a interface `ChannelAdapter` abaixo é proposta deste documento, não código. O que já existe é o tipo da mensagem: contrato em [`packages/ai-sdk/src/types.ts`](../../packages/ai-sdk/src/types.ts),
> decisão em [ADR-0003](../../docs/adr/0003-mensagem-canonica-multicanal.md).

## Responsabilidade

Traduzir canais para `CanonicalMessage` e de volta. Nada mais.

```
WhatsApp ─┐
Telegram ─┤
Web chat ─┼─→ adaptador (toCanonical) → motor (RAG/agente) → adaptador (toChannel)
Voz ──────┤
API ──────┘
```

## Contrato de um adaptador

```ts
export interface ChannelAdapter {
  readonly channel: Channel;
  toCanonical(payload: unknown): Promise<CanonicalMessage>;
  toChannel(message: CanonicalMessage): Promise<unknown>;
  /** Limites do canal: 4096 chars no Telegram, 1024 no template de WhatsApp, etc. */
  readonly limits: { readonly max_chars: number; readonly max_attachment_mb: number };
}
```

## O que o adaptador **pode** fazer

- Validar assinatura do webhook.
- Normalizar mídia (áudio → `AudioPart` com `transcript` quando o canal já transcreve).
- Dividir mensagem respeitando limite do canal.
- Deduplicar entrega repetida (`message_id` do canal).

## O que o adaptador **não** pode fazer

- Decidir comportamento do agente.
- Chamar o LLM diretamente.
- Guardar histórico (isso é do motor, por `conversation_id`).

## Identidade

`channel_user_id` (telefone, chat id) é PII. O vínculo com `sub`/`tenant_id` é resolvido
**antes** do motor, numa tabela de identidade. Log nunca recebe o valor cru — apenas hash.

## O que falta para `✅`

- [ ] Adaptador Web (referência, o mais simples)
- [ ] Adaptador Telegram + WhatsApp Cloud
- [ ] Resolução de identidade + `conversation_id`
- [ ] Divisão de mensagem e mídia por limite de canal
- [ ] Rate limit por canal e por usuário
- [ ] Handoff para humano (estado `awaiting_human`)
