variable "project" {
  description = "Nome do projeto."
  type        = string
  default     = "bp"
}

variable "environment" {
  description = "Ambiente."
  type        = string
  default     = "dev"
}

variable "region" {
  description = "Região AWS."
  type        = string
  default     = "sa-east-1"
}

variable "cidr" {
  description = "CIDR da VPC do ambiente."
  type        = string
  default     = "10.10.0.0/16"
}

variable "single_nat_gateway" {
  description = "NAT único (dev). Em prod use false."
  type        = bool
  default     = true
}
