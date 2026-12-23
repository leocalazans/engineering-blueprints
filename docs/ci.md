# CI

## Decisão

| Opção               | Custo                  | Cartão?              | Status                              |
| ------------------- | ---------------------- | -------------------- | ----------------------------------- |
| GitHub Actions      | grátis em repo público | não                  | **bloqueado** (conta)               |
| **Azure Pipelines** | 1.800 min/mês grátis   | **não**              | **em uso**                          |
| GitLab CI           | 400 min/mês grátis     | **sim** (anti-abuso) | descartado                          |
| Jenkins             | servidor próprio       | não                  | descartado (você mantém o servidor) |
| Cirrus / AppVeyor   | grátis para OSS        | não                  | plano B                             |

O GitHub Actions **é** gratuito em repositório público. O erro
`The job was not started because your account is locked due to a billing issue` é da
**conta**, não do plano: existe alguma cobrança pendente ou método de pagamento inválido
registrado. Enquanto isso não é resolvido, `ci.yml` e `dependabot.yml` ficam desativados
(sufixo `.off`) — um X vermelho no README é pior que CI em outro lugar.

Jenkins não entra: CI hospedada é o ponto. Jenkins exige servidor ligado 24/7, plugins e
atualização de segurança — custo escondido maior que o benefício em um portfólio.

GitLab CI foi descartado por um detalhe prático: os shared runners exigem cartão de
crédito cadastrado (verificação de US$ 1, sem cobrança) para coibir mineração. Sem cartão,
não roda.

## O que roda (`azure-pipelines.yml`)

| Job              | Prova                                                                             |
| ---------------- | --------------------------------------------------------------------------------- |
| `verify`         | `npm ci` + `npm run verify` (typecheck e 92 testes) + smoke do `bp new --with-ai` |
| `template_build` | gera o projeto React e roda `npm install && npm run build` de verdade             |
| `infra`          | `terraform fmt -check` + `init -backend=false` + `validate` nos dois diretórios   |

Nada é marcado `✅` no README sem passar nesses jobs.

## Configuração (uma vez, ~3 minutos)

1. <https://dev.azure.com> → **Sign in** com a conta Microsoft → **New organization**
   (qualquer nome, região Brazil South serve).
2. Dentro da organização: **New project** → visibility **Public** → nome
   `engineering-blueprints`.
3. **Project settings → Service connections → New → GitHub** → autorize o GitHub e escolha
   o repositório `leocalazans/engineering-blueprints`.
4. **Pipelines → New pipeline → GitHub** → selecione o repositório →
   **Existing Azure Pipelines YAML file** → branch `main`, path `/azure-pipelines.yml` →
   **Run**.
5. Em **Pipelines → (o pipeline) → Settings**, ligue
   _"Limit building pull requests from forks"_ conforme sua preferência e mantenha
   **"Build pull requests"** habilitado: os checks aparecem no PR do GitHub.

O primeiro run já deve ficar verde; os três jobs são independentes.

## Badge

Depois do primeiro run, o badge é:

```markdown
[![CI](https://dev.azure.com/SEU_ORG/engineering-blueprints/_apis/build/status/leocalazans.engineering-blueprints?branchName=main)](https://dev.azure.com/SEU_ORG/engineering-blueprints/_build/latest?definitionId=1&branchName=main)
```

Troque `SEU_ORG` e `definitionId` pelos valores reais (o id aparece na URL do pipeline).

## Quando o GitHub Actions voltar

1. `git mv .github/workflows/ci.yml.off .github/workflows/ci.yml`
2. `git mv .github/dependabot.yml.off .github/dependabot.yml`
3. Aplique em lote as atualizações que os PRs do Dependabot pediam (foram fechados);
   `@vitejs/plugin-react@6` e `vite@8` são **major** — rode `npm run build` no template
   gerado antes de aceitar.
4. Ative branch protection em `main`: _require status checks_ + _require PR_.
5. Opcional: mantenha o Azure como segundo gate. Dois provedores independentes provam que
   o pipeline não depende de um fornecedor — coerente com o resto do repositório.

## Gate local (sempre ativo)

```bash
npm run verify          # typecheck + todos os testes
npm run setup:hooks     # git config core.hooksPath .githooks
```

Com o hook instalado, `git push` roda `npm run verify` antes de sair. É o que garante que
o `main` não recebe commit quebrado enquanto a CI hospedada estiver fora do ar.
