# AGENTS.md — {{project_title}} (React)

## Contexto

SPA Vite + React 19 + TS. Sem SSR, sem router ainda. Consome uma API que fala o envelope
de erro de `@blueprints/kernel`. Interface no AETHER (`aether-ds`, Web Components `aet-*`).

## Comandos

```bash
npm install
npm run typecheck
npm run build
npm run dev
```

## Invariantes

1. **Um único ponto de `fetch`**: `src/lib/api.ts` (e `src/lib/ai.ts` no overlay de IA).
   Componente que chama `fetch` é regressão.
2. Erro de API é `ApiError` (com `code` e `request_id`). Não crie `{ message }` paralelo.
3. `App.tsx` compõe e dispara via `lib/`; não monta URL nem lê credencial. Quando a
   busca crescer, ela vira hook — não volta para o componente.
4. Estado remoto ≠ estado global. Não introduza store global para dados do servidor.
5. Segredo de provider de IA nunca no bundle: só `VITE_*` público.
6. **Visual é AETHER**: componente `aet-*` que existe no manifest do pacote
   (`aether-ds/manifest`), layout com tokens `var(--aet-*)`. Nada de hex literal,
   token copiado ou variante inventada. Linguagem/tema/densidade são os atributos
   `data-aether-*` do `index.html` (`glass|fun|mdl|minimal`, `dark|light`,
   `comfortable|compact`; `data-aether-mode` só no Fun) — trocar identidade é trocar
   atributo, não reescrever CSS.

## Mapa

| Caminho                                   | Responsabilidade                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| `index.html`                              | atributos `data-aether-*` (linguagem/tema/densidade)                   |
| `src/main.tsx`                            | bootstrap + imports do `aether-ds` (css, components.css, registro)     |
| `src/lib/api.ts`                          | HTTP, envelope de erro, health                                         |
| `src/App.tsx`                             | composição                                                             |
| `src/aether.d.ts` + `src/aether-jsx.d.ts` | tipos dos imports e JSX dos `aet-*` usados (o pacote não traz `.d.ts`) |
| `src/styles.css`                          | só layout, com tokens `--aet-*`                                        |

## Proibido

- `import.meta.env.VITE_*` fora de `lib/` ou `config`.
- `any` em resposta de API (parse com validação).
- `console.log` de payload de usuário.
- Recriar token/componente que o AETHER já entrega, ou colar hex do AETHER no CSS.
- Usar `aet-*`/variante sem conferir o manifest e declarar o tipo em `src/aether-jsx.d.ts`.
