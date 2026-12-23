# AGENTS.md — Engineering Blueprints

Instruções para agentes de IA (e humanos novos) que trabalham neste repositório.
Este arquivo é normativo. Se você é um agente, leia inteiro antes de editar.
Índice curto para IAs: [`llms.txt`](./llms.txt); regras completas: [`llms-full.txt`](./llms-full.txt);
skill de uso: [`skills/engineering-blueprints/SKILL.md`](./skills/engineering-blueprints/SKILL.md).
Se houver divergência entre esses arquivos e este, **este arquivo e o código vencem** — e corrija o divergente.

## O que este repositório é

Um monorepo de **padrões de engenharia**. Não é uma aplicação. Cada diretório de topo é uma
família (`standards`, `templates`, `architecture`, `infra`, `ai`) e cada item dentro dela tem
um `README.md` com status e um `AGENTS.md` local quando tem regras próprias.

## Comandos verificáveis

```bash
node -v                 # exige >= 24
npm install
npm run verify          # typecheck + testes de todos os workspaces  ← use isto antes de terminar
npm run bp -- list      # inspeciona o catálogo de templates
npm run bp -- new <dir> --template <nome> [--with-ai]
```

Nunca declare uma tarefa concluída só porque o arquivo foi escrito: **rode `npm run verify`**.

## Invariantes (não quebre)

1. **Um único envelope de erro.** `packages/kernel/src/errors.ts` é a fonte da verdade.
   Templates e serviços consomem esse contrato; não criem `{ erro: ... }`, `{ message: ... }`
   ou `{ success: false }` paralelos.
2. **Um único formato de health check.** `packages/kernel/src/health.ts`.
   Endpoint padrão: `GET /healthz` (liveness) e `GET /readyz` (dependências).
3. **Claims de auth têm o vocabulário de `packages/kernel/src/auth.ts`**: `sub`, `tenant_id`,
   `scopes`, `exp`, `iss`. Nada de `userId`/`companyId`/`roles` em paralelo.
4. **TypeScript sem emissão de sintaxe.** `erasableSyntaxOnly` está ligado: proibido `enum`,
   `namespace`, `private` em parâmetro de construtor, `declare` de classe. Use `as const` + union.
5. **Imports relativos com extensão `.ts`.** O runtime é `node --test` com type stripping.
   `import { x } from './y.ts'` — sem `.js`, sem alias.
6. **Zero dependência de runtime no `kernel` e no `ai-sdk`.** Só `node:*`.
7. **Nada de segredo em arquivo versionado.** Apenas `.env.example` e `*.tfvars.example`.
8. **Não edite `package-lock.json` à mão.**

## Onde as coisas vivem

| Preciso de…                              | Vá para                                  |
| ---------------------------------------- | ---------------------------------------- |
| contrato de erro / health / env / auth   | `packages/kernel/src/`                   |
| contrato e cliente do gateway de IA      | `packages/ai-sdk/src/`                   |
| regra de estilo, commit, release         | `standards/`                             |
| decisão arquitetural e "quando não usar" | `docs/adr/`                              |
| novo app inicial                         | `templates/<stack>/` + `.blueprint.json` |
| infraestrutura                           | `infra/modules/<cloud>/<capacidade>/`    |

## Como adicionar um módulo

1. Crie o diretório com `README.md` (propósito, status, inputs/outputs, como verificar).
2. Se for pacote: `package.json` com `"type": "module"`, `exports` apontando para `src/*.ts`,
   `scripts.test = "node --test"`, `tsconfig.json` estendendo `../../tsconfig.base.json`.
3. Registre o status no matriz do `README.md` raiz e no `ROADMAP.md`.
4. Se envolver decisão irreversível (banco, transporte, contrato público), escreva um ADR.

## O que você NÃO deve fazer

- Não "melhore" contratos públicos (envelope de erro, claims, schema de mensagem) sem ADR.
- Não introduza framework de teste (Jest/Vitest) nos pacotes: o padrão é `node:test`.
- Não adicione IA a um template por padrão. É opt-in (`--with-ai`).
- Não copie código de `kernel` para dentro de um template "para simplificar" — é exatamente
  o drift que o repositório existe para evitar.
- Não marque `✅` em algo sem teste verde.
- Não infle status em README/ROADMAP/`llms*.txt`: 📐 é especificação sem código, 💤 é só
  interface definida. Se um README promete o que não existe, corrija a promessa — não finja pronto.
- O design system irmão é o **AETHER**, publicado no npm como `aether-ds`
  (https://aether-ten-hazel.vercel.app). Não recrie tokens/componentes que ele já entrega;
  e não afirme integração com Vue/Svelte/Angular/Laravel sem código que a prove.
