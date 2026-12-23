# Infrastructure

IaC do ecossistema. Regra que faz isto valer a pena: **as cinco clouds expõem a mesma interface
de módulo**, e os stacks só compõem módulos — nunca criam recurso direto.

```
infra/
├── modules/<cloud>/<capacidade>/   # reutilizável, versionado, sem backend
└── stacks/<cloud>/<ambiente>/      # composição + backend + variáveis do ambiente
```

## Interface de módulo (contrato entre clouds)

Todo módulo de capacidade expõe, no mínimo:

| Capacidade          | Inputs obrigatórios                                  | Outputs obrigatórios                                    |
| ------------------- | ---------------------------------------------------- | ------------------------------------------------------- |
| `network`           | `name`, `cidr`, `az_count`                           | `network_id`, `public_subnet_ids`, `private_subnet_ids` |
| `database`          | `name`, `network_id`, `subnet_ids`, `instance_class` | `endpoint`, `port`, `secret_ref`                        |
| `object_storage`    | `name`                                               | `bucket`, `arn_or_id`                                   |
| `container_runtime` | `name`, `network_id`, `subnet_ids`                   | `cluster_id`, `endpoint`                                |

Isso é o que permite escrever um stack AWS hoje e um GCP depois **sem reescrever a aplicação**.

## Status

| Cloud   | network                    | database | object_storage | container_runtime |
| ------- | -------------------------- | -------- | -------------- | ----------------- |
| AWS     | 🚧 (`modules/aws/network`) | 💤       | 💤             | 💤                |
| GCP     | 💤                         | 💤       | 💤             | 💤                |
| Azure   | 💤                         | 💤       | 💤             | 💤                |
| OCI     | 💤                         | 💤       | 💤             | 💤                |
| Alibaba | 💤                         | 💤       | 💤             | 💤                |

💤 aqui significa: **o diretório nem existe** — só a interface de módulo acima está definida.
O único código Terraform do repositório é `modules/aws/network` e o stack `stacks/aws/dev`
que o compõe. Nenhum `apply` foi feito em conta real; a prova atual é `terraform fmt -check`

- `validate` no CI.

## Regras

1. `terraform fmt -check` e `terraform validate` verdes antes do PR.
2. Módulo **não** declara `backend` nem `provider` — quem declara é o stack.
3. Nada de `0.0.0.0/0` em security group de banco. Ponto.
4. State remoto obrigatório em qualquer stack que não seja `dev` local.
5. Recurso nomeado `<projeto>-<ambiente>-<recurso>` (ver `standards/conventions/naming.md`).
6. Segredo nunca em `.tfvars` versionado: use SSM/Secrets Manager e `data` source.

## Verificando localmente

```bash
cd infra/modules/aws/network
terraform init -backend=false
terraform validate
terraform fmt -check
```
