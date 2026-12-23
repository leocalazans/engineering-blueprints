# {{project_title}}

Gerado de [`engineering-blueprints/templates/laravel`](../engineering-blueprints).

|           |                                                               |
| --------- | ------------------------------------------------------------- |
| **Nível** | template — **🚧 código real, prova parcial** (ver abaixo)     |
| **Stack** | Laravel 12 · PHP 8.2+ · Blade · Vite 6 · AETHER (`aether-ds`) |
| **Banco** | SQLite por padrão (sessão/cache em arquivo, fila `sync`)      |

> **Status honesto:** os assets (Vite + AETHER) foram provados com build real.
> O lado PHP **não** foi executado no ambiente onde este template foi escrito
> (sem PHP/composer disponíveis) — a estrutura segue o esqueleto do Laravel 12,
> mas `composer install` + `artisan` ainda precisam da primeira prova numa
> máquina com PHP. Não trate como ✅ até rodar a checklist abaixo.

## O que vem pronto

- ✅ Blade (`resources/views/layouts/app.blade.php` + `welcome.blade.php`) com
  `@vite` e componentes `aet-*` do **AETHER**; atributos `data-aether-*` no `<html>`
- ✅ Assets via Vite + `laravel-vite-plugin`: `resources/js/app.js` registra os
  `aet-*`, `resources/css/app.css` importa tokens/hosts e faz só layout com
  `var(--aet-*)` — nenhum hex copiado
- ✅ Rotas: `GET /` (Blade), `GET /api/healthz` e `/api/readyz`
  (`HealthController`, formato de health do kernel; `uptime_s: 0` porque PHP por
  request não tem uptime honesto para reportar)
- ✅ Erro de API sempre no envelope do kernel via `App\Support\ApiExceptionRenderer`
  (registrado em `bootstrap/app.php`); front consome o envelope em `resources/js/app.js`,
  único ponto de `fetch`
- ✅ Config mínima de boot (`config/*.php` enxutos, sem segredo versionado)
- ⬜ Migrations/auth de verdade (só o model `User` mínimo p/ o guard resolver),
  multi-tenant, Sanctum, Horizon/Redis, Pest/PHPStan/Pint, Docker, overlay `--with-ai`
  (sem overlay, o CLI gera só um `AI-INTEGRATION.md` de aviso)

## Como rodar (máquina com PHP 8.2+ e composer)

```bash
composer install
cp .env.example .env
php artisan key:generate
touch database/database.sqlite
npm install
npm run build      # ou: npm run dev (Vite com HMR, junto do artisan serve)
php artisan serve  # http://localhost:8000
```

## O que foi provado em 2026-12-23 — e o que falta provar

Provado (ambiente sem PHP):

- `bp new app-laravel --template=laravel` gera a estrutura (42 arquivos, tokens
  substituídos, Blade `{{ config(...) }}` intacto).
- `npm install` (17 pacotes; `aether-ds` 1.6.0) + `npm run build` verde:
  `public/build/manifest.json` + CSS ~87 kB (tokens `--aet-*` presentes) +
  JS ~572 kB (registro completo dos `aet-*`).
- Sintaxe de todos os 21 arquivos PHP (incl. `artisan`) parseada sem erro com
  `php-parser` — prova de sintaxe, **não** de boot do Laravel.

Falta provar (onde: qualquer máquina/CI com PHP 8.2+ e composer):

```bash
composer install
cp .env.example .env && php artisan key:generate
touch database/database.sqlite
php artisan route:list          # /, api/healthz, api/readyz, up
php artisan serve &             # depois:
curl -i http://localhost:8000/              # 200, HTML com data-aether-* e assets do @vite
curl -i http://localhost:8000/api/healthz   # 200, JSON no formato do kernel
curl -i http://localhost:8000/api/nao-existe # 404 no envelope do kernel
```

Se algo falhar aí (config faltante, provider, etc.), o conserto entra neste
template e o status só vira ✅ com essa saída verde registrada.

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
app/
├── Http/Controllers/HealthController.php   health no formato do kernel
├── Models/User.php                         mínimo p/ guard web (sem migration ainda)
├── Providers/AppServiceProvider.php
└── Support/ApiExceptionRenderer.php        envelope de erro do kernel
bootstrap/app.php          rotas web/api + renderer de exceção da API
config/                    mínimo de boot (app, database, cache, session, ...)
resources/
├── css/app.css            @import tokens/hosts do AETHER + só layout
├── js/app.js              registro aet-* + fetch único do health (envelope)
└── views/                 layouts/app.blade.php (data-aether-*, @vite) + welcome
routes/web.php             GET /
routes/api.php             GET /api/healthz, /api/readyz
vite.config.js             laravel-vite-plugin (css + js)
```

## Quando NÃO usar

Se o workload é majoritariamente streaming/realtime de longa duração, PHP com FPM é o
lugar errado — use o blueprint event-driven com um serviço Node/Go.
