# =============================================================================
# AWS: the SeaTrace web app on App Runner.
#   ECR (image) -> App Runner (HTTPS) <- Secrets Manager (embed token, session secret)
# The image is built and pushed by `make image`, which records its tag in
# image.auto.tfvars; the service is created on the next apply.
# =============================================================================

locals {
  # The Dives Blueprints deployed, looked up by title. Empty until `make dives`.
  # rows is sensitive as a whole (it includes share URLs), hence nonsensitive().
  dive_ids = {
    for key, title in local.dive_titles :
    key => try(one(nonsensitive([for d in data.motherduck_dives.all.rows : d.id if d.title == title])), "")
  }
  # Each Dive's mounts (alias + share URL) as declared in its blueprint.yml. An
  # embed session attaches only the resources passed in the request, so the app
  # sends these along with every embed-session call.
  dive_resources = {
    for key, title in local.dive_titles :
    key => try([
      for r in jsondecode(one(nonsensitive([for d in data.motherduck_dives.all.rows : d.required_resources if d.title == title]))) :
      { url = r.url, alias = r.alias }
    ], [])
  }
}

resource "aws_ecr_repository" "app" {
  name                 = var.app_name
  force_delete         = true
  image_tag_mutability = "MUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
}

# ---- secrets ----------------------------------------------------------------

resource "aws_secretsmanager_secret" "embed_token" {
  name                    = "${var.app_name}/motherduck-embed-token"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "embed_token" {
  secret_id     = aws_secretsmanager_secret.embed_token.id
  secret_string = motherduck_access_token.embed_backend.token
}

resource "random_password" "session" {
  length  = 64
  special = false
}

resource "aws_secretsmanager_secret" "session_secret" {
  name                    = "${var.app_name}/session-secret"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "session_secret" {
  secret_id     = aws_secretsmanager_secret.session_secret.id
  secret_string = random_password.session.result
}

# ---- IAM --------------------------------------------------------------------

resource "aws_iam_role" "ecr_access" {
  name = "${var.app_name}-ecr-access"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "build.apprunner.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy_attachment" "ecr_access" {
  role       = aws_iam_role.ecr_access.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSAppRunnerServicePolicyForECRAccess"
}

resource "aws_iam_role" "instance" {
  name = "${var.app_name}-instance"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "tasks.apprunner.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy" "read_secrets" {
  name = "read-secrets"
  role = aws_iam_role.instance.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "secretsmanager:GetSecretValue"
      Resource = [aws_secretsmanager_secret.embed_token.arn, aws_secretsmanager_secret.session_secret.arn]
    }]
  })
}

# ---- App Runner -------------------------------------------------------------

resource "aws_apprunner_service" "app" {
  count        = var.image_tag == "" ? 0 : 1
  service_name = var.app_name

  source_configuration {
    auto_deployments_enabled = false
    authentication_configuration {
      access_role_arn = aws_iam_role.ecr_access.arn
    }
    image_repository {
      image_identifier      = "${aws_ecr_repository.app.repository_url}:${var.image_tag}"
      image_repository_type = "ECR"
      image_configuration {
        port = "8080"
        runtime_environment_variables = {
          NODE_ENV = "production"
          # Which tenant account each tenant's sessions run as, and which Dive is which.
          TENANT_ACCOUNTS = jsonencode(local.tenant_accounts)
          DIVE_IDS        = jsonencode(local.dive_ids)
          DIVE_RESOURCES  = jsonencode(local.dive_resources)
        }
        runtime_environment_secrets = {
          MOTHERDUCK_EMBED_TOKEN = aws_secretsmanager_secret.embed_token.arn
          SESSION_SECRET         = aws_secretsmanager_secret.session_secret.arn
        }
      }
    }
  }

  instance_configuration {
    cpu               = "256"
    memory            = "512"
    instance_role_arn = aws_iam_role.instance.arn
  }

  health_check_configuration {
    protocol = "HTTP"
    path     = "/healthz"
  }

  depends_on = [aws_iam_role_policy_attachment.ecr_access, aws_iam_role_policy.read_secrets,
  aws_secretsmanager_secret_version.embed_token, aws_secretsmanager_secret_version.session_secret]
}
