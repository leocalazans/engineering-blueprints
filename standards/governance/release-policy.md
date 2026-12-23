# Release policy

## Cadência

Não há data fixa. Release acontece quando **uma fase do roadmap fecha com CI verde**.

## Pré-requisitos de release

- [ ] `npm run verify` verde
- [ ] matriz de status do `README.md` atualizada
- [ ] `CHANGELOG.md` com as seções do Keep a Changelog
- [ ] versões dos `package.json` alterados coerentes com SemVer
- [ ] `infra/*` com `terraform fmt -check` e `validate`
- [ ] nenhum `✅` sem teste

## Versionamento do monorepo

Tags no repositório (`vX.Y.Z`). O número reflete o pacote de maior impacto:

| Mudança                             | Tag   |
| ----------------------------------- | ----- |
| quebra de contrato do kernel/ai-sdk | major |
| novo módulo ou feature opt-in       | minor |
| correção                            | patch |

## Compatibilidade declarada

Uma tag promete: contratos públicos em `kernel` e `ai-sdk` permanecem válidos até a próxima major.
Templates não prometem compatibilidade de arquivo — prometem **comportamento** documentado.

## Suporte

| Versão           | Suporte                    |
| ---------------- | -------------------------- |
| latest           | completo                   |
| previous minor   | correções de segurança     |
| < previous minor | sem suporte (faça upgrade) |

## Rollback

Toda release documenta como reverter no `CHANGELOG.md` (tag anterior + migração inversa
quando houver mudança de contrato).
