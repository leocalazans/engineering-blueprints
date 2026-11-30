# AGENTS.md — {{project_title}} (React)

## Contexto

SPA Vite + React 19 + TS. Sem SSR, sem router ainda. Consome uma API que fala o envelope
de erro de `@blueprints/kernel`.

## Comandos

```bash
npm install
npm run typecheck
npm run build
npm run dev
```

## Invariantes

1. **Um único ponto de `fetch`**: `src/lib/api.ts`. Componente que chama `fetch` é regressão.
2. Erro de API é `ApiError` (com `code` e `request_id`). Não crie `{ message }` paralelo.
3. `App.tsx` compõe; não busca dados. Busca vive em hook/loader.
4. Estado remoto ≠ estado global. Não introduza store global para dados do servidor.
5. Segredo de provider de IA nunca no bundle: só `VITE_*` público.

## Mapa

| Caminho | Responsabilidade |
|---|---|
| `src/lib/api.ts` | HTTP, envelope de erro, health |
| `src/App.tsx` | composição |
| `src/styles.css` | tokens visuais |

## Proibido

- `import.meta.env.VITE_*` fora de `lib/` ou `config`.
- `any` em resposta de API (parse com validação).
- `console.log` de payload de usuário.
