# Naming

## Vocabulário fixo (não invente sinônimos)

| Conceito        | Nome canônico       | Proibido                                  |
| --------------- | ------------------- | ----------------------------------------- |
| Inquilino       | `tenant_id`         | `companyId`, `orgId`, `workspaceId`       |
| Usuário         | `subject` / `sub`   | `userId`, `uid`                           |
| Permissão       | `scopes` (lista)    | `roles` como permissão, `perms`           |
| Pedido HTTP     | `request_id`        | `traceId` (é outra coisa), `rid`          |
| Erro de domínio | `code` (snake_case) | `errorCode`, `status`                     |
| Paginação       | `limit` + `cursor`  | `page`/`offset` (só onde cursor não cabe) |

## Arquivos e diretórios

- Diretórios: `kebab-case` (`fine-tuning-lab`, não `FineTuningLab`).
- Arquivos TS: `kebab-case.ts`; um tipo principal por arquivo.
- Testes: `*.test.ts` ao lado do código (`src/` ou `test/`, seja consistente no pacote).
- Documentos: `UPPER_SNAKE` apenas para arquivos de convenção (`README.md`, `AGENTS.md`, `ADR`).

## Código

- Tipos e interfaces: `PascalCase`, sem prefixo `I` (`UserClaims`, não `IUserClaims`).
- Funções e variáveis: `camelCase`, verbo no início (`readEnv`, `toEnvelope`, `hasScope`).
- Constantes de contrato: `UPPER_SNAKE` + `as const` (`ERROR_CODES`).
- Booleanos: prefixo `is`, `has`, `can`, `should`.
- Nada de abreviação obscura: `cfg` → `config`, `ctx` é aceitável só para contexto de request.

## Rotas HTTP

```
GET    /healthz          liveness  (sem auth, sem dependência externa)
GET    /readyz           readiness (checa dependências)
/api/v1/<recurso>        recurso no plural, kebab-case
/api/v1/<recurso>/{id}
```

- Versão no path (`/v1`) só em API pública. Serviço interno usa header quando evoluir.
- Erros nunca mudam de formato entre endpoints: sempre o envelope do `kernel`.

## Bancos e infraestrutura

- Tabelas: plural, snake_case (`users`, `tenant_invites`).
- Colunas de tempo: `created_at`, `updated_at`, `deleted_at` (soft delete explícito).
- Recursos cloud: `<projeto>-<ambiente>-<recurso>` (`bp-dev-net`, `bp-prod-rds`).
- Módulos Terraform: substantivo, singular, sem prefixo de cloud (`network`, não `aws_network_module`).
