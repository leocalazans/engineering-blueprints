# AGENTS.md — {{project_title}} (Vue)

Status: **stub especificado (📐)** — só manifesto, README e este arquivo; nenhum código. Não afirme que o template roda. Se você foi convidado a implementar, siga o README deste diretório.

## Invariantes (valem para o template inteiro)

1. `src/lib/api.ts` é o único lugar com `fetch` e o único que conhece o envelope de erro.
2. Pinia **não** guarda dados de servidor. Dados remotos: `@tanstack/vue-query`.
3. `<script setup lang="ts">` sempre. Sem Options API.
4. Props e emits tipados; sem `any`.
5. `VITE_*` lido apenas em `lib/env.ts`.

## Como implementar do zero

1. Copie o contrato de `templates/react/src/lib/api.ts` (é o mesmo, sem React).
2. Implemente `App.vue` com os três estados de health.
3. Adicione o composable de chat no overlay `--with-ai`.
4. Rode `npm run build` e `npx vue-tsc --noEmit` — os dois precisam passar.
