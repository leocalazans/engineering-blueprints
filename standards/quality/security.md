# Segurança

## Segredos

- Só `.env.example` e `*.tfvars.example` são versionados. Nunca o valor real.
- `.env`, `*.tfstate`, `*.tfvars`, chaves privadas estão no `.gitignore` — verifique antes do PR.
- Em cloud: **Workload Identity / OIDC** para CI. Sem chave estática de longa duração.
- Rotação documentada por módulo de infra (`infra/*/README.md` → seção Secrets).

## Autenticação e autorização

- Claims seguem `packages/kernel/src/auth.ts`. `tenant_id` é **obrigatório** em qualquer recurso multi-tenant.
- Autorização por `scopes`, verificada no servidor. UI esconde botão; não autoriza nada.
- Toda consulta a banco em contexto multi-tenant filtra por `tenant_id` — teste de contrato cobre isso.

## Dados

- Segredos e tokens nunca em log. Use `redact()` do log do kernel.
- PII: minimizar coleta, documentar retenção, mascarar em log e em eval dataset.
- Upload: validar tipo real (magic bytes), tamanho e nome. Nunca usar o nome do arquivo como path.

## Dependências

- Dependabot/Renovate ativo (`.github/dependabot.yml`).
- `npm audit --omit=dev` precisa passar sem `high`/`critical`.
- Regra do kernel/ai-sdk: **zero dependência de runtime**. Cada dependência nova é um ADR.

## IA (quando aplicável)

- Prompt injection é dado, não instrução: conteúdo recuperado nunca vira comando de sistema.
- Chaves de provider ficam no gateway, nunca no cliente.
- Custo por requisição é limitado por tenant (`budget`) e registrado.
- Dados enviados a providers externos seguem política de retenção declarada no `ai/gateway`.

## Checklist de PR

- [ ] Nenhum segredo, token ou chave no diff
- [ ] Permissão verificada no servidor, não só na UI
- [ ] Query multi-tenant com `tenant_id`
- [ ] Entrada validada na borda
- [ ] Dependência nova justificada
