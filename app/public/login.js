const form = document.getElementById('login');
const err = document.getElementById('error');

async function login(email, password) {
  err.textContent = '';
  const r = await fetch('/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (r.ok) location.href = '/app';
  else err.textContent = (await r.json().catch(() => ({}))).error || 'Sign-in failed';
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  login(form.email.value, form.password.value);
});

const users = await fetch('/api/demo-users').then((r) => r.json());
const box = document.getElementById('users');

// ---- "how it works" popup: what the backend will send to MotherDuck for a user ----
const pop = document.createElement('div');
pop.className = 'cfg-pop';
pop.setAttribute('role', 'dialog');
pop.hidden = true;
document.body.appendChild(pop);
let popFor = null;

function row(label, value, mono = true) {
  const r = document.createElement('div');
  r.className = 'cfg-row';
  const l = document.createElement('span'); l.className = 'cfg-label'; l.textContent = label;
  const v = document.createElement('span'); v.className = mono ? 'mono' : ''; v.textContent = value;
  r.append(l, v);
  return r;
}

function showConfig(u, anchor) {
  if (popFor === anchor && !pop.hidden) return hideConfig();
  pop.replaceChildren();
  pop.style.setProperty('--accent', u.accent);
  const h = document.createElement('div'); h.className = 'cfg-head';
  h.textContent = `${u.name} · ${u.role}`;
  const l1 = document.createElement('div'); l1.className = 'cfg-layer';
  l1.textContent = 'Layer 1 · identity (separates tenants)';
  const l2 = document.createElement('div'); l2.className = 'cfg-layer';
  l2.textContent = 'Layer 2 · token context (within the tenant)';
  const ctx = Object.entries(u.tokenContext).map(([k, v]) => row(k, v));
  const sees = document.createElement('div'); sees.className = 'cfg-sees';
  sees.textContent = `MotherDuck returns: ${u.sees}`;
  pop.append(h, l1, row('tenant', u.tenant, false), row('service account', u.serviceAccount), l2, ...ctx, sees);
  pop.hidden = false;
  const a = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  const left = Math.max(16, Math.min(a.right - w, window.innerWidth - w - 16));
  pop.style.left = `${left + window.scrollX}px`;
  pop.style.top = `${a.bottom + window.scrollY + 8}px`;
  popFor = anchor;
  anchor.setAttribute('aria-expanded', 'true');
}
function hideConfig() {
  pop.hidden = true;
  popFor?.setAttribute('aria-expanded', 'false');
  popFor = null;
}
document.addEventListener('click', (e) => {
  if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('.cfg-btn')) hideConfig();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideConfig(); });
window.addEventListener('resize', hideConfig);

// ---- one colour-coded group per tenant, users within it ----
const groups = new Map();
for (const u of users) {
  if (!groups.has(u.tenantId)) {
    const g = document.createElement('div');
    g.className = 'demo-group';
    g.style.setProperty('--accent', u.accent);
    g.innerHTML = `<div class="demo-group-head"><span class="swatch"></span><span></span><span class="muted">tenant</span></div>`;
    g.querySelector('.demo-group-head span:nth-child(2)').textContent = u.tenant;
    box.appendChild(g);
    groups.set(u.tenantId, g);
  }
  const line = document.createElement('div');
  line.className = 'demo-line';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'demo-user';
  b.innerHTML = `<span><b></b><small></small></span><span class="pill"></span>`;
  b.querySelector('b').textContent = u.name;
  b.querySelector('small').textContent = u.email;
  b.querySelector('.pill').textContent = u.role;
  b.addEventListener('click', () => {
    form.email.value = u.email;
    form.password.value = 'duck';
    login(u.email, 'duck');
  });
  const info = document.createElement('button');
  info.type = 'button';
  info.className = 'cfg-btn';
  info.textContent = 'i';
  info.title = `How it works for ${u.name}`;
  info.setAttribute('aria-label', `Show configuration for ${u.name}`);
  info.setAttribute('aria-expanded', 'false');
  info.addEventListener('click', () => showConfig(u, info));
  line.append(b, info);
  groups.get(u.tenantId).appendChild(line);
}
