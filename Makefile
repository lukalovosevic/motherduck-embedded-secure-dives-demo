# SeaTrace: one command per phase. `make deploy` runs them all, in order:
#   apply       Terraform: MotherDuck platform (tenant accounts, Duckling sizing,
#               database + seed data, shares, secure views, grants) and AWS base
#   dives       Blueprints: deploy the 5 Dives and their tenant read grants, with
#               the share URLs Terraform created
#   image       build the app image, push it to ECR, record its tag for Terraform
#   apply       Terraform again: App Runner, now with the image and the Dive IDs
#
# Needs: MOTHERDUCK_TOKEN (an org-admin token of the target MotherDuck org),
# AWS credentials, terraform, duckdb, docker, python3.10+.

.DEFAULT_GOAL := help
SHELL := /bin/bash

# Optional, gitignored: MOTHERDUCK_TOKEN=... in .env
-include .env
export MOTHERDUCK_TOKEN

TF          := terraform -chdir=infra/terraform
CLI_VERSION := 0.11.1
BP          := .venv/bin/md-blueprints
AWS_REGION  ?= us-east-1
export AWS_REGION
# Terraform's MotherDuck provider: SQL resources use MOTHERDUCK_TOKEN, org REST
# resources MOTHERDUCK_ADMIN_TOKEN. In this demo both are the same platform token.
export MOTHERDUCK_ADMIN_TOKEN ?= $(MOTHERDUCK_TOKEN)

.PHONY: help
help: ## List the targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-12s %s\n", $$1, $$2}'

.PHONY: check-token
check-token:
	@test -n "$$MOTHERDUCK_TOKEN" || { echo "Set MOTHERDUCK_TOKEN to an org-admin token of the target MotherDuck org." >&2; exit 1; }

$(BP):
	python3 -m venv .venv
	.venv/bin/pip install -q "md-blueprints @ git+https://github.com/motherduckdb/motherduck-blueprints.git@v$(CLI_VERSION)"

.PHONY: deploy
deploy: ## Everything, in order: apply, dives, image, apply
	$(MAKE) apply
	$(MAKE) dives
	$(MAKE) image
	$(MAKE) apply

.PHONY: init
init:
	$(TF) init -input=false

.PHONY: plan
plan: check-token init ## Terraform plan
	$(TF) plan

.PHONY: apply
apply: check-token init ## Terraform apply (MotherDuck platform + AWS)
	$(TF) apply $(TF_APPLY_FLAGS)

# motherduck.yml is committed with placeholder share URLs. The Blueprints targets
# fill in this org's URLs from Terraform, run, and put the placeholders back.
WITH_SHARE_URLS = python3 scripts/sync_share_urls.py >/dev/null && { $(1); s=$$?; python3 scripts/sync_share_urls.py --reset >/dev/null; exit $$s; }

.PHONY: share-urls
share-urls: ## Write this org's share URLs into motherduck.yml (make share-urls-reset undoes it)
	python3 scripts/sync_share_urls.py

.PHONY: share-urls-reset
share-urls-reset:
	python3 scripts/sync_share_urls.py --reset

.PHONY: dives
dives: check-token $(BP) ## Blueprints: deploy the Dives to prod (with tenant grants)
	@$(call WITH_SHARE_URLS,$(BP) deploy --target prod)

.PHONY: dives-plan
dives-plan: check-token $(BP) ## Blueprints: show what a Dive deploy would change
	@$(call WITH_SHARE_URLS,$(BP) plan --target prod)

.PHONY: image
image: ## Build and push the app image; records its tag for the next apply
	@repo=$$($(TF) output -raw ecr_repository_url) && tag=$$(date +%Y%m%d%H%M%S) && \
	  aws ecr get-login-password | docker login --username AWS --password-stdin "$${repo%%/*}" >/dev/null && \
	  docker build --platform linux/amd64 -t "$$repo:$$tag" app && docker push -q "$$repo:$$tag" && \
	  echo "image_tag = \"$$tag\"" > infra/terraform/image.auto.tfvars && echo "pushed $$repo:$$tag"

.PHONY: validate
validate: $(BP) ## Offline checks: Blueprints manifests, Terraform config
	$(BP) validate
	$(TF) init -backend=false -input=false >/dev/null && $(TF) validate

.PHONY: url
url: ## Print the app URL
	@$(TF) output -raw app_url; echo

.PHONY: destroy
destroy: check-token init ## Remove the AWS app and the MotherDuck platform (Dives: see README)
	$(TF) destroy
