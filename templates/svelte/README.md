# Svelte Blueprint — {{project_title}}

> **Status: 📐 especificado.**

## Decisões já tomadas

| Tema | Decisão | Por quê |
|---|---|---|
| Framework | SvelteKit 2 | rotas + SSR sem inventar router |
| Adapter | `adapter-node` por padrão | deploy em container é o caso comum do ecossistema |
| Estado | `$state`/`$derived` (runes) | sem store global para dado de servidor |
| I/O no servidor | `+page.server.ts` / `+server.ts` | o browser não fala com o gateway de IA direto |
| I/O no cliente | `src/lib/api.ts` único | mesmo envelope de erro do kernel |
| Teste | Vitest + Playwright | unitário + e2e |

## Estrutura planejada

```
src/
├── lib/
│   ├── api.ts
│   └── ai.ts          # overlay --with-ai
├── routes/
│   ├── +layout.ts
│   ├── +page.svelte
│   └── healthz/+server.ts   # proxy do health do backend
└── app.html
```

## O que falta para virar `✅`

- [ ] `svelte.config.js`, `vite.config.ts`, `tsconfig.json`
- [ ] `+server.ts` de proxy do gateway (chave de app no servidor, nunca no cliente)
- [ ] Tela de health com estados explícitos
- [ ] Overlay `--with-ai` com streaming via *load*/`+server.ts`
- [ ] `npm run check` (svelte-check) verde no CI

## Quando NÃO usar

SvelteKit é excelente, mas se o projeto precisa de um design system React maduro (AETHER
em React), a integração custa mais do que o ganho de bundle.
