# Git flow

Modelo enxuto: **trunk-based com branches curtas**. Sem `develop`, sem `release/*` de longa duração.

```
main ────●────●────●────●────────●────  (sempre verde, sempre publicável)
          \       /      \       /
           ●─●─● ●        ●─●─● ●         feature/* (horas, no máximo 2 dias)
```

## Branches

| Branch                 | De     | Para               | Vida                  |
| ---------------------- | ------ | ------------------ | --------------------- |
| `main`                 | —      | —                  | permanente, protegida |
| `feat/<escopo>-<slug>` | `main` | `main` (squash)    | ≤ 2 dias              |
| `fix/<slug>`           | `main` | `main` (squash)    | ≤ 1 dia               |
| `hotfix/<slug>`        | tag    | `main` + tag patch | imediato              |

## Regras da `main`

1. PR obrigatório, 1 aprovação (autoaprovação permitida só em repo de módulo único).
2. CI verde obrigatório: `typecheck`, `test`, `format:check`; em `infra/`, `terraform fmt -check` + `validate`.
3. Squash merge, histórico linear. Título do squash = título do commit.
4. Tag anotada em todo release (`v0.2.0`), nunca tag em commit que não passou no CI.

## Fluxo de release

```bash
# 1. prepara
npm run verify
# 2. versiona (atualiza CHANGELOG e versões nos package.json)
# 3. publica
git tag -a v0.2.0 -m "kernel: probe com timeout"
git push origin main --tags
```

## Trabalho com IA

- Um agente abre branch `feat/...` como qualquer pessoa. Não commita direto na `main`.
- O `AGENTS.md` é parte do contrato: se o agente precisa violar uma regra, isso vira PR
  em `standards/` ou ADR — não exceção silenciosa.
- Commits gerados por IA não têm co-autoria forjada; o autor é quem revisou.
