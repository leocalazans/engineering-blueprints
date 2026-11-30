# @blueprints/cli (`bp`)

Gerador. O que transforma um monorepo em algo que alguém de fato usa.

```bash
npm run bp -- list
npm run bp -- new ../meu-saas --template react --with-ai
npm run bp -- new ../api --template laravel
```

## Como funciona

1. Lê `templates/*/.blueprint.json` (o manifesto é o contrato do template com o CLI).
2. Copia o template — **sem** `overlays/`, `node_modules`, `.git`.
3. Se `--with-ai`, aplica `overlays/ai/` por cima.
4. Substitui tokens `{{project_name}}`, `{{project_title}}`, `{{project_slug}}`.
5. Escreve `generated_at` / `with_ai` no `.blueprint.json` (proveniência) e mostra os próximos passos.

## Manifesto

```json
{
  "name": "react",
  "status": "✅",
  "stack": "Vite 6 + React 19 + TypeScript 5.8",
  "features": ["error-envelope", "health", "env"],
  "overlays": { "ai": "overlays/ai" },
  "level": "template"
}
```

## Por que não usar um gerador genérico (Yeoman/cookiecutter)

Porque o valor aqui não é copiar arquivos: é copiar **junto** o contrato do kernel, o
`AGENTS.md`, o README com "quando não usar" e os tokens do AETHER. Um gerador genérico faria
o usuário escolher 20 opções; `bp` escolhe o padrão do ecossistema e deixa só as decisões que
importam (`--with-ai`).

## Limitações conhecidas

- Sem `--features` granular ainda (roadmap Fase 2).
- Não instala dependências (proposital: você vê o passo).
- Não valida se o template builda — isso é papel do CI do template.
