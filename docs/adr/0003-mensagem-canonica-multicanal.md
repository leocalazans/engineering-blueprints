# ADR-0003: Mensagem canônica para multicanal

- **Status:** accepted
- **Data:** 2026-11-30
- **Decisores:** mantenedor do ecossistema
- **Substitui / é substituído por:** —

## Contexto

"Multicanal" tem duas leituras: (a) múltiplos **provedores** de modelo; (b) múltiplos
**canais** de conversa (WhatsApp, Telegram, Web, voz, mobile).

Na leitura (b), a implementação ingênua cria um adaptador por canal, cada um com seu payload.
O resultado aparece rápido: `body.Body` do WhatsApp, `message.text` do Telegram,
`{ messages: [...] }` no Web. A regra de negócio passa a ramificar por canal e o agente
precisa saber de onde veio a mensagem para responder.

## Decisão

Existe **um** formato interno: `CanonicalMessage` (`packages/ai-sdk/src/types.ts`), com
`content` como lista tipada de partes (`text | image | audio | file | tool_call | tool_result`).

Todo adaptador de canal é um **tradutor burro**, com duas funções: `toCanonical(payload)` e
`toChannel(response)`. Ele não decide nada além disso.

Consequências diretas:

- áudio de WhatsApp e áudio de Web são o mesmo `AudioPart` (com `transcript` opcional);
- `channel` é metadado de rastreio, **não** condição de regra de negócio;
- `channel_user_id` é PII: nunca logado cru, sempre hash/referência;
- identidade global (`sub`, `tenant_id`) é resolvida antes do motor, vinculando
  `channel_user_id` → usuário.

## Alternativas consideradas

| Alternativa                             | Prós                               | Contras                                  | Por que não                                        |
| --------------------------------------- | ---------------------------------- | ---------------------------------------- | -------------------------------------------------- |
| Um endpoint por canal                   | simples isoladamente               | N regras duplicadas, N testes de negócio | a regra diverge entre canais                       |
| Usar o formato do provider como interno | zero tradução no caminho principal | troca de provider quebra tudo            | lock-in no nível mais profundo                     |
| Formato por família (texto vs voz)      | menos abstração                    | duas pilhas de regra                     | o ganho é pequeno; o custo de divergência é grande |

## Consequências

**Positivas**

- Um teste de regra de negócio cobre todos os canais.
- Adicionar canal novo não toca no motor de IA.

**Negativas / custo aceito**

- Perde-se alguma expressividade nativa (ex.: botões interativos do WhatsApp) — resolvida por
  um `TextPart` com `meta` do canal, fora do caminho de decisão.
- Tradução adiciona um passo de validação; obrigatório mesmo assim.

## Como saberemos que erramos

- Um campo de canal sendo lido fora de `ai/channels/`.
- Regra de negócio com `if channel === 'whatsapp'` (exceto limites de tamanho de mensagem,
  que são política do adaptador).

## Quando NÃO usar

Se o produto é de um único canal, para sempre, e a latência de tradução importa: fale direto
com o formato do canal e mantenha o motor simples. Canonicidade é para quando existe o
segundo canal — ou quando ele é previsível.
