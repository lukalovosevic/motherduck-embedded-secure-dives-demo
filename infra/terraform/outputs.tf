output "share_urls" {
  description = "Share URLs the Dives mount; `make share-urls` writes them into motherduck.yml."
  value       = { for k, s in local.shares : k => s.url }
  sensitive   = true # the provider marks share URLs sensitive; `terraform output -json` still prints them
}

output "tenant_accounts" {
  value = local.tenant_accounts
}

output "dive_ids" {
  value = local.dive_ids
}

output "ecr_repository_url" {
  value = aws_ecr_repository.app.repository_url
}

output "app_url" {
  value = length(aws_apprunner_service.app) > 0 ? "https://${aws_apprunner_service.app[0].service_url}" : "(not deployed yet: run make image, then make apply)"
}
