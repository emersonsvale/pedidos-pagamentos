output "cluster_name" { value = aws_eks_cluster.main.name }
output "image_repository" { value = aws_ecr_repository.main.repository_url }
output "deploy_role_arn" { value = aws_iam_role.deploy.arn }
output "certificate_arn" { value = aws_acm_certificate.main.arn }

output "certificate_validation" {
  description = "Registros DNS que provam a posse do domínio."
  value       = aws_acm_certificate.main.domain_validation_options
}
