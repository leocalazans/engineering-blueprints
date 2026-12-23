# {{project_title}}

Gerado de [`engineering-blueprints/templates/react`](../engineering-blueprints).

|           |                                                           |
| --------- | --------------------------------------------------------- |
| **Nível** | template                                                  |
| **Stack** | Vite 6 · React 19 · TypeScript 5.8 · AETHER (`aether-ds`) |
| **Node**  | >= 20 (dev)                                               |

## O que vem pronto

- ✅ Cliente HTTP único em `src/lib/api.ts` — **nenhum componente** monta URL ou lê credencial
- ✅ Erro do backend tipado no envelope do `kernel` (`ApiError` com `code`, `request_id`, `details`)
- ✅ Health check (`/healthz`) com estados `loading | ready | error` explícitos
- ✅ Interface no **AETHER** de verdade: dependência `aether-ds`, componentes `aet-*`
  (`aet-card`, `aet-badge`, `aet-alert`, `aet-button`, `aet-spinner`) e tokens `--aet-*` —
  nenhum hex copiado no template
- ⬜ Docker / CI local (próximo passo do template)
- ⬜ Auth (o front só consome `/api/v1/me`; a sessão vive no cookie httpOnly do backend)
- ⬜ Router (adicione quando houver a segunda rota de verdade)

## Como rodar

```bash
npm install
cp .env.example .env
npm run dev        # http://localhost:5173
npm run typecheck
npm run build
```

Sem backend no ar, a tela mostra o erro no envelope — isso é intencional: o template
ensina a tratar erro desde o primeiro render.

## AETHER: como é consumido e como trocar linguagem/tema

O design system irmão é o pacote npm [`aether-ds`](https://www.npmjs.com/package/aether-ds).
São três imports em `src/main.tsx`, nesta ordem:

```ts
import "aether-ds/css"; // tokens --aet-*
import "aether-ds/components.css"; // estilos dos hosts aet-*
import "aether-ds"; // registra os elementos aet-*
```

A identidade visual são os atributos no `<html>` do `index.html` — trocar é mudar
atributo, sem tocar em componente nem CSS:

```html
<html
  lang="pt-BR"
  data-aether-language="glass"
  data-aether-theme="dark"
  data-aether-density="comfortable"
></html>
```

| Atributo               | Valores                                                |
| ---------------------- | ------------------------------------------------------ |
| `data-aether-language` | `glass` · `fun` · `mdl` · `minimal`                    |
| `data-aether-mode`     | `cartoon` · `editorial` · `geometric` · `pop` (só Fun) |
| `data-aether-theme`    | `dark` · `light`                                       |
| `data-aether-density`  | `comfortable` · `compact`                              |

Regras da casa:

- Componente visual é `aet-*`. Só use componente/atributo/variante que existe no
  manifest do pacote (`aether-ds/manifest`) — não invente variante.
- `src/styles.css` é **só layout**, com tokens semânticos (`var(--aet-color-surface)`,
  `var(--aet-space-4)`). Hex literal onde existe token é drift e regressão.
- O pacote não traz tipos TS: `src/aether.d.ts` declara os imports e `src/aether-jsx.d.ts` os elementos usados no JSX.
  Ao usar um `aet-*` novo, adicione a declaração dele lá (atributos conforme o manifest).
- `import 'aether-ds'` registra **todos** os componentes (o pacote não exporta por
  componente): o build inicial fica em ~614 kB minificado (~154 kB gzip) + ~81 kB de CSS.
  Se isso pesar, o caminho é code-splitting do app — não copiar componente para dentro.

## Por que não há estado global

Um único `useState` local resolve o caso. Quando houver estado de servidor, a regra é
adicionar TanStack Query — **não** um store global para dados remotos. Estado remoto e estado
de UI são problemas diferentes.

## Estrutura

```
index.html          atributos data-aether-* (linguagem/tema/densidade)
src/
├── main.tsx        bootstrap + imports do aether-ds
├── App.tsx         composição da página (dispara via lib/, não monta URL)
├── aether*.d.ts    tipos do pacote/elementos aet-* usados (o pacote não traz .d.ts)
├── lib/api.ts      único ponto de I/O + envelope de erro
└── styles.css      só layout, com tokens --aet-*
```

Gerado com `--with-ai`, entram também `src/lib/ai.ts`, `AI-INTEGRATION.md` e um
`vite.config.ts` com o proxy `/api/ai` para o AI Gateway (veja o `AI-INTEGRATION.md`).

## Quando NÃO usar

- Se você precisa de SSR/SEO e metadados dinâmicos, use o blueprint de **Next.js** (não este).
- Se o app é um painel interno com tabelas pesadas, avalie Angular antes: o template não traz
  data-grid nem formulários dinâmicos.
