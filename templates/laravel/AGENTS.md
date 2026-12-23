# AGENTS.md — {{project_title}} (Laravel)

Status: **stub especificado (📐)** — só manifesto, README e este arquivo; nenhum código. Não afirme que o template roda.

## Invariantes

1. Controller não contém regra de negócio: chama `Domain/<Contexto>/Actions`.
2. Todo erro HTTP passa por `ApiExceptionRenderer` → envelope do kernel
   (`error.code`, `error.request_id`, `error.retryable`). Não use `response()->json(['message' => ...])`.
3. Toda query passa pelo global scope de tenant. Query sem `tenant_id` é bug, não estilo.
4. Validação na Form Request; regra de domínio na Action.
5. Evento de domínio ≠ evento de integração. Integração publica via outbox, não no `dispatch` direto.
6. Nada de `env()` fora de `config/`.

## Verificação

```bash
./vendor/bin/pint --test
./vendor/bin/phpstan analyse
php artisan test
```
