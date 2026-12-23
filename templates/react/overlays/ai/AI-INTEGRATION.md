# Integração de IA (ativada por `--with-ai`)

Este overlay adiciona `src/lib/ai.ts` (cliente de streaming do **AI Gateway**, sem
dependências) e um `vite.config.ts` com o proxy de dev do gateway.

## Fluxo

```
Componente  →  streamChat()  →  /api/ai/v1/chat  →  Gateway  →  provider
                 (delta/usage/done)
```

Em dev, o proxy `/api/ai` do `vite.config.ts` do overlay aponta para o gateway
em `http://localhost:8080` (porta padrão dele) e reescreve o caminho para
`/v1/chat`. Outro alvo: `API_PROXY_AI_TARGET` no ambiente do Vite. Em produção,
quem serve o front precisa rotear `/api/ai` para o gateway do mesmo jeito — ou
aponte `VITE_AI_GATEWAY_URL` direto para a URL pública do gateway (`.../v1`).

## Como usar

```tsx
import { streamChat, text } from "./lib/ai.ts";

for await (const event of streamChat([text("user", "resuma o contrato")])) {
  if (event.type === "delta") setOutput((prev) => prev + event.text);
  if (event.type === "usage") console.info("custo", event.usage.cost_usd);
  if (event.type === "error") setError(event.message);
}
```

Eventos possíveis (mesma união de `@blueprints/ai-sdk/types`): `delta`,
`tool_call`, `usage`, `done`, `error`. O overlay não traz tela de chat pronta:
`streamChat` é a peça; a UI é sua (componentes `aet-*` do AETHER).

## Regras

1. O browser **nunca** fala com OpenRouter/OpenAI. Só com o gateway.
2. `VITE_AI_APP_KEY` é a chave da _aplicação_ no gateway, com escopo e orçamento — não é a chave do provider.
3. Custo por requisição vem no evento `usage`. Registre; não estime.
4. Streaming não justifica store global: `useState` no componente consumidor resolve.
5. Cancelamento: passe um `AbortSignal` do botão "parar" e trate o `AbortError`
   que o `for await` lança ao cancelar.

## O que ainda falta (e é intencional)

- Persistência de conversa (fica no backend, não no localStorage).
- Renderização de markdown — evite HTML cru; use `react-markdown` com sanitização.
- UI de chat (o overlay entrega o cliente, não a tela).
