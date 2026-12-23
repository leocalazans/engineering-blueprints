# {{project_title}}

Gerado de [`engineering-blueprints/templates/vue`](../engineering-blueprints).

|           |                                                          |
| --------- | -------------------------------------------------------- |
| **Nível** | template                                                 |
| **Stack** | Vite 6 · Vue 3.5 · TypeScript 5.8 · AETHER (`aether-ds`) |
| **Node**  | >= 20 (dev)                                              |

## O que vem pronto

- ✅ Cliente HTTP único em `src/lib/api.ts` — **nenhum componente** monta URL ou lê credencial
- ✅ Erro do backend tipado no envelope do `kernel` (`ApiError` com `code`, `request_id`, `details`)
- ✅ Health check (`/healthz`) com estados `loading | ready | error` explícitos
- ✅ Interface no **AETHER** de verdade: dependência `aether-ds`, componentes `aet-*`
  (`aet-card`, `aet-badge`, `aet-alert`, `aet-button`, `aet-spinner`) e tokens `--aet-*` —
  nenhum hex copiado no template. Os `aet-*` são Web Components: o `vite.config.ts`
  declara `isCustomElement` para o compilador Vue não tratá-los como componentes Vue.
- ⬜ Pinia / TanStack Query — decisão registrada (Pinia só p/ estado de UI, vue-query p/
  dado de servidor), mas **não** incluídos: template mínimo não carrega store sem uso.
  Adicione quando houver a primeira tela que precise.
- ⬜ Router, auth, Docker/CI local, overlay `--with-ai` (sem overlay, o CLI gera só um
  `AI-INTEGRATION.md` de aviso)

## Como rodar

```bash
npm install
cp .env.example .env
npm run dev        # http://localhost:5173
npm run typecheck  # vue-tsc --noEmit
npm run build      # vue-tsc + vite build
```

Sem backend no ar, a tela mostra o erro no envelope — isso é intencional: o template
ensina a tratar erro desde o primeiro render.

## Provado em 2026-12-23

`bp new app-vue --template=vue` → `npm install` (50 pacotes; Vue 3.5.48, `aether-ds`
1.6.0) → `npm run build` verde (vue-tsc sem erro; `dist` JS ~641 kB / gzip ~150 kB,
CSS ~87 kB — o peso é o registro completo dos `aet-*`). Não há teste de componente
neste template ainda.

## AETHER: como é consumido e como trocar linguagem/tema

O design system irmão é o pacote npm [`aether-ds`](https://www.npmjs.com/package/aether-ds).
A identidade visual são os atributos `data-aether-*` no `<html>` — trocar é mudar
atributo, sem tocar em componente nem CSS:

| Atributo               | Valores                                                |
| ---------------------- | ------------------------------------------------------ |
| `data-aether-language` | `glass` · `fun` · `mdl` · `minimal`                    |
| `data-aether-mode`     | `cartoon` · `editorial` · `geometric` · `pop` (só Fun) |
| `data-aether-theme`    | `dark` · `light`                                       |
| `data-aether-density`  | `comfortable` · `compact`                              |

Regras da casa:

- Componente visual é `aet-*`. Só use componente/atributo/variante que existe no
  manifest do pacote (`aether-ds/manifest`) — não invente variante.
- O CSS do template é **só layout**, com tokens semânticos (`var(--aet-color-surface)`,
  `var(--aet-space-4)`). Hex literal onde existe token é drift e regressão.
- O pacote não traz tipos TS: os imports são declarados num `aether.d.ts` local.
- `import 'aether-ds'` registra **todos** os componentes (o pacote não exporta por
  componente), então o bundle inicial é grande (~570–700 kB minificado nos templates
  JS). Se isso pesar, o caminho é code-splitting do app — não copiar componente.

## Estrutura

```
index.html          atributos data-aether-* (linguagem/tema/densidade)
src/
├── main.ts         bootstrap + imports do aether-ds (css, components.css, registro)
├── App.vue         composição da página (<script setup>, dispara via lib/)
├── aether.d.ts     tipos dos imports do pacote (ele não traz .d.ts)
├── lib/api.ts      único ponto de I/O + envelope de erro
└── styles.css      só layout, com tokens --aet-*
```

## Quando NÃO usar

Se o time já domina React, o ganho de DX do Vue não compensa manter dois ecossistemas —
consistência vale mais que preferência. Se você precisa de SSR/SEO, este é um SPA Vite,
não Nuxt.
