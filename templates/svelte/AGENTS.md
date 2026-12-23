# AGENTS.md — {{project_title}} (SvelteKit)

SvelteKit 2 + Svelte 5 (runes) + TS, adapter-node. Consome uma API que fala o
envelope de erro de `@blueprints/kernel`. Interface no AETHER (`aether-ds`,
Web Components `aet-*`).

## Comandos

```bash
npm install
npm run typecheck   # svelte-kit sync + svelte-check (0 erros, 0 warnings)
npm run build       # gera build/ (adapter-node)
npm run dev
```

## Invariantes

1. Chave de provider/gateway só em `$env/dynamic/private`. Jamais em `$env/static/public`.
2. Chamada ao gateway de IA acontece em `+server.ts` (proxy), não no componente.
3. `src/lib/api.ts` é o único ponto de `fetch` no cliente e o único que conhece o envelope.
4. Erro sempre no envelope do kernel; `+error.svelte` só renderiza, não inventa formato.
5. Runes (`$state`, `$derived`) — não use store legado em código novo.
6. **Visual é AETHER**: `aet-*` do manifest do pacote, layout com `var(--aet-*)`, sem
   hex literal. Registro dos elementos é client-only (`import('aether-ds')` no
   `onMount` do `+layout.svelte`); CSS/tokens podem ir no SSR.
7. Linguagem/tema/densidade são os atributos `data-aether-*` do `src/app.html`.

## Proibido

- `fetch` de API fora de `src/lib/api.ts` (cliente) ou `+server.ts` (servidor).
- Recriar token/componente que o AETHER já entrega, ou colar hex do AETHER no CSS.
- Usar `aet-*`/variante sem conferir o manifest do pacote.
