# =============================================================================
# MotherDuck platform: everything the Dives run on.
#   Layer 1 (between tenants): one service account per tenant, its Duckling
#     sizing (hypertenancy), and share grants. Secure views take the tenant
#     from current_user via tenant_map.
#   Layer 2 (within a tenant): secure views read the embed session's token
#     context (role, regions) with session_context().
# The Dives themselves and their read grants are deployed by Blueprints.
# =============================================================================

locals {
  tenant_accounts = { for id, t in var.tenants : id => "seatrace_tenant_${id}" }
  db              = "main" # secure views resolve against the share's database and must not name one

  # Fail closed: an unset context key is NULL and matches nothing; '*' = all regions.
  region_filter = <<-SQL
    (session_context('regions') = '*'
     OR list_contains(TRY_CAST(session_context('regions') AS VARCHAR[]), %s))
  SQL

  # Same "who am I" view on every share, so every Dive can show both layers.
  my_access_query = <<-SQL
    SELECT t.tenant_id,
           current_user            AS service_account,
           session_context('role') AS role,
           CASE WHEN session_context('regions') = '*' THEN 'All regions'
                ELSE array_to_string(TRY_CAST(session_context('regions') AS VARCHAR[]), ', ') END AS regions,
           session_context('user') AS app_user
    FROM ${local.db}.tenant_map t
    WHERE t.username = current_user
      AND session_context('role') IS NOT NULL
  SQL
}

# ---- identities ---------------------------------------------------------------

resource "motherduck_service_account" "tenant" {
  for_each    = local.tenant_accounts
  username    = each.value
  description = "SeaTrace tenant ${var.tenants[each.key].name}: its users' embed sessions run as this account. No tokens of its own."
}

# Hypertenancy: each tenant's compute is sized (and billed) on its own.
resource "motherduck_duckling_config" "tenant" {
  for_each                   = local.tenant_accounts
  username                   = motherduck_service_account.tenant[each.key].username
  read_write_instance_size   = var.tenants[each.key].read_write_instance_size
  read_scaling_instance_size = var.tenants[each.key].read_scaling_instance_size
  read_scaling_flock_size    = var.tenants[each.key].read_scaling_flock_size
}

# The app backend's identity: mints embed sessions (needs the Admin role).
resource "motherduck_service_account" "embed_backend" {
  username    = "seatrace_embed_backend"
  description = "SeaTrace app backend: creates Dive embed sessions for tenant accounts."
}

resource "motherduck_role_grant" "embed_backend_admin" {
  role_name    = "admin"
  grantee_name = motherduck_service_account.embed_backend.username
}

resource "motherduck_access_token" "embed_backend" {
  username   = motherduck_service_account.embed_backend.username
  name       = "seatrace-app-embed-v1" # bump the suffix to rotate
  token_type = "read_write"
  depends_on = [motherduck_role_grant.embed_backend_admin]
}

# ---- data -----------------------------------------------------------------------

resource "motherduck_database" "seatrace" {
  name = var.database
}

# Dummy data. duckdb reads MOTHERDUCK_TOKEN from the environment.
resource "terraform_data" "seed" {
  triggers_replace = [filesha256("${path.module}/../../motherduck/seed.sql"), motherduck_database.seatrace.uuid]
  provisioner "local-exec" {
    command = "duckdb 'md:${var.database}' -f '${abspath("${path.module}/../../motherduck/seed.sql")}'"
  }
}

# Layer 1 policy: service account -> tenant. Never shared; read only inside
# secure views. The platform account itself maps to '*' (all tenants) so it can
# preview with a connection context.
resource "terraform_data" "tenant_map" {
  triggers_replace = [jsonencode(local.tenant_accounts), motherduck_database.seatrace.uuid]
  provisioner "local-exec" {
    command = <<-CMD
      duckdb 'md:${var.database}' -c "CREATE OR REPLACE TABLE tenant_map (username VARCHAR PRIMARY KEY, tenant_id VARCHAR NOT NULL);
      INSERT INTO tenant_map VALUES ${join(", ", [for id, sa in local.tenant_accounts : "('${sa}', '${id}')"])}, (current_user, '*');"
    CMD
  }
  depends_on = [terraform_data.seed]
}

