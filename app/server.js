// SeaTrace demo backend — logs users in and mints a Dive embed session that
// runs AS the user's tenant's service account, with the user's role,
// regions and email as the token context.
import express from 'express';
import cookieSession from 'cookie-session';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  USERS, TENANTS, ROLES, DIVES, DEMO_PASSWORD, menuFor, serviceAccountFor, tokenContext, regionsLabel,
} from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8080;
const MD_API = process.env.MOTHERDUCK_API || 'https://api.motherduck.com';
// Token of the backend caller (needs a role that may create Dive embed
// sessions). Injected from AWS Secrets Manager in App Runner. Never sent to the browser.
const MD_TOKEN = process.env.MOTHERDUCK_EMBED_TOKEN;
if (!MD_TOKEN) console.warn('WARNING: MOTHERDUCK_EMBED_TOKEN is not set — embed sessions will fail');

const app = express();
app.set('trust proxy', 1);
app.use(express.json());
app.use(cookieSession({
  name: 'seatrace',
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 8 * 60 * 60 * 1000,
}));

// Allow the MotherDuck embed sandbox as the only frame source.
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "frame-src https://embed-motherduck.com",
    "style-src 'self' https://fonts.googleapis.com 'unsafe-inline'",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data:",
  ].join('; '));
  next();
});

const findUser = (email) => USERS.find((u) => u.email === String(email || '').toLowerCase().trim());
const publicUser = (u) => ({
  email: u.email, name: u.name, regions: regionsLabel(u),
  tenant: { id: u.tenant, name: TENANTS[u.tenant].name, accent: TENANTS[u.tenant].accent },
  role: { id: u.role, ...ROLES[u.role] },
  serviceAccount: serviceAccountFor(u), tokenContext: tokenContext(u),
});

function requireUser(req, res, next) {
  const user = req.session?.email && findUser(req.session.email);
  if (!user) return res.status(401).json({ error: 'not signed in' });
  req.user = user;
  next();
}

// ---- auth (hardcoded demo users) -----------------------------------------
app.get('/api/demo-users', (_req, res) => {
  res.json(USERS.map((u) => ({
    email: u.email, name: u.name, role: ROLES[u.role].label,
    tenantId: u.tenant, tenant: TENANTS[u.tenant].name, accent: TENANTS[u.tenant].accent,
    // Shown in the login screen's "how it works" popup. Demo only: a real app
    // would not publish its users' configuration.
    serviceAccount: serviceAccountFor(u), tokenContext: tokenContext(u), sees: u.sees,
  })));
});

app.post('/api/login', (req, res) => {
  const user = findUser(req.body?.email);
  if (!user || req.body?.password !== DEMO_PASSWORD) return res.status(401).json({ error: 'Invalid email or password' });
  req.session.email = user.email;
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  req.session = null;
  res.json({ ok: true });
});

app.get('/api/me', requireUser, (req, res) => {
  res.json({ user: publicUser(req.user), dives: menuFor(req.user) });
});

// ---- embed session ----------------------------------------------------------
// POST /api/embed/:key            -> normal path, app-level checks apply
// POST /api/embed/:key?bypass=1   -> DEMO ONLY: skip the app-level role check
//   for a *shared* dive to prove MotherDuck still filters the data. It always
//   uses the signed-in user's own service account and token context, so it
//   cannot escalate.
app.post('/api/embed/:key', requireUser, async (req, res) => {
  const user = req.user;
  const dive = DIVES.find((d) => d.key === req.params.key);
  // Custom dives of other tenants are treated as non-existent.
  if (!dive || (dive.scope === 'custom' && dive.tenant !== user.tenant)) {
    return res.status(404).json({ error: 'Dive not found' });
  }
  const bypass = req.query.bypass === '1' && dive.scope === 'shared';
  if (!dive.roles.includes(user.role) && !bypass) {
    return res.status(403).json({ error: `Your role (${ROLES[user.role].label}) has no access to this dashboard.` });
  }

  if (!dive.diveId) {
    return res.status(500).json({ error: `No Dive ID for "${dive.key}": deploy the Dives (make dives) and re-apply Terraform (make apply).` });
  }
  const serviceAccount = serviceAccountFor(user);
  const context = tokenContext(user);
  try {
    const r = await fetch(`${MD_API}/v1/dives/${dive.diveId}/embed-session`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${MD_TOKEN}`, 'Content-Type': 'application/json' },
      // Layer 1, identity: the session runs as the tenant's service account,
      //   so current_user (-> tenant_map) fixes the tenant and its shares.
      // Layer 2, token context: role, regions and email for this user, read by
      //   the secure views with session_context(). Fixed at mint; the browser
      //   cannot change it.
      // The Dive's mounts (share URL + alias). The session attaches only what
      // the request lists, so pass the Dive's declared resources explicitly.
      body: JSON.stringify({
        username: serviceAccount, context,
        ...(dive.resources.length ? { required_resources: dive.resources } : {}),
      }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok || !body.session) {
      console.error('embed-session failed', r.status, body);
      return res.status(502).json({ error: body.message || body.error || `MotherDuck returned ${r.status}` });
    }
    console.log(`embed session: user=${user.email} sa=${serviceAccount} dive=${dive.key} context=${JSON.stringify(context)}${bypass ? ' (bypass)' : ''}`);
    // Session is short-lived (24h max) and only ever handed to this user.
    res.json({ session: body.session, serviceAccount, bypass });
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: 'Could not reach MotherDuck' });
  }
});

app.get('/healthz', (_req, res) => res.send('ok'));

// ---- static pages -----------------------------------------------------------
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
app.get('/', (req, res) => res.redirect(req.session?.email ? '/app' : '/login'));
app.get('/login', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
// Public explainer page (no sign-in), shareable on its own
app.get('/about', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'about.html')));
app.get('/app', (req, res) => {
  if (!req.session?.email) return res.redirect('/login');
  res.sendFile(path.join(__dirname, 'public', 'app.html'));
});

app.listen(PORT, () => console.log(`SeaTrace demo listening on :${PORT}`));
