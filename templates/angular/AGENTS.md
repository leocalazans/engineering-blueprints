# AGENTS.md — {{project_title}} (Angular)

Angular 20 standalone + signals + TS, builder esbuild (`@angular/build`), sem SSR.
Consome uma API que fala o envelope de erro de `@blueprints/kernel`.
Interface no AETHER (`aether-ds`, Web Components `aet-*`).

## Comandos

```bash
npm install
npm run typecheck   # ngc --noEmit -p tsconfig.app.json
npm run build       # ng build
npm run dev         # ng serve (proxy /api -> localhost:3000)
```

## Invariantes

1. Standalone components. Não crie `NgModule` novo.
2. `provideHttpClient(withInterceptors([errorInterceptor]))` — o interceptor é o
   **único** lugar que traduz resposta de erro em `ApiError`.
3. Nenhum componente injeta `HttpClient` direto: use o serviço de domínio
   (`src/app/core/api.ts`).
4. Signals para estado; `BehaviorSubject` só em integração legada.
5. Subscriptions sempre com `takeUntilDestroyed()`.
6. **Visual é AETHER**: `aet-*` do manifest do pacote (liberado via
   `CUSTOM_ELEMENTS_SCHEMA`), layout com `var(--aet-*)`, sem hex literal.
   Linguagem/tema/densidade são os atributos `data-aether-*` do `src/index.html`.
7. Config pública em `src/app/core/config.ts`. Angular não lê `.env` em runtime —
   não finja que lê; segredo nunca vai para o bundle.

## Proibido

- Recriar token/componente que o AETHER já entrega, ou colar hex do AETHER no CSS.
- Usar `aet-*`/variante sem conferir o manifest do pacote.
- Formato de erro paralelo ao envelope do kernel.
