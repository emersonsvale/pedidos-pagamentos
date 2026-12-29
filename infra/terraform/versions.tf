terraform {
  # 1.11 trouxe os argumentos write-only, que mantêm as senhas fora do state.
  required_version = ">= 1.11"

  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.75" }
    random = { source = "hashicorp/random", version = "~> 3.9" }
  }

  # Bucket e chave entram no init: terraform init -backend-config=backend.hcl
  backend "s3" {
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { project = "pedidos", environment = var.environment, managed-by = "terraform" }
  }
}
