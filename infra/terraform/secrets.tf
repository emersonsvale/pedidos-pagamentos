# "ephemeral" e "_wo": o valor vai direto para a AWS e nunca é gravado no state.
ephemeral "random_password" "database" {
  length  = 40
  special = false
}

ephemeral "random_password" "order_token" {
  length  = 64
  special = false
}

ephemeral "random_password" "admin" {
  length  = 24
  special = false
}

# Exceção: o provider da AWS ainda não aceita senha write-only no Amazon MQ, então esta fica
# no state. Por isso o bucket do state é cifrado e de acesso restrito.
resource "random_password" "broker" {
  length  = 40
  special = false
}

resource "aws_secretsmanager_secret" "main" {
  # "pagsmile" nasce vazio: as credenciais do provedor são gravadas à mão.
  for_each    = toset(["database", "broker", "app", "pagsmile"])
  name        = "${local.name}/${each.value}"
  description = "Variaveis de ambiente da aplicacao, em JSON"
}

resource "aws_secretsmanager_secret_version" "database" {
  secret_id                = aws_secretsmanager_secret.main["database"].id
  secret_string_wo_version = var.secrets_version.database
  secret_string_wo = jsonencode({
    DATABASE_URL = "postgres://app:${ephemeral.random_password.database.result}@${aws_db_instance.main.endpoint}/pedidos?sslmode=verify-full"
  })
}

resource "aws_secretsmanager_secret_version" "app" {
  secret_id                = aws_secretsmanager_secret.main["app"].id
  secret_string_wo_version = var.secrets_version.app
  secret_string_wo = jsonencode({
    ORDER_TOKEN_SECRET = ephemeral.random_password.order_token.result
    ADMIN_EMAIL        = "admin@${var.domain}"
    ADMIN_PASSWORD     = ephemeral.random_password.admin.result
  })
}

resource "aws_secretsmanager_secret_version" "broker" {
  secret_id = aws_secretsmanager_secret.main["broker"].id
  secret_string = jsonencode({
    RABBITMQ_URL = replace(
      aws_mq_broker.main.instances[0].endpoints[0],
      "amqps://", "amqps://app:${random_password.broker.result}@",
    )
  })
}

# O External Secrets, e só ele, lê esses quatro segredos.
data "aws_iam_policy_document" "pod_trust" {
  statement {
    actions = ["sts:AssumeRole", "sts:TagSession"]
    principals {
      type        = "Service"
      identifiers = ["pods.eks.amazonaws.com"]
    }
  }
}

data "aws_iam_policy_document" "read_secrets" {
  statement {
    actions   = ["secretsmanager:GetSecretValue", "secretsmanager:DescribeSecret"]
    resources = values(aws_secretsmanager_secret.main)[*].arn
  }
}

resource "aws_iam_role" "external_secrets" {
  name               = "${local.name}-external-secrets"
  assume_role_policy = data.aws_iam_policy_document.pod_trust.json
}

resource "aws_iam_role_policy" "external_secrets" {
  role   = aws_iam_role.external_secrets.id
  policy = data.aws_iam_policy_document.read_secrets.json
}

resource "aws_eks_pod_identity_association" "external_secrets" {
  cluster_name    = aws_eks_cluster.main.name
  namespace       = "external-secrets"
  service_account = "external-secrets"
  role_arn        = aws_iam_role.external_secrets.arn
}
