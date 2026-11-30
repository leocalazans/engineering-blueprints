# {{project_title}}

Gerado de [`engineering-blueprints/templates/react`](../engineering-blueprints).

| | |
|---|---|
| **Nível** | template |
| **Stack** | Vite 6 · React 19 · TypeScript 5.8 |
| **Node** | >= 20 (dev) |

## O que vem pronto

- ✅ Cliente HTTP único em `src/lib/api.ts` — **nenhum componente** monta URL ou lê credencial
- ✅ Erro do backend tipado no envelope do `kernel` (`ApiError` com `code`, `request_id`, `details`)
- ✅ Health check (`/healthz`) com estados `loading | ready | error` explícitos
- ✅ Tokens visuais iniciais (prontos para trocar pelo AETHER)
- ⬜ Docker / CI local (próximo passo do template)
- ⬜ Auth (o front só consome `/api/v1/me`; a sessão vive no cookie httpOnly do backend)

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

## Por que não há estado global

Um único `useState` local resolve o caso. Quando houver estado de servidor, a regra é
adicionar TanStack Query — **não** um store global para dados remotos. Estado remoto e estado
de UI são problemas diferentes.

## Estrutura

```
src/
├── main.tsx        bootstrap
├── App.tsx         composição da página (sem fetch)
├── lib/api.ts      único ponto de I/O + envelope de erro
└── styles.css      tokens visuais
```

## Quando NÃO usar

- Se você precisa de SSR/SEO e metadados dinâmicos, use o blueprint de **Next.js** (não este).
- Se o app é um painel interno com tabelas pesadas, avalie Angular antes: o template não traz
  data-grid nem formulários dinâmicos.
