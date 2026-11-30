output "network_id" {
  description = "ID da VPC."
  value       = aws_vpc.this.id
}

output "network_cidr" {
  description = "CIDR da VPC."
  value       = aws_vpc.this.cidr_block
}

output "public_subnet_ids" {
  description = "Sub-redes públicas, em ordem de AZ."
  value       = aws_subnet.public[*].id
}

output "private_subnet_ids" {
  description = "Sub-redes privadas, em ordem de AZ."
  value       = aws_subnet.private[*].id
}

output "availability_zones" {
  description = "AZs utilizadas."
  value       = local.azs
}

output "nat_gateway_ids" {
  description = "NAT gateways criados (1 se single_nat_gateway)."
  value       = aws_nat_gateway.this[*].id
}

output "flow_log_group_name" {
  description = "Log group dos flow logs, ou null se desabilitado."
  value       = var.enable_flow_logs ? aws_cloudwatch_log_group.flow[0].name : null
}
