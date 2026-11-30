# Angular Blueprint — {{project_title}}

> **Status: 📐 especificado.**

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
