# Standards

A camada **Foundation**: o que vale para todos os módulos, independente de linguagem.

Estes documentos são curtos de propósito. Se uma regra não cabe em 5 linhas, ela provavelmente
é uma decisão de arquitetura e pertence a um [ADR](../docs/adr).

Status: ✅ como documentação (os 12 documentos abaixo existem). Não há workflow de CI
reutilizável aqui dentro — o CI do repositório é o `azure-pipelines.yml` da raiz
(ver [`docs/ci.md`](../docs/ci.md)); os templates de documentação apenas o referenciam.

| Área         | Documento                                                                                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Convenções   | [naming](./conventions/naming.md) · [commits](./conventions/commits.md) · [git-flow](./conventions/git-flow.md) · [versionamento](./conventions/versioning.md)  |
| Qualidade    | [testes](./quality/testing.md) · [segurança](./quality/security.md) · [code review](./quality/code-review.md)                                                   |
| Documentação | [README.template](./documentation/README.template.md) · [AGENTS.template](./documentation/AGENTS.template.md) · [ADR.template](./documentation/ADR.template.md) |
| Governança   | [contributing](./governance/contributing.md) · [release policy](./governance/release-policy.md)                                                                 |

## Níveis de exigência

Nem todo módulo precisa de tudo. O nível é declarado no `README.md` do módulo.

| Nível       | Exige                                                   | Exemplos              |
| ----------- | ------------------------------------------------------- | --------------------- |
| `core`      | Kernel + testes + ADR + CI verde                        | `packages/*`          |
| `template`  | Core + app executável + Docker + `.blueprint.json`      | `templates/*`         |
| `reference` | Core + diagrama + ADR + exemplo que roda                | `architecture/*`      |
| `iac`       | `terraform fmt` + `validate` + state remoto documentado | `infra/*`             |
| `stub`      | README com propósito, contrato e "o que falta"          | honestidade explícita |
