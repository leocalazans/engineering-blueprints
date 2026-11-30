# Integração de IA (ativada por `--with-ai`)

Este overlay adiciona `src/lib/ai.ts`: um cliente de streaming do **AI Gateway** sem dependências.

## Fluxo

```
Componente  →  streamChat()  →  /api/ai/v1/chat  →  Gateway  →  provider
                 (delta/done)
```

## Como usar

```tsx
import { streamChat, text } from './lib/ai.ts';

for await (const event of streamChat([text('user', 'resuma o contrato')])) {
  if (event.type === 'delta') setOutput((prev) => prev + event.text);
  if (event.type === 'usage') console.info('custo', event.usage?.cost_usd);
  if (event.type === 'error') setError(event.message);
}
```

## Regras

1. O browser **nunca** fala com OpenRouter/OpenAI. Só com o gateway.
2. `VITE_AI_APP_KEY` é a chave da *aplicação* no gateway, com escopo e orçamento — não é a chave do provider.
3. Custo por requisição vem no evento `usage`. Registre; não estime.
4. Streaming não justifica store global: `useState` no componente consumidor resolve.

## O que ainda falta (e é intencional)

- Persistência de conversa (fica no backend, não no localStorage).
- Renderização de markdown — evite HTML cru; use `react-markdown` com sanitização.
- Cancelamento: passe um `AbortSignal` do botão "parar".
