# aws/network

VPC com sub-redes públicas/privadas em ≥ 2 AZs, NAT, endpoint S3 e flow logs.

|               |                                                                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cloud**     | AWS                                                                                                                                                 |
| **Status**    | 🚧 código Terraform completo do módulo; validado com `terraform fmt -check` + `validate` no CI (sem `apply` em conta real, sem teste de integração) |
| **Terraform** | >= 1.6 · provider aws ~> 5.60                                                                                                                       |
| **Custo**     | ~US$ 32/mês com 1 NAT (sa-east-1) — NAT é o item caro; `single_nat_gateway=false` dobra                                                             |

## Uso

```hcl
module "network" {
  source = "../../modules/aws/network"

  name = "bp-dev"
  cidr = "10.0.0.0/16"
  az_count = 2

  single_nat_gateway = true   # dev
  tags = { Environment = "dev", Owner = "platform" }
}
```

## Inputs

| Nome                      | Tipo        | Default       | Descrição                      |
| ------------------------- | ----------- | ------------- | ------------------------------ |
| `name`                    | string      | —             | prefixo `<projeto>-<ambiente>` |
| `cidr`                    | string      | `10.0.0.0/16` | CIDR da VPC                    |
| `az_count`                | number      | `2`           | 2–4 AZs                        |
| `subnet_newbits`          | number      | `8`           | bits extras ao dividir o CIDR  |
| `single_nat_gateway`      | bool        | `true`        | `false` em produção            |
| `enable_flow_logs`        | bool        | `true`        | flow logs no CloudWatch        |
| `flow_log_retention_days` | number      | `14`          | retenção                       |
| `tags`                    | map(string) | `{}`          | tags                           |

## Outputs

`network_id`, `network_cidr`, `public_subnet_ids`, `private_subnet_ids`,
`availability_zones`, `nat_gateway_ids`, `flow_log_group_name`.

## Decisões

- `map_public_ip_on_launch = false`: IP público é exceção explícita (ALB/NAT), não padrão.
- Flow logs em `REJECT`: custo menor, sinal maior (é o que se investiga).
- Endpoint Gateway de S3: tráfego de objetos não paga NAT.
- Sem NAT por AZ quando `single_nat_gateway=true`: aceitamos perder saída em uma AZ em dev.

## Limitações

- Não cria `aws_default_security_group` fechado — faça no stack. (Não há ADR sobre isso ainda; o ADR-0003 existente trata de mensagem canônica multicanal.)
- Sem IPv6.
- Não gerencia VPC peering/Transit Gateway.
