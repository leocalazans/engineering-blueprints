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
3. Se `--with-ai`, aplica `overlays/ai/` por cima (arquivos do overlay vencem os da base,
   ex.: `.env.example` e, no react, o `vite.config.ts` com o proxy do gateway).
4. Substitui tokens `{{project_name}}`, `{{project_title}}`, `{{project_slug}}`,
   `{{template}}`, `{{ai}}` nos arquivos de texto. `project_name`/`project_slug` são o
   nome do diretório slugificado (`Meu App` → `meu-app`), para o `package.json` gerado
   ser um nome de pacote npm válido.
5. Escreve `generated_at` / `with_ai` no `.blueprint.json` (proveniência) e mostra os próximos passos.

Todos os templates nascem consumindo o AETHER de verdade: dependência `aether-ds`
no `package.json` gerado, componentes `aet-*`, tokens `--aet-*` (zero hex literal) e
atributos `data-aether-*` no HTML/Blade — nenhum token copiado à mão. React, Vue,
Svelte e Angular são ✅ (install + build provados no projeto gerado); Laravel é 🚧
até o boot PHP ser provado numa máquina com PHP/composer (assets já provados).

## Manifesto

```json
{
  "name": "react",
  "status": "✅",
  "stack": "Vite 6 + React 19 + TS 5.8 + AETHER",
  "features": ["error-envelope", "health", "env", "aether-ds"],
  "overlays": { "ai": "overlays/ai" },
  "level": "template"
}
```

Campo opcional `next_steps` (array de strings, aceita os mesmos tokens): quando
presente, o `bp new` imprime esses passos em vez do padrão `cp .env.example` +
`npm install && npm run dev` — é o caso do Laravel (composer/artisan) e do Angular
(sem `.env`).

## Por que não usar um gerador genérico (Yeoman/cookiecutter)

Porque o valor aqui não é copiar arquivos: é copiar **junto** o contrato do kernel, o
`AGENTS.md`, o README com "quando não usar" e o design system irmão (AETHER, via
`aether-ds`). Um gerador genérico faria o usuário escolher 20 opções; `bp` escolhe o
padrão do ecossistema e deixa só as decisões que importam (`--with-ai`).

## Limitações conhecidas

- Sem `--features` granular ainda (roadmap Fase 2).
- Não instala dependências (proposital: você vê o passo; `--no-install` é aceito por
  compatibilidade e não muda nada). Quem prova que o gerado instala e builda é o CI
  do template (`npm install && npm run build` no projeto gerado).
- Não valida se o template builda — isso é papel do CI do template.
- `--force` sobrescreve por cima; arquivos removidos do template não são apagados do destino.
