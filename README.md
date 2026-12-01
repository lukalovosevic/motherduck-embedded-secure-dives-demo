# SeaTrace: embedded MotherDuck Dives with table, row & column level security

A small customer-facing analytics (CFA) demo. **SeaTrace** is a made-up logistics SaaS
that sells vessel-tracking data to shipping companies. It combines public AIS positions
with each customer company's own fleet, voyage and commercial data, and shows it in
**embedded MotherDuck Dives**.

**Naming:** a **tenant** is one SeaTrace customer company (Nordic Bulk Carriers, Pacific
Reefer Lines). **Users** belong to a tenant and have a role and regions.

The goal is to show how two users can open **the same Dive** and see different data,
using two MotherDuck features together:

- **Hypertenancy between tenants.** Each tenant gets its own service account, so its own
  compute (Ducklings), its own cost line and its own share and Dive grants.
- **Session context within a tenant.** Each embed session's token carries the user's role,
  regions and email, and secure views read them with `session_context(key)`.

Everything is deployed as code: **Terraform** builds the platform (MotherDuck and AWS),
**MotherDuck Blueprints** deploys the Dives.

The running app also has a shareable explainer at `/about`.

## Architecture

![Architecture: browser with the embedded Dive, the SeaTrace app on AWS App Runner minting embed sessions, and MotherDuck with one service account per tenant, shares, secure views and the source database](docs/architecture.png)

The numbers match the diagram:

1. **Sign in.** A user of a tenant signs in to the SeaTrace app.
2. **Two mappings.** The backend maps the user's tenant to that tenant's service account, and the
   user to a token context (role, regions, user).
3. **Mint an embed session.** The backend calls MotherDuck's embed-session API with the tenant
   account, the context and the Dive's mounts, using its admin token from AWS Secrets Manager.
4. **Session returned.** MotherDuck returns a short-lived session with a read-scaling token for the
   tenant account, carrying the context.
5. **Iframe.** The page loads the Dive in a sandboxed iframe, with the session in the URL fragment.
6. **Queries run as the tenant.** Every query runs on the tenant's own Ducklings, as the tenant's
   service account, with the context attached.
7. **Shares → secure views → tables.** Share grants decide which tables the tenant can attach at all;
   secure views filter rows and mask columns using `current_user` (the tenant) and `session_context()`
   (the user).

