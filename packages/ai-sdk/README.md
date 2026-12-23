# @blueprints/ai-sdk

Contrato de conversa + cliente do AI Gateway. **Zero dependência de runtime** (só o `kernel`).

```ts
import { createGatewayClient, textMessage, messageText } from '@blueprints/ai-sdk';

const ai = createGatewayClient({
  base_url: env.AI_GATEWAY_URL,   // ex.: https://ai.internal/v1
  api_key: env.AI_APP_KEY,        // chave DA APLICAÇÃO, não do provider
});

const res = await ai.chat({
  model: 'auto',
  task: 'summarize',
  messages: [textMessage('user', 'resuma o contrato')],
});
console.log(messageText(res.message), res.usage.cost_usd);

const emb = await ai.embeddings({ model: 'auto', input: ['texto um', 'texto dois'] });
console.log(emb.data[0]?.embedding.length, emb.usage.cost_usd);

for await (const event of ai.chatStream({ model: 'auto', messages: [...] })) {
  if (event.type === 'delta') process.stdout.write(event.text);
  if (event.type === 'usage') recordCost(event.usage);
  if (event.type === 'error') log.warn('stream falhou', event);
}
```

## Por que `CanonicalMessage` existe

Um único formato para Web, WhatsApp, Telegram, voz e mobile. O adaptador de canal traduz;
o motor de IA nunca pergunta de onde veio a mensagem. Ver
[ADR-0003](../../docs/adr/0003-mensagem-canonica-multicanal.md).

```ts
interface CanonicalMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: readonly ContentPart[]; // text | image | audio | file | tool_call | tool_result
  channel?: Channel; // rastreio, não regra de negócio
  channel_user_id?: string; // PII: nunca logar cru
}
```

## Garantias testadas

| Garantia                                                        | Teste            |
| --------------------------------------------------------------- | ---------------- |
| erro do gateway mantém `code` e `retryable` do kernel           | `client.test.ts` |
| 5xx sem envelope vira `upstream_error`                          | `client.test.ts` |
| streaming preserva ordem `delta → usage → done`                 | `client.test.ts` |
| frame SSE inválido vira evento `error`, não exceção             | `client.test.ts` |
| `authorization` enviado é a chave da app                        | `client.test.ts` |
| embeddings tipados; 200 fora do contrato vira `upstream_error`  | `client.test.ts` |
| envelope com `code` fora do kernel vira `upstream_error`        | `client.test.ts` |
| erro preserva `request_id` do envelope e `Retry-After`          | `client.test.ts` |
| 200 com corpo fora do contrato vira `upstream_error`            | `client.test.ts` |
| falha de rede no stream vira `upstream_error` igual ao `chat`   | `client.test.ts` |
| SSE com CRLF e frame final sem linha em branco não perde evento | `client.test.ts` |

## O que este pacote **não** faz

- Não escolhe provider, não faz fallback: isso é do gateway (ADR-0002).
- Não gerencia histórico de conversa.
- Não faz RAG nem embeddings — `rag-engine` tem provider próprio, porque trocar embedding
  exige reindexar.

## Verificação

```bash
node --test
npx tsc -p tsconfig.json
```
