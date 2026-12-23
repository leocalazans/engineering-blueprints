# AGENTS.md — {{project_title}} (Angular)

Status: **stub especificado (📐)** — só manifesto, README e este arquivo; nenhum código. Não afirme que o template roda.

## Invariantes

1. Standalone components. Não crie `NgModule` novo.
2. `provideHttpClient(withInterceptors([errorInterceptor]))` — o interceptor é o **único**
   lugar que traduz resposta de erro em `ApiError`.
3. Nenhum componente injeta `HttpClient` direto: use o serviço de domínio.
4. Signals para estado; `BehaviorSubject` só em integração legada.
5. Subscriptions sempre com `takeUntilDestroyed()`.

## Verificação

```bash
npx ng build
npx ng test --watch=false
```
