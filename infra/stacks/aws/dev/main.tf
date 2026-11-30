locals {
  name = "${var.project}-${var.environment}"
}

module "network" {
  source = "../../../modules/aws/network"

  name               = local.name
  cidr               = var.cidr
  az_count           = 2
  single_nat_gateway = var.single_nat_gateway

  tags = {
    Environment = var.environment
    Layer       = "foundation"
  }
}

# Próximo passo (Fase 4): módulos de aplicação compostos sobre esta rede.
#
# module "database" {
#   source     = "../../../modules/aws/database"
#   name       = local.name
#   network_id = module.network.network_id
#   subnet_ids = module.network.private_subnet_ids
# }
#
# module "container_runtime" {
#   source     = "../../../modules/aws/container_runtime"
#   name       = local.name
#   network_id = module.network.network_id
#   subnet_ids = module.network.private_subnet_ids
# }
