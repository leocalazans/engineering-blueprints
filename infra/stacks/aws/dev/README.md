# aws/dev

Stack mínimo de fundação: VPC por ambiente, sem state remoto por padrão (dev local).

**Status: 🚧** — compõe só o módulo `network`; validado com `terraform validate` no CI,
nunca aplicado em conta real. Banco, storage e runtime não existem ainda (💤).

```bash
cp terraform.tfvars.example terraform.tfvars
terraform init
terraform plan
# terraform apply   # custo real: NAT gateway ~US$ 32/mês
```

## O que este stack NÃO faz

- Não cria banco, container nem storage — chega na Fase 4 com os módulos `database`,
  `object_storage`, `container_runtime`.
- Não cria state remoto: descomente o bloco `backend "s3"` em `versions.tf` e crie o bucket
  com versionamento + criptografia **antes** do primeiro apply em qualquer ambiente que importe.

## Ordem de evolução

```
network  →  database + object_storage  →  container_runtime  →  edge (ALB/DNS)
```
