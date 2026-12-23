# AGENTS.md — {{project_title}} (SvelteKit)

Status: **stub especificado (📐)** — só manifesto, README e este arquivo; nenhum código. Não afirme que o template roda. Regras que valem para qualquer implementação deste template.

## Invariantes

1. Chave de provider/gateway só em `$env/dynamic/private`. Jamais em `$env/static/public`.
2. Chamada ao gateway de IA acontece em `+server.ts` (proxy), não no componente.
3. `src/lib/api.ts` é o único ponto de `fetch` no cliente.
4. Erro sempre no envelope do kernel; `+error.svelte` só renderiza, não inventa formato.
5. Runes (`$state`, `$derived`) — não use store legado em código novo.

## Verificação

```bash
npm run check
npm run build
npx playwright test
```
