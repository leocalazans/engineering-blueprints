variable "name" {
  description = "Prefixo de nome dos recursos, no padrão <projeto>-<ambiente> (ex.: bp-dev)."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,30}$", var.name))
    error_message = "name deve ser kebab-case em minúsculas, começando por letra (2-31 chars)."
  }
}

variable "cidr" {
  description = "Bloco CIDR da VPC."
  type        = string
  default     = "10.0.0.0/16"

  validation {
    condition     = can(cidrnetmask(var.cidr))
    error_message = "cidr deve ser um bloco IPv4 válido (ex.: 10.0.0.0/16)."
  }
}

variable "az_count" {
  description = "Quantidade de zonas de disponibilidade a usar."
  type        = number
  default     = 2

  validation {
    condition     = var.az_count >= 2 && var.az_count <= 4
    error_message = "az_count deve estar entre 2 e 4 (alta disponibilidade mínima real)."
  }
}

variable "subnet_newbits" {
  description = "Bits adicionais ao dividir o CIDR da VPC em sub-redes."
  type        = number
  default     = 8
}

variable "single_nat_gateway" {
  description = "Usar um único NAT gateway (barato, mas sem HA de saída). Em produção, false."
  type        = bool
  default     = true
}

variable "enable_flow_logs" {
  description = "Habilitar VPC Flow Logs para CloudWatch."
  type        = bool
  default     = true
}

variable "flow_log_retention_days" {
  description = "Retenção dos logs de fluxo."
  type        = number
  default     = 14
}

variable "tags" {
  description = "Tags aplicadas a todos os recursos."
  type        = map(string)
  default     = {}
}
