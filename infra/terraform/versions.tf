terraform {
  required_version = ">= 1.6"
  required_providers {
    motherduck = {
      source  = "motherduckdb/motherduck"
      version = "~> 0.4.4"
    }
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }
}

# Credentials come from the environment (see the Makefile):
#   MOTHERDUCK_TOKEN        SQL resources: database, shares, secure views, grants
#   MOTHERDUCK_ADMIN_TOKEN  org REST resources: service accounts, tokens, Duckling configs
# In this demo both are the same org-admin "platform" token. Its account owns
# the database and shares, and Blueprints deploys the Dives with it too.
provider "motherduck" {}

provider "aws" {
  region = var.aws_region
}
