# Vue Blueprint — {{project_title}}

> **Status: 📐 especificado — stub honesto, sem app.**
>
> O que existe de verdade neste diretório: `.blueprint.json` (manifesto), este README
> (decisões + checklist) e `AGENTS.md` (invariantes). Não há `package.json`, código-fonte
> nem teste. `bp new --template vue` copia só esse esqueleto documentado — `npm install`
> e qualquer comando de dev/build **não** funcionam no projeto gerado até alguém
> implementar o checklist abaixo. Com `--with-ai`, o CLI gera apenas um
> `AI-INTEGRATION.md` de aviso (não há overlay de IA neste template). O manifesto e as regras existem; o app ainda não.

## Decisões já tomadas

| Tema | Decisão | Por quê |
|---|---|---|
| Build | Vite | mesmo pipeline do React; trocar só o framework |
| Estado remoto | TanStack Query (`vue-query`) | não usar Pinia para dados de servidor |
| Estado de UI | Pinia | só o que é do cliente (tema, sidebar, filtros) |
| I/O | `src/lib/api.ts` único | mesmo contrato de erro do kernel |
| Formatação | Prettier + ESLint flat | compartilhado com o resto do ecossistema |
| Teste | Vitest + Testing Library | runner nativo do Vite |

## Estrutura planejada

```
src/
├── main.ts
├── App.vue
├── lib/
│   ├── api.ts        # fetch único + envelope de erro
│   └── env.ts        # VITE_* tipado
├── stores/
│   └── ui.ts         # só estado de UI
└── views/
```

## O que falta para virar `✅`

- [ ] `package.json`, `vite.config.ts`, `tsconfig.json`
- [ ] `lib/api.ts` com `ApiError` (espelhar `templates/react/src/lib/api.ts`)
- [ ] Tela de health com estados `loading | ready | error`
- [ ] Overlay `--with-ai` com `streamChat` (composable `useChat`)
- [ ] Teste de componente verde no CI

## Quando NÃO usar

Se o time já domina React, o ganho de DX do Vue não compensa manter dois ecossistemas —
consistência vale mais que preferência.
