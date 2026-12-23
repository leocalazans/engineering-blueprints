# Laravel Blueprint — {{project_title}}

> **Status: 📐 especificado — stub honesto, sem app.**
>
> O que existe de verdade neste diretório: `.blueprint.json` (manifesto), este README
> (decisões + checklist) e `AGENTS.md` (invariantes). Não há `composer.json`, código-fonte
> nem teste. `bp new --template laravel` copia só esse esqueleto documentado — `composer install`
> e qualquer comando de dev/build **não** funcionam no projeto gerado até alguém
> implementar o checklist abaixo. Com `--with-ai`, o CLI gera apenas um
> `AI-INTEGRATION.md` de aviso (não há overlay de IA neste template).

## Decisões já tomadas

| Tema | Decisão | Por quê |
|---|---|---|
| Arquitetura | modular monolith por domínio | o blueprint padrão do ecossistema |
| Erro | `bootstrap/app.php` + exception handler → envelope do kernel | um formato só |
| Auth | sessão Sanctum (cookie httpOnly) | SPA-first, sem token no localStorage |
| Multi-tenant | `tenant_id` em todas as tabelas + global scope | defesa contra IDOR por padrão |
| Fila | Redis + Horizon | jobs de IA e e-mail fora do request |
| Teste | Pest (unit + feature) | sintaxe melhor, mesmo PHPUnit |
| Estilo | Pint + PHPStan level 6 | — |

## Estrutura planejada

```
app/
├── Domain/<Contexto>/
│   ├── Actions/
│   ├── Models/
│   ├── Events/
│   └── Queries/
├── Http/
│   ├── Controllers/Api/V1/
│   ├── Middleware/ResolveTenant.php
│   └── Exceptions/ApiExceptionRenderer.php
└── Support/            # kernel ports (envelope, health, log)
```

## O que falta para virar `✅`

- [ ] `composer.json` + estrutura de domínio
- [ ] `ApiExceptionRenderer` emitindo exatamente o envelope do kernel
- [ ] `ResolveTenant` + global scope + teste de isolamento entre tenants
- [ ] Rotas `/api/v1/*`, `/healthz`, `/readyz`
- [ ] `Dockerfile` + `compose.yaml` (app, postgres, redis)
- [ ] Pest verde + PHPStan no CI
- [ ] Overlay `--with-ai`: Job + Action que chama o gateway e faz stream via SSE

## Quando NÃO usar

Se o workload é majoritariamente streaming/realtime de longa duração, PHP com FPM é o
lugar errado — use o blueprint event-driven com um serviço Node/Go.
