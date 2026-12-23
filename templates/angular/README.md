# Angular Blueprint — {{project_title}}

> **Status: 📐 especificado — stub honesto, sem app.**
>
> O que existe de verdade neste diretório: `.blueprint.json` (manifesto), este README
> (decisões + checklist) e `AGENTS.md` (invariantes). Não há `package.json`, código-fonte
> nem teste. `bp new --template angular` copia só esse esqueleto documentado — `npm install`
> e qualquer comando de dev/build **não** funcionam no projeto gerado até alguém
> implementar o checklist abaixo. Com `--with-ai`, o CLI gera apenas um
> `AI-INTEGRATION.md` de aviso (não há overlay de IA neste template).

## Decisões já tomadas

| Tema | Decisão | Por quê |
|---|---|---|
| Componentes | standalone + `ChangeDetectionStrategy.OnPush` | padrão moderno, sem NgModule |
| Estado | signals + `computed` | sem NgRx para dado de servidor |
| Estado remoto | `httpResource` / TanStack Query Angular | cache e invalidação prontos |
| HTTP | `HttpClient` + interceptor de erro | interceptor traduz para `ApiError` |
| Estrutura | `core/`, `shared/`, `features/<dominio>/` | feature-first, não type-first |
| Teste | Vitest (Angular 20) + Playwright | — |

## Estrutura planejada

```
src/app/
├── core/
│   ├── api/            # cliente + ApiError + interceptor
│   └── config/         # env tipado
├── shared/             # UI burra
└── features/
    └── health/
```

## O que falta para virar `✅`

- [ ] `angular.json`, `tsconfig`, `package.json` (Angular 20)
- [ ] `core/api/http.ts` + `errorInterceptor` mapeando para `ApiError`
- [ ] Feature `health` com 3 estados
- [ ] Overlay `--with-ai`: serviço com `Observable<StreamEvent>` e `takeUntilDestroyed`
- [ ] `ng build` + testes verdes no CI

## Quando NÃO usar

Angular brilha em formulários complexos, times grandes e ciclo de vida longo. Para um
produto pequeno de 2 pessoas, o custo de cerimônia é real — React ou Vue entregam antes.
