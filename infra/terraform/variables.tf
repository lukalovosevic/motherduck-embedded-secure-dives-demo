variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "app_name" {
  description = "Name of the App Runner service, ECR repository, secrets and IAM roles."
  type        = string
  default     = "seatrace-secure-dives-demo"
}

variable "database" {
  description = "MotherDuck database holding all SeaTrace data (created and seeded here)."
  type        = string
  default     = "seatrace"
}

# A tenant is one SeaTrace customer company. Each gets its own service account
# (its embed sessions run as it), its own Duckling sizing, and its own grants.
# Users and roles within a tenant need nothing here: they travel in the token context.
variable "tenants" {
  type = map(object({
    name                       = string
    read_write_instance_size   = optional(string, "pulse")
    read_scaling_instance_size = optional(string, "pulse")
    read_scaling_flock_size    = optional(number, 1)
  }))
  default = {
    nordic = {
      name                    = "Nordic Bulk Carriers"
      read_scaling_flock_size = 2 # a busier tenant gets more read replicas
    }
    pacific = {
      name = "Pacific Reefer Lines"
    }
  }
}

variable "image_tag" {
  description = "App image tag in ECR. Empty until `make image` has pushed one; the App Runner service is created only once it is set."
  type        = string
  default     = ""
}