# ---- shares (table-level security) + secure views (row/column level) ---------
# CREATE SHARE keeps its URL for life, and the Dives reference shares by URL:
# never let Terraform replace a share without updating motherduck.yml.

resource "motherduck_share" "public" {
  name            = "seatrace_public"
  source_database = motherduck_database.seatrace.name
  access          = "restricted"
  visibility      = "hidden"
  update_mode     = "automatic"
  include_pattern = ["main.ais_positions", "main.vessels", "main.regions"]
  depends_on      = [terraform_data.seed]
}

resource "motherduck_share" "fleet" {
  name            = "seatrace_fleet"
  source_database = motherduck_database.seatrace.name
  access          = "restricted"
  visibility      = "hidden"
  update_mode     = "automatic"
  include_pattern = ["main.voyages"]
  depends_on      = [terraform_data.seed]
}

resource "motherduck_share" "commercial" {
  name            = "seatrace_commercial"
  source_database = motherduck_database.seatrace.name
  access          = "restricted"
  visibility      = "hidden"
  update_mode     = "automatic"
  include_pattern = ["main.contracts"]
  depends_on      = [terraform_data.seed]
}

resource "motherduck_share" "nordic" {
  name            = "seatrace_nordic"
  source_database = motherduck_database.seatrace.name
  access          = "restricted"
  visibility      = "hidden"
  update_mode     = "automatic"
  include_pattern = ["main.nordic_emissions"]
  depends_on      = [terraform_data.seed]
}

resource "motherduck_share" "pacific" {
  name            = "seatrace_pacific"
  source_database = motherduck_database.seatrace.name
  access          = "restricted"
  visibility      = "hidden"
  update_mode     = "automatic"
  include_pattern = ["main.pacific_port_calls"]
  depends_on      = [terraform_data.seed]
}

locals {
  shares = {
    public     = motherduck_share.public
    fleet      = motherduck_share.fleet
    commercial = motherduck_share.commercial
    nordic     = motherduck_share.nordic
    pacific    = motherduck_share.pacific
  }
}

resource "motherduck_share_secure_view" "my_access" {
  for_each   = local.shares
  share      = each.value.name
  name       = "my_access"
  query      = local.my_access_query
  depends_on = [terraform_data.tenant_map]
}

# Live positions of the tenant's own fleet: tenant from identity, regions from context.
resource "motherduck_share_secure_view" "fleet_positions" {
  share      = motherduck_share.fleet.name
  name       = "fleet_positions"
  depends_on = [terraform_data.tenant_map]
  query      = <<-SQL
    SELECT a.mmsi, f.vessel_name, f.fleet_status, a.ts, a.region,
           a.lat, a.lon, a.sog_knots, a.cog_deg, a.nav_status
    FROM ${local.db}.ais_positions a
    JOIN ${local.db}.tenant_fleet f ON f.mmsi = a.mmsi
    JOIN ${local.db}.tenant_map t   ON t.username = current_user
    WHERE (t.tenant_id = '*' OR f.tenant_id = t.tenant_id)
      AND ${format(local.region_filter, "a.region")}
  SQL
}

# Voyages: RLS by tenant (identity) + region (context); CLS by role (context).
resource "motherduck_share_secure_view" "voyages" {
  share      = motherduck_share.fleet.name
  name       = "voyages"
  replaces   = true
  depends_on = [terraform_data.tenant_map]
  query      = <<-SQL
    SELECT v.voyage_id, v.mmsi, v.vessel_name, v.region,
           v.origin_port, v.destination_port, v.departure_date, v.eta_date,
           v.cargo_type, v.cargo_tonnes,
           CASE WHEN session_context('role') = 'fleet_manager' THEN v.consignee
                ELSE left(v.consignee, 1) || '••••••' END AS consignee,
           CASE WHEN session_context('role') = 'fleet_manager' THEN v.cargo_value_usd END AS cargo_value_usd,
           CASE WHEN session_context('role') = 'fleet_manager' THEN v.charter_rate_usd_day
                ELSE (floor(v.charter_rate_usd_day / 5000) * 5000)::INTEGER END AS charter_rate_usd_day,
           CASE WHEN session_context('role') = 'fleet_manager' THEN v.bunker_cost_usd END AS bunker_cost_usd,
           session_context('role') AS viewer_role
           -- tenant_id and ops_notes are left out: hidden for everyone
    FROM ${local.db}.voyages v
    JOIN ${local.db}.tenant_map t ON t.username = current_user
    WHERE (t.tenant_id = '*' OR v.tenant_id = t.tenant_id)
      AND ${format(local.region_filter, "v.region")}
  SQL
}

