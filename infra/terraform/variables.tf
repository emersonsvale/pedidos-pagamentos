variable "region" {
  type    = string
  default = "sa-east-1"
}

variable "environment" {
  description = "Homologação e produção usam contas AWS e states separados."
  type        = string
  default     = "production"
}

variable "domain" {
  description = "Endereço público da loja, usado no certificado."
  type        = string
}

variable "github_repository" {
  description = "Único repositório que pode publicar, no formato dono/nome."
  type        = string
}

variable "kubernetes_version" {
  type    = string
  default = "1.35"
}

variable "secrets_version" {
  description = "Aumente o número de um segredo para gerar outro valor no próximo apply."
  type        = object({ database = number, app = number })
  default     = { database = 1, app = 1 }
}