The **TF** and **BP** tags show what Terraform and Blueprints deploy. The diagram is generated
by [`docs/make_diagram.py`](docs/make_diagram.py); open
[`docs/architecture.excalidraw`](docs/architecture.excalidraw) in [excalidraw.com](https://excalidraw.com)
to edit it.

## The scenario

| Tenant | User | Role | What they may see |
|---|---|---|---|
| Nordic Bulk Carriers | anna@nordicbulk.com | Fleet Manager | all Nordic vessels and regions, full commercials, contracts |
| Nordic Bulk Carriers | erik@nordicbulk.com | Ops Analyst | North Sea and Baltic only, commercials masked, **no contracts** |
| Pacific Reefer Lines | kenji@pacificreefer.com | Fleet Manager | all Pacific vessels and regions, full commercials, contracts |
| Pacific Reefer Lines | mei@pacificreefer.com | Ops Analyst | East Asia only, commercials masked, **no contracts** |

The password for every user is `duck`. The ⓘ button next to each user on the login screen
shows that user's service account and token context. Anna and Erik share the service account
`seatrace_tenant_nordic`; Kenji and Mei share `seatrace_tenant_pacific`.

| Dive | Scope | Demonstrates |
|---|---|---|
| Global Vessel Traffic | shared | public data, identical for everyone |
| My Fleet | shared | **RLS** (tenant from identity, regions from context) and **CLS** (masked, hidden or banded columns) |
| Voyage Economics | shared | **RLS by role**: the `contracts` view returns rows only to fleet managers |
| Emissions & CII | custom (Nordic) | **TLS** (share and Dive granted only to Nordic's account) + RLS/CLS |
| Reefer Port Calls | custom (Pacific) | **TLS** (share and Dive granted only to Pacific's account) + RLS/CLS |

Every Dive shows a banner with what MotherDuck resolved for the session: tenant, service
account, role, regions and user.

## How it works

1. **Two mappings in the app, both on the server** ([`app/config.js`](app/config.js)). The browser never chooses either.
   - **tenant → service account**, e.g. `nordic → seatrace_tenant_nordic`
   - **user → token context**, e.g. `erik@nordicbulk.com → {role: ops_analyst, regions: ["North Sea","Baltic Sea"], user, name}`
2. **Embed session per user.** The backend calls
   `POST https://api.motherduck.com/v1/dives/{dive_id}/embed-session` with
   `{"username": "seatrace_tenant_nordic", "context": {...}}`, using a backend token that is allowed
   to create embed sessions (Admin role). MotherDuck returns a short-lived session (max 24h) with a
   read-scaling token for the tenant's account, and stores the context on that token. Nobody can
   change the context after the session is minted.
3. **Iframe.** The page loads `https://embed-motherduck.com/sandbox/#session=…`. The
   session sits in the URL fragment, so it is never sent to a server or in a Referer header.
4. **Every Dive query runs as the tenant's service account**, so `current_user` is e.g.
   `seatrace_tenant_nordic`, and `session_context('role')` returns the user's role.
5. **Security is enforced in MotherDuck, not in the Dive code:**
   - **Table-level, between tenants:** data is exposed only through restricted **shares**.
     `include_pattern` decides which tables a share exposes, and share grants decide which
     tenant gets it. Nordic's account cannot even attach Pacific's custom share, and MotherDuck
     refuses to mint a session for Pacific's custom Dive as Nordic's account ("Could not find Dive").
   - **Row-level:** **secure views** take the tenant from **identity**
     (`JOIN tenant_map t ON t.username = current_user`) and the regions from the **token context**.
     The `contracts` view returns rows only when the context's role is `fleet_manager`.
   - **Column-level:** the same secure views mask by the context's role (`NULL`, initials-only, or a $5k
     band instead of the exact charter rate). Only `fleet_manager` sees real values. Columns left out
     of a secure view, like `tenant_id` and `ops_notes`, are hidden for everyone.
   - **Fail closed:** a context key that isn't set reads as `NULL`, which matches no row and unmasks
     no column. `'*'` means all regions; `NULL` never does. An unknown service account matches no
     `tenant_map` row. `tenant_map` is never in a share; a `my_access` secure view on every share
     lets every Dive show both layers in its banner.

The menu in the app also hides what a role can't use, but that is only for UX. The
**"Try anyway"** button on the locked *Voyage Economics* dashboard creates a real embed session
for the analyst. Its context still says `ops_analyst`, so MotherDuck returns no contracts and
masks cargo values.

### Why two layers?

The token context alone could do everything: one service account for all tenants, with the
tenant in the context. That is simpler, but:

- **The tenant boundary would be a few `WHERE` clauses.** One wrong or missing condition in any
  secure view would expose another tenant's data. Here the tenant comes from identity, so a
  bug in the context or a view can at worst show a user too much of **their own tenant's** data.
  Custom datasets and custom Dives aren't even granted to other tenants.
- **All tenants would share one Duckling pool.** One busy tenant slows the others, and cost
  can't be attributed or capped per tenant. With one account per tenant, each gets its own
  compute, sized per tenant in Terraform (`read_scaling_flock_size` etc.).

Service accounts alone need one account per (tenant, role, regions) combination, or per user
for per-user filtering. Splitting the work gives one service account per **tenant**, and any
number of users and roles within it.

| | One account per (tenant, role) | One account + context | **This demo: account per tenant + context** |
|---|---|---|---|
| Service accounts | tenants × roles (× attribute variants) | 1 | tenants |
| Boundary between tenants | grants + views | views only | grants + views on identity |
| Roles, regions, per-user filtering | new account per variation | context | context |
| Compute isolation | per profile | none, one shared pool | per tenant |
| Cost per tenant | yes, split across roles | no | yes |
| Adding a user or role | maybe a new account, grants, policy row | nothing in MotherDuck | nothing in MotherDuck |
| Adding a tenant | accounts × roles, grants, policy rows | a context value | one entry in `var.tenants` |

### Rules this demo follows

- **Set every key a policy reads** when minting ([`tokenContext()`](app/config.js)). A key the
  token leaves unset could be set by the client's connection context.
- **Never take the tenant from the context.** It comes from `current_user`.
- **No tokens for the tenant service accounts.** Their only credentials are embed sessions,
  whose context the backend sets. A read/write token for one could set its own connection context.
- **The context is fixed at mint.** An embed session lives up to 24h, so a changed role or region
  applies at the next mint. If changes must apply at the next query, put only the user in the
  context and look the rest up in a policy table keyed on `session_context('user')`.
- **`name` routes queries.** The context's `name` key is the session name, so one user's queries
  stay on the same Duckling of the tenant's pool, which keeps their cache warm. It allows only
  1–64 characters of `A-Z a-z 0-9 . _ -`, so the app derives it from the email (`erik_nordicbulk.com`).

## Deployed as code: Terraform + Blueprints

Every object has exactly one owner, following the
[Terraform + Blueprints guide](https://github.com/motherduckdb/terraform-provider-motherduck/blob/main/docs/guides/blueprints-deployment.md):

| Object | Owner | Where |
|---|---|---|
| Tenant service accounts, Duckling sizing per tenant | Terraform | `motherduck_service_account`, `motherduck_duckling_config` in [`motherduck.tf`](infra/terraform/motherduck.tf) |
| Backend account, its Admin role and token | Terraform | `motherduck_role_grant`, `motherduck_access_token` → AWS Secrets Manager |
| Database, seed data, `tenant_map` | Terraform | `motherduck_database`; [`seed.sql`](motherduck/seed.sql) and `tenant_map` via `duckdb` |
| Shares, secure views, share grants | Terraform | `motherduck_share`, `motherduck_share_secure_view`, `motherduck_share_grant` |
| The 5 Dives and who may open them | Blueprints | [`dives/*/blueprint.yml`](dives/my-fleet/blueprint.yml) (`grants.users`, authoritative) |
| App Runner, ECR, IAM, secrets | Terraform | [`aws.tf`](infra/terraform/aws.tf) |
| App image | `make image` | `docker build` + push to ECR |

How the tools pass information to each other:

- **Share URLs (Terraform → Blueprints).** Terraform outputs them, and the Dives mount them through
  `motherduck.yml` variables (`url: ${var.share_fleet}`). Share URLs differ per org, so the file is
  committed with placeholders: `make dives` writes this org's URLs in, deploys, and puts the
  placeholders back.
- **Dive IDs and mounts (Blueprints → app).** Terraform reads the deployed Dives back by title
  (`data.motherduck_dives`) and passes their IDs and declared mounts to App Runner as `DIVE_IDS`
  and `DIVE_RESOURCES`, along with `TENANT_ACCOUNTS`. The app sends each Dive's mounts in its
  embed-session call (see the gotcha below), so `blueprint.yml` stays the only place they're declared.
- **Identity.** For the demo, Terraform and Blueprints run with the same org-admin "platform"
  token, whose account owns the database, shares and Dives. In production, split them: an admin
  token only for the Terraform bootstrap (accounts, tokens, compute), and a non-admin writer
  service account for data and Dives, as in the Terraform guide.

Blueprints also gives **pull-request previews**: `md-blueprints deploy --branch <branch>` (or
the Blueprints GitHub Action) deploys branch-scoped draft copies of changed Dives. In this
repo they get no tenant grants (`targets.preview.grants.users: []`), so only the deployment
identity can open them.

## Deploy

Prerequisites: a MotherDuck **Business** org and an org-admin token for it, AWS credentials,
Terraform ≥ 1.6, DuckDB CLI ≥ 1.5.6, Docker, Python 3.10+.

```bash
echo 'MOTHERDUCK_TOKEN=<org-admin token>' > .env    # gitignored; or export it
make deploy                                          # 4 phases, in order:
#   make apply        Terraform: MotherDuck platform + AWS base
#   make dives        Blueprints: deploy the Dives + tenant grants (with Terraform's share URLs)
#   make image        build + push the app image
#   make apply        Terraform: App Runner with the image and Dive IDs
make url
```

`make help` lists all targets; `make validate` checks the manifests and Terraform offline.
Terraform state (local by default) contains tokens and share URLs: use an encrypted,
access-controlled backend for anything beyond a demo.

**Add a tenant:** add it to `var.tenants` (and its users to `app/config.js`), add its account to
the shared Dives' `grants.users`, then `make deploy`. A custom dataset for it also needs a table
in `seed.sql`, a share and secure view in `motherduck.tf`, and a Dive package.

**Preview as a user.** The platform account maps to `'*'` (all tenants) in `tenant_map`, so with a
connection context it sees what a user would:

```bash
# the context has to be set when the connection opens; values are taken literally (no URL decoding)
duckdb 'md:?session_context.role=ops_analyst&session_context.regions=["North Sea","Baltic Sea"]' <<'SQL'
ATTACH 'md:_share/seatrace_fleet/<uuid>' AS fleet_preview;
SELECT count(*) FROM fleet_preview.voyages;   -- 21, cargo values NULL
DETACH fleet_preview;   -- the attach persists in the workspace otherwise
SQL
```

**Run the app locally** (use `localhost`, not `127.0.0.1`):

```bash
cd app && npm install
MOTHERDUCK_EMBED_TOKEN=<backend token> \
DIVE_IDS="$(terraform -chdir=../infra/terraform output -json dive_ids)" \
TENANT_ACCOUNTS="$(terraform -chdir=../infra/terraform output -json tenant_accounts)" \
npm start   # http://localhost:8080
```

## Repository layout

```
infra/terraform/            Terraform: MotherDuck platform (motherduck.tf) + AWS (aws.tf)
motherduck/seed.sql         dummy data (deterministic): public AIS, private enrichment, custom datasets
motherduck.yml              Blueprints root config: targets, share URL variables
dives/<name>/blueprint.yml  one Blueprints package per Dive (mounts + tenant grants)
dives/<name>/src/dive.tsx   the Dive (React, @motherduck/react-sql-query, recharts)
app/                        Node/Express backend + vanilla JS frontend (login, dashboard, /about)
scripts/sync_share_urls.py  Terraform share URLs <-> motherduck.yml placeholders
Makefile                    make deploy / apply / dives / image / validate / destroy
docs/                       architecture.excalidraw / .png (generated by make_diagram.py), screenshots
```

## How this design scales

| Growth | What changes | Effort |
|---|---|---|
| More users in a tenant | nothing in MotherDuck: a different context at mint | free |
| More roles, regions or per-user attributes | the secure views read another context key; no new accounts | a view change |
| More tenants | one `var.tenants` entry (account, Duckling sizing, grants), plus a share and Dive per custom dataset | one PR |
| A large tenant | raise that tenant's Duckling sizing in `var.tenants`; optionally a database or share of its own | per tenant |

**Where the complexity is now:**

1. **The context schema is a contract** between the backend and the secure views. Renaming a key
   or changing the regions format has to change both. Fail-closed views turn mistakes into empty
   dashboards rather than leaks.
2. **Dives are tied to share URLs.** Recreating a share gives it a new URL; rerun `make dives`.
3. **Revocation and audit.** An embed session can't be revoked, and MotherDuck's query history
   shows the service account, so audit per end user comes from the app's logs (which record the
   context of every session minted).
4. **One high-privilege token.** The backend token (Admin role) can create a session for any
   account with any context. The backend code that builds both is the security perimeter.

## Gotchas found while building

- Embed sessions need a caller with the **Admin** role. `builder` returns
  `FORBIDDEN … dashboards.createEmbedSession`.
- **An embed session attaches only the resources its request passes.** A Dive deployed by
  Blueprints keeps its mounts as the version's required resources, not as `REQUIRED_DATABASES`
  in the source, and an embed session without `required_resources` then sees none of them
  ("Catalog "fleet" does not exist"). The backend therefore passes them explicitly.
- A new Dive is private: grant it to every account that embeds it (here: Blueprints
  `grants.users`), or the embed-session call returns `404 Could not find Dive`.
- The `name` context key rejects `@` (and anything outside `A-Z a-z 0-9 . _ -`) with a 400.
- `SET motherduck_session_context` after connecting fails ("can only be set during initialization");
  pass the context in the connection string instead.
- A secure view's query must not name a database (`main.voyages`, not `seatrace.main.voyages`);
  it resolves against the share's own database.
- The provider marks share URLs and the Dive list as sensitive, so Terraform outputs built from
  them need `sensitive = true` or `nonsensitive()`.
- Context values are strings. Lists travel as JSON (`["North Sea","Baltic Sea"]`), and
  `TRY_CAST(… AS VARCHAR[])` parses them; a malformed value becomes `NULL` and matches nothing.
- Make sure the tenant service accounts don't already have databases attached under the Dives'
  aliases (`fleet`, `ais`, …), or the attach conflicts.

## Tear down

```bash
make destroy   # App Runner, ECR, secrets, IAM + MotherDuck accounts, database, shares
```

Blueprints doesn't delete production Dives when their packages are removed. Delete the 5 Dives
in the MotherDuck UI (or with `motherduck dive delete`) after `make destroy`.

## License

[MIT](LICENSE)
