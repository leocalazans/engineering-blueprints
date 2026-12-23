# ai/channels

> **Status: ✅ dois adaptadores + testes** — webhook HTTP genérico e
> WhatsApp-like (formato Meta Cloud API), com assinatura HMAC, dedup,
> resolução de identidade, divisão por limite e handler HTTP provado de
> ponta a ponta com transporte fake. **Nenhum teste fala com a Meta** —
> o transporte real da Graph API existe e é BYOK, mas não foi exercitado
> contra a plataforma. Telegram/voz: não implementados.

## Responsabilidade

Traduzir canais para `CanonicalMessage` (contrato em
[`packages/ai-sdk`](../../packages/ai-sdk), ADR-0003) e de volta. Nada mais:
adaptador não decide comportamento, não chama LLM, não guarda histórico.

```
webhook HTTP ─┐
WhatsApp ─────┼─→ adaptador → dedup → identidade → motor (harness/RAG)
              │                                          │
              └← transporte (fake/HTTP/Graph) ← adaptador┘
```

## Uso

```ts
import {
  WebhookChannelAdapter,
  InMemoryIdentityResolver,
  createWebhookHandler,
} from "@blueprints/ai-channels";

const identities = new InMemoryIdentityResolver();
identities.link("api", "user-123", { sub: "u1", tenant_id: "oficina-1" });

const handler = createWebhookHandler({
  adapter: new WebhookChannelAdapter(),
  transport: httpTransport("https://meu-app.example/callback"),
  identity_resolver: identities,
  secret: process.env.WEBHOOK_SECRET, // HMAC sha256=... no header x-signature
  engine: async ({ inbound, identity }) => runAgent(/* harness */),
});
createServer(handler).listen(8080);
```

**Webhook genérico** (referência, custo zero): entrada
`{id, user_id, conversation_id?, text}`, saída `{to, text}` no callback,
dividida pelo limite. Serve site/app próprio/n8n sem plataforma de
mensageria.

**WhatsApp-like**: entrada no formato `entry[].changes[].value.messages[]`
da Cloud API (texto/áudio/imagem/documento; status ignorado), saída no
formato `POST /<phone_number_id>/messages`. Transporte real:
`whatsappGraphTransport({ phone_number_id, access_token })` — token do
**seu** app Meta (BYOK), só no servidor. Assinatura do webhook Meta é o
mesmo HMAC (`x-hub-signature-256`): passe
`signature_header: 'x-hub-signature-256'` e o app secret.

## O que está provado

- Assinatura HMAC válida/adulterada/ausente (tempo constante).
- Tradução entrada/saída dos dois adaptadores, mídia como referência
  (`whatsapp-media:<id>`, sem baixar), tipo desconhecido vira texto
  explícito — nunca some em silêncio.
- **Dedup** por `message_id`: reentrega devolve 200 e não reprocessa.
- **Identidade antes do motor**: usuário sem vínculo não chega ao motor
  (200 sem processar — plataforma que recebe erro reentrega para sempre).
- Divisão de saída pelo limite do canal (4.096 no WhatsApp).
- Handler HTTP real em teste: 401 sem assinatura (envelope do kernel),
  fluxo completo com resposta pelo transporte fake.

## Limites honestos

- Dedup e identidade em memória (produção: tabela com TTL / tabela de
  identidade). Sem rate limit por canal/usuário, sem handoff para humano
  (`awaiting_human`), sem template message (janela de 24h do WhatsApp),
  sem download/transcrição de mídia.
- `channel_user_id` é PII: log só com `hashForLog()`.

## Verificar

```bash
npm test --workspace @blueprints/ai-channels
```
