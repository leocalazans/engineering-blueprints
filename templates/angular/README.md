# {{project_title}}

Gerado de [`engineering-blueprints/templates/angular`](../engineering-blueprints).

|           |                                                                           |
| --------- | ------------------------------------------------------------------------- |
| **Nível** | template                                                                  |
| **Stack** | Angular 20 (standalone + signals) · TypeScript 5.8 · AETHER (`aether-ds`) |
| **Node**  | ^20.19 \|\| ^22.12 \|\| >= 24 (exigência do Angular 20)                   |

Setup leve de propósito: `@angular/build:application` (esbuild) via `angular.json`,
sem SSR, sem NgModule, sem biblioteca de UI além do AETHER. `zone.js` está incluído
(polyfill clássico) — migrar para zoneless é passo consciente, não default escondido.

## O que vem pronto

- ✅ Standalone component + `ChangeDetectionStrategy.OnPush` + signals (sem NgRx)
- ✅ `provideHttpClient(withFetch(), withInterceptors([errorInterceptor]))`: o
  interceptor é o **único** lugar que traduz erro HTTP para `ApiError` (envelope do kernel)
- ✅ Serviço de domínio (`src/app/core/api.ts`) — componente nenhum injeta `HttpClient` direto
- ✅ Health check (`/api/healthz`, proxy de dev para `localhost:3000`) com estados
  `loading | ready | error` explícitos; subscription com `takeUntilDestroyed()`
- ✅ Interface no **AETHER** de verdade: dependência `aether-ds`, componentes `aet-*`
  liberados via `CUSTOM_ELEMENTS_SCHEMA`, tokens `--aet-*` via `@import` no
  `src/styles.css` — nenhum hex copiado
- ⬜ Router/features, formulários, auth, testes (`ng test` não está configurado),
  overlay `--with-ai` (sem overlay, o CLI gera só um `AI-INTEGRATION.md` de aviso)

Não há `.env`: Angular não lê `.env` em runtime. Config pública fica em
`src/app/core/config.ts`; o alvo do proxy de dev, em `src/proxy.conf.json`.

## Como rodar

```bash
npm install
npm run dev        # ng serve — http://localhost:4200
npm run typecheck  # ngc --noEmit (strictTemplates)
npm run build      # ng build -> dist/<projeto>/browser
```

Sem backend no ar, a tela mostra o erro no envelope — isso é intencional.

## Provado em 2026-12-23

`bp new app-angular --template=angular` → `npm install` (408 pacotes; Angular
20.3.36, `aether-ds` 1.6.0) → `npm run typecheck` verde → `npm run build` verde
(bundle inicial ~820 kB bruto / ~146 kB transfer estimado; o peso é Angular +
registro completo dos `aet-*`). Não há teste automatizado neste template ainda.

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
angular.json               builder @angular/build:application + dev-server c/ proxy
src/
├── index.html             atributos data-aether-* (linguagem/tema/densidade)
├── main.ts                bootstrap + provideHttpClient + registro dos aet-*
├── aether.d.ts            tipos do import do pacote (ele não traz .d.ts)
├── proxy.conf.json        /api -> http://localhost:3000 (dev)
├── styles.css             @import dos tokens/hosts do AETHER + só layout
└── app/
    ├── app.component.*    standalone, OnPush, signals, CUSTOM_ELEMENTS_SCHEMA
    └── core/
        ├── api.ts         ApiError + HealthReport + ApiService
        ├── config.ts      API_BASE_URL público
        └── error.interceptor.ts   envelope -> ApiError (único lugar)
```

## Quando NÃO usar

Angular brilha em formulários complexos, times grandes e ciclo de vida longo. Para um
produto pequeno de 2 pessoas, o custo de cerimônia é real — React ou Vue entregam antes.
