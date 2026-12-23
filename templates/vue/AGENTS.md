# AGENTS.md — {{project_title}} (Vue)

SPA Vite + Vue 3.5 + TS, `<script setup lang="ts">`. Sem SSR, sem router ainda.
Consome uma API que fala o envelope de erro de `@blueprints/kernel`.
Interface no AETHER (`aether-ds`, Web Components `aet-*`).

## Comandos

```bash
npm install
npm run typecheck   # vue-tsc --noEmit
npm run build
npm run dev
```

## Invariantes

1. `src/lib/api.ts` é o único lugar com `fetch` e o único que conhece o envelope de erro.
2. Pinia **não** guarda dados de servidor (quando entrar: só estado de UI; dado remoto
   é `@tanstack/vue-query`). Não adicione store sem tela que precise.
3. `<script setup lang="ts">` sempre. Sem Options API. Props e emits tipados; sem `any`.
4. `VITE_*` lido apenas em `lib/` (hoje: `lib/api.ts`).
5. **Visual é AETHER**: componente `aet-*` que existe no manifest do pacote
   (`aether-ds/manifest`), layout com tokens `var(--aet-*)`. Nada de hex literal,
   token copiado ou variante inventada. Linguagem/tema/densidade são os atributos
   `data-aether-*` do `index.html` — trocar identidade é trocar atributo.
6. `aet-*` é custom element: o `isCustomElement` do `vite.config.ts` fica.

## Proibido

- `fetch`/`import.meta.env.VITE_*` fora de `lib/`.
- Recriar token/componente que o AETHER já entrega, ou colar hex do AETHER no CSS.
- Usar `aet-*`/variante sem conferir o manifest do pacote.
