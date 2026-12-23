# AGENTS.md — {{project_title}} (Laravel)

Laravel 12 + PHP 8.2+ + Blade + Vite. Status **🚧**: assets provados com build
real; boot PHP ainda sem prova (ver README — não afirme que roda até a checklist
de lá passar numa máquina com PHP/composer).
Interface no AETHER (`aether-ds`, Web Components `aet-*`) via Blade + Vite.

## Comandos

```bash
composer install && cp .env.example .env && php artisan key:generate
touch database/database.sqlite
npm install && npm run build
php artisan serve
```

## Invariantes

1. Controller não contém regra de negócio: chama `Domain/<Contexto>/Actions`
   (quando o domínio nascer; hoje só há o `HealthController`).
2. Todo erro de API passa por `App\Support\ApiExceptionRenderer` → envelope do
   kernel (`error.code`, `error.request_id`, `error.retryable`). Não use
   `response()->json(['message' => ...])`.
3. Validação na Form Request; regra de domínio na Action.
4. Nada de `env()` fora de `config/`.
5. **Visual é AETHER**: `aet-*` do manifest do pacote no Blade, layout com
   `var(--aet-*)` em `resources/css/app.css`, sem hex literal. Registro dos
   elementos em `resources/js/app.js` (único ponto de `fetch` do front).
   Linguagem/tema/densidade são os atributos `data-aether-*` do
   `resources/views/layouts/app.blade.php`.
6. Multi-tenant/auth/Pest são próximos passos documentados no README — não
   prometa o que o template ainda não tem.

## Proibido

- Recriar token/componente que o AETHER já entrega, ou colar hex do AETHER no CSS.
- Usar `aet-*`/variante sem conferir o manifest do pacote.
- Segredo em arquivo versionado (só `.env.example`).
