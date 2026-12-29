# Só os nós do cluster alcançam o banco e o broker.
resource "aws_security_group" "data" {
  name        = "${local.name}-data"
  description = "PostgreSQL e RabbitMQ, acessiveis apenas pelo cluster"
  vpc_id      = aws_vpc.main.id
}

resource "aws_vpc_security_group_ingress_rule" "data" {
  for_each                     = { postgres = 5432, rabbitmq = 5671 }
  security_group_id            = aws_security_group.data.id
  referenced_security_group_id = aws_eks_cluster.main.vpc_config[0].cluster_security_group_id
  ip_protocol                  = "tcp"
  from_port                    = each.value
  to_port                      = each.value
}

resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_db_instance" "main" {
  identifier                 = local.name
  engine                     = "postgres"
  engine_version             = "16"
  instance_class             = "db.t4g.small"
  allocated_storage          = 20
  max_allocated_storage      = 200
  storage_type               = "gp3"
  storage_encrypted          = true
  multi_az                   = true
  db_name                    = "pedidos"
  username                   = "app"
  password_wo                = ephemeral.random_password.database.result
  password_wo_version        = var.secrets_version.database
  db_subnet_group_name       = aws_db_subnet_group.main.name
  vpc_security_group_ids     = [aws_security_group.data.id]
  backup_retention_period    = 14
  auto_minor_version_upgrade = true
  deletion_protection        = true
  final_snapshot_identifier  = "${local.name}-final"
}

# Uma instância basta: com o broker fora, a loja vende e os eventos esperam na caixa de saída.
# Para várias, use CLUSTER_MULTI_AZ; as filas já são quorum.
resource "aws_mq_broker" "main" {
  broker_name                = local.name
  engine_type                = "RabbitMQ"
  engine_version             = "4.2"
  host_instance_type         = "mq.m7g.medium"
  deployment_mode            = "SINGLE_INSTANCE"
  subnet_ids                 = [aws_subnet.private[0].id]
  security_groups            = [aws_security_group.data.id]
  publicly_accessible        = false
  auto_minor_version_upgrade = true

  user {
    username = "app"
    password = random_password.broker.result
  }

  logs { general = true }
}