# Contracts: tenant from identity; rows only for fleet managers (context).
resource "motherduck_share_secure_view" "contracts" {
  share      = motherduck_share.commercial.name
  name       = "contracts"
  replaces   = true
  depends_on = [terraform_data.tenant_map]
  query      = <<-SQL
    SELECT c.contract_id, c.counterparty, c.contract_type, c.start_date,
           c.end_date, c.day_rate_usd, c.total_value_usd, c.margin_pct
    FROM ${local.db}.contracts c
    JOIN ${local.db}.tenant_map t ON t.username = current_user
    WHERE (t.tenant_id = '*' OR c.tenant_id = t.tenant_id)
      AND session_context('role') = 'fleet_manager'
  SQL
}

resource "motherduck_share_secure_view" "nordic_emissions" {
  share      = motherduck_share.nordic.name
  name       = "nordic_emissions"
  replaces   = true
  depends_on = [terraform_data.tenant_map]
  query      = <<-SQL
    SELECT e.mmsi, e.vessel_name, e.region, e.day, e.distance_nm, e.fuel_t,
           e.co2_t, e.in_eca_zone, e.cii_rating,
           CASE WHEN session_context('role') = 'fleet_manager' THEN e.fuel_cost_usd END AS fuel_cost_usd
    FROM ${local.db}.nordic_emissions e
    JOIN ${local.db}.tenant_map t ON t.username = current_user
    WHERE t.tenant_id IN ('nordic', '*')
      AND ${format(local.region_filter, "e.region")}
  SQL
}

resource "motherduck_share_secure_view" "pacific_port_calls" {
  share      = motherduck_share.pacific.name
  name       = "pacific_port_calls"
  replaces   = true
  depends_on = [terraform_data.tenant_map]
  query      = <<-SQL
    SELECT c.port_call_id, c.mmsi, c.vessel_name, c.region, c.port, c.arrival_ts,
           c.berth_wait_hours, c.reefer_plugs_used, c.temp_excursions,
           CASE WHEN session_context('role') = 'fleet_manager' THEN c.demurrage_usd END AS demurrage_usd
    FROM ${local.db}.pacific_port_calls c
    JOIN ${local.db}.tenant_map t ON t.username = current_user
    WHERE t.tenant_id IN ('pacific', '*')
      AND ${format(local.region_filter, "c.region")}
  SQL
}

# ---- grants: which tenant may attach which share ------------------------------

locals {
  # every tenant: public, fleet, commercial; plus its own custom share, if any
  share_grants = merge(
    { for pair in setproduct(keys(local.tenant_accounts), ["public", "fleet", "commercial"]) :
    "${pair[0]}/${pair[1]}" => { tenant = pair[0], share = pair[1] } },
    { for id in keys(local.tenant_accounts) : "${id}/${id}" => { tenant = id, share = id } if contains(keys(local.shares), id) },
  )
}

resource "motherduck_share_grant" "tenant" {
  for_each = local.share_grants
  share    = local.shares[each.value.share].name
  username = motherduck_service_account.tenant[each.value.tenant].username
}

# ---- Dive IDs (Dives are deployed by Blueprints; read them back for the app) ---

locals {
  dive_titles = {
    global_traffic     = "SeaTrace · Global Vessel Traffic"
    my_fleet           = "SeaTrace · My Fleet"
    voyage_economics   = "SeaTrace · Voyage Economics"
    nordic_emissions   = "Nordic Bulk · Emissions & CII"
    pacific_port_calls = "Pacific Reefer · Port Calls"
  }
}

data "motherduck_dives" "all" {
  limit = 1000
}
