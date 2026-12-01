// ---------------------------------------------------------------------------
// Demo configuration: tenants, hardcoded users within them, the token context
// built from each user, and the Dive catalog.
//
// A tenant is one SeaTrace customer company. Users belong to a tenant.
// Two layers:
//   tenant -> service account   (identity: own compute, own share and Dive grants)
//   user   -> token context     (role, regions, email: filtering within a tenant)
//
// Tenant service accounts and Dive IDs are created by Terraform and Blueprints
// and reach the app as environment variables (TENANT_ACCOUNTS, DIVE_IDS,
// DIVE_RESOURCES, set by
// infra/terraform/aws.tf).
//
// In a real SaaS app the user table comes from your IdP (Cognito, Auth0, ...)
// and the attributes live in your app DB. The important point: the BROWSER
// NEVER CHOOSES the service account or the context — the backend derives both
// from the authenticated session.
// ---------------------------------------------------------------------------

const fromEnv = (name) => {
  try { return JSON.parse(process.env[name] || '{}'); } catch { return {}; }
};
const TENANT_ACCOUNTS = fromEnv('TENANT_ACCOUNTS'); // { nordic: 'seatrace_tenant_nordic', ... }
const DIVE_IDS = fromEnv('DIVE_IDS');               // { my_fleet: '<uuid>', ... }
// { my_fleet: [{ url: 'md:_share/...', alias: 'fleet' }], ... } — the mounts each
// Dive declares in its blueprint.yml. An embed session attaches only the
// resources its request passes, so the backend sends these every time.
const DIVE_RESOURCES = fromEnv('DIVE_RESOURCES');

export const TENANTS = {
  nordic: { id: 'nordic', name: 'Nordic Bulk Carriers', accent: '#6FC2FF' },
  pacific: { id: 'pacific', name: 'Pacific Reefer Lines', accent: '#16AA98' },
};
for (const t of Object.values(TENANTS)) t.serviceAccount = TENANT_ACCOUNTS[t.id] || `seatrace_tenant_${t.id}`;

export const ROLES = {
  fleet_manager: {
    label: 'Fleet Manager',
    description: 'All vessels & regions of the company, full commercials',
  },
  ops_analyst: {
    label: 'Ops Analyst',
    description: 'Subset of regions only, commercial columns masked, no contract data',
  },
};

// password for every demo user: "duck"
// regions: '*' = all regions of the tenant
// sees:    what MotherDuck should return for this user (shown on the login screen)
export const USERS = [
  { email: 'anna@nordicbulk.com',     name: 'Anna Lindqvist', tenant: 'nordic',  role: 'fleet_manager', regions: '*',
    sees: '10 vessels in all Nordic regions, full commercials, 6 contracts, fuel cost' },
  { email: 'erik@nordicbulk.com',     name: 'Erik Johansen',  tenant: 'nordic',  role: 'ops_analyst',   regions: ['North Sea', 'Baltic Sea'],
    sees: '7 vessels (North Sea, Baltic Sea), commercials masked, no contracts, fuel cost hidden' },
  { email: 'kenji@pacificreefer.com', name: 'Kenji Tanaka',   tenant: 'pacific', role: 'fleet_manager', regions: '*',
    sees: '10 vessels in all Pacific regions, full commercials, 6 contracts, demurrage' },
  { email: 'mei@pacificreefer.com',   name: 'Mei Chen',       tenant: 'pacific', role: 'ops_analyst',   regions: ['East Asia'],
    sees: '3 vessels (East Asia), commercials masked, no contracts, demurrage hidden' },
];
export const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'duck';

// The MotherDuck service account a user's embed sessions run as: their
// tenant's. The secure views take the tenant from it (current_user ->
// tenant_map), so nothing in the token context can move a user to another
// tenant.
export const serviceAccountFor = (user) => TENANTS[user.tenant].serviceAccount;

// The context stored on a user's embed session token, read by the secure views
// (infra/terraform/motherduck.tf) with session_context(key). Values are strings, so
// regions travels as a JSON list, or '*' for all. Set every key a policy reads:
// a key the token leaves unset could be set by the client.
//   name: the session name, so one user's queries stay on the same Duckling
//         of the tenant's read-scaling pool (cache affinity). MotherDuck
//         allows 1-64 characters of A-Z a-z 0-9 . _ - (no '@').
export const sessionName = (user) => user.email.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64);

export function tokenContext(user) {
  return {
    role: user.role,
    regions: user.regions === '*' ? '*' : JSON.stringify(user.regions),
    user: user.email,
    name: sessionName(user),
  };
}

export const regionsLabel = (user) => (user.regions === '*' ? 'All regions' : user.regions.join(', '));

// Dive catalog.
//   scope:    'shared' = available to all tenants, 'custom' = one tenant only
//   security: what the demo is meant to show
//   roles:    which roles see it in the menu (app-level gate; MotherDuck enforces
//             the same thing again in the secure views, on the token context)
const DIVE_CATALOG = [
  {
    key: 'global_traffic',
        title: 'Global Vessel Traffic',
    scope: 'shared',
    security: 'PUBLIC',
    note: 'Public AIS data — identical for every tenant. Only the access banner differs.',
    roles: ['fleet_manager', 'ops_analyst'],
  },
  {
    key: 'my_fleet',
        title: 'My Fleet',
    scope: 'shared',
    security: 'RLS + CLS',
    note: 'Same dive for everyone. Tenant from the service account; regions and masking from the token context — enforced by MotherDuck secure views.',
    roles: ['fleet_manager', 'ops_analyst'],
  },
  {
    key: 'voyage_economics',
        title: 'Voyage Economics',
    scope: 'shared',
    security: 'RLS by role',
    note: 'Reads the commercial share, whose contracts view returns rows only when the token context says fleet_manager.',
    roles: ['fleet_manager'],
  },
  {
    key: 'nordic_emissions',
        title: 'Emissions & CII',
    scope: 'custom',
    tenant: 'nordic',
    security: 'TLS + RLS + CLS',
    note: 'Share granted only to Nordic Bulk’s service account. Analysts: own regions, fuel cost hidden (token context).',
    roles: ['fleet_manager', 'ops_analyst'],
  },
  {
    key: 'pacific_port_calls',
        title: 'Reefer Port Calls',
    scope: 'custom',
    tenant: 'pacific',
    security: 'TLS + RLS + CLS',
    note: 'Share granted only to Pacific Reefer’s service account. Analysts: East Asia only, demurrage hidden (token context).',
    roles: ['fleet_manager', 'ops_analyst'],
  },
];

export const DIVES = DIVE_CATALOG.map((d) => ({
  ...d, diveId: DIVE_IDS[d.key] || '', resources: DIVE_RESOURCES[d.key] || [],
}));

// What a user may see in the menu.
//  - custom dives of other tenants are never listed (and never minted)
//  - shared dives the role lacks are listed as "locked" so the demo can
//    show that MotherDuck also blocks them at the data layer
export function menuFor(user) {
  return DIVES
    .filter((d) => d.scope === 'shared' || d.tenant === user.tenant)
    .map((d) => ({
      key: d.key,
      title: d.title,
      scope: d.scope,
      security: d.security,
      note: d.note,
      locked: !d.roles.includes(user.role),
    }));
}
