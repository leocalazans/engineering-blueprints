# {{project_title}}

Gerado de [`engineering-blueprints/templates/svelte`](../engineering-blueprints).

|           |                                                                                 |
| --------- | ------------------------------------------------------------------------------- |
| **Nível** | template                                                                        |
| **Stack** | SvelteKit 2 · Svelte 5 (runes) · Vite 6 · TypeScript 5.8 · AETHER (`aether-ds`) |
| **Node**  | >= 20 (dev); produção `node build` (adapter-node)                               |

## O que vem pronto

- ✅ Cliente HTTP único em `src/lib/api.ts` — **nenhum componente** monta URL ou lê credencial
- ✅ Erro do backend tipado no envelope do `kernel` (`ApiError` com `code`, `request_id`, `details`)
- ✅ Health check (`/healthz`) com estados `loading | ready | error` explícitos (busca no
  cliente, no `onMount` da página — é demo de contrato, não `load` de servidor)
- ✅ Interface no **AETHER** de verdade: dependência `aether-ds`, componentes `aet-*`
  e tokens `--aet-*` — nenhum hex copiado. Tokens/estilos entram no bundle pelo
  `+layout.svelte` (SSR ok); o **registro** dos elementos é `import('aether-ds')`
  dinâmico no `onMount`, porque custom elements não existem no servidor.
- ⬜ `+server.ts` de proxy do gateway de IA / overlay `--with-ai` (sem overlay, o CLI
  gera só um `AI-INTEGRATION.md` de aviso)
- ⬜ Auth, testes (Vitest/Playwright), Docker/CI local

## Como rodar

```bash
npm install
cp .env.example .env
npm run dev        # http://localhost:5173
npm run typecheck  # svelte-kit sync + svelte-check
npm run build      # adapter-node: gera build/
node build         # produção
```

Sem backend no ar, a tela mostra o erro no envelope — isso é intencional.

## Provado em 2026-12-23

`bp new app-svelte --template=svelte` → `npm install` (73 pacotes; SvelteKit 2.70.4,
Svelte 5.63.0, `aether-ds` 1.6.0) → `npm run typecheck` com **0 erros e 0 warnings**
(os dois warnings de a11y do `aet-button` são ignorados pontualmente na página, com
motivo: ele renderiza um `<button>` real no shadow DOM) → `npm run build` verde com
`@sveltejs/adapter-node`. Não há teste automatizado neste template ainda.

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
src/
├── app.html               atributos data-aether-* (linguagem/tema/densidade)
├── aether.d.ts            tipos dos imports do pacote (ele não traz .d.ts)
├── lib/api.ts             único ponto de fetch no cliente + envelope de erro
├── routes/+layout.svelte  CSS do AETHER + registro dos aet-* (browser)
├── routes/+page.svelte    health com estados explícitos (runes)
└── styles.css             só layout, com tokens --aet-*
svelte.config.js           adapter-node
```

## Quando NÃO usar

Se o produto é um painel interno denso em formulários/tabelas com time grande, avalie
Angular. Se não precisa de SSR/rotas de servidor, o template React/Vue (SPA) é menos
cerimônia que SvelteKit.
