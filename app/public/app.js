const $ = (id) => document.getElementById(id);
const EMBED_ORIGIN = 'https://embed-motherduck.com';

const me = await fetch('/api/me');
if (me.status === 401) location.href = '/login';
const { user, dives } = await me.json();

// ---- header ----
$('tenant-name').textContent = user.tenant.name;
$('tenant-swatch').style.background = user.tenant.accent;
$('user-name').textContent = user.name;
$('user-email').textContent = user.email;
$('user-role').textContent = user.role.label;
$('p-role').textContent = user.role.label;
$('p-role-desc').textContent = user.role.description;
$('p-regions').textContent = user.regions;
$('p-sa').textContent = user.serviceAccount;
$('p-ctx').textContent = Object.entries(user.tokenContext).map(([k, v]) => `${k}: ${v}`).join('\n');
$('logout').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  location.href = '/login';
});

// ---- menu ----
const secClass = (d) => (d.scope === 'custom' ? 'sec-CUSTOM' : d.security === 'RLS by role' ? 'sec-TLS' : d.security.startsWith('RLS') ? 'sec-RLS' : 'sec-PUBLIC');
const buttons = new Map();
for (const d of dives) {
  const b = document.createElement('button');
  b.className = 'nav-item' + (d.locked ? ' locked' : '');
  b.innerHTML = `<div class="t"><span></span><span aria-hidden="true">${d.locked ? '🔒' : ''}</span></div>
                 <div class="sec"><span class="pill ${secClass(d)}"></span></div>`;
  b.querySelector('.t span').textContent = d.title;
  b.querySelector('.pill').textContent = d.security;
  b.addEventListener('click', () => open(d));
  (d.scope === 'custom' ? $('nav-custom') : $('nav-shared')).appendChild(b);
  buttons.set(d.key, b);
}
if (!dives.some((d) => d.scope === 'custom')) $('custom-head').hidden = true;

// ---- stage ----
function placeholder(html) {
  $('frame').innerHTML = `<div class="placeholder"><div class="box">${html}</div></div>`;
}

async function open(d, { bypass = false } = {}) {
  buttons.forEach((b, k) => b.classList.toggle('active', k === d.key));
  $('dive-title').textContent = d.title;
  $('dive-sec').hidden = false;
  $('dive-sec').textContent = d.security;
  $('dive-sec').className = 'pill ' + secClass(d);
  $('dive-note').textContent = d.note;
  history.replaceState(null, '', '#' + d.key);

  if (d.locked && !bypass) {
    placeholder(`
      <h2>🔒 Not available for your role</h2>
      <p class="muted">The app hides this dashboard for <b>${user.role.label}</b>. But an app-level check alone is not security.</p>
      <p class="muted">Click below to request an embed session anyway. Its token context still says <span class="mono">role: ${user.role.id}</span>,
      so MotherDuck's <span class="mono">contracts</span> secure view returns no rows and cargo values stay masked.</p>
      <button class="btn" id="try">Try anyway (demo)</button>`);
    $('try').addEventListener('click', () => open(d, { bypass: true }));
    return;
  }

  placeholder('<p class="muted">Minting embed session…</p>');
  const r = await fetch(`/api/embed/${d.key}${bypass ? '?bypass=1' : ''}`, { method: 'POST' });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    placeholder(`<h2>Could not open dashboard</h2><p class="muted"></p>`);
    $('frame').querySelector('p').textContent = body.error || `HTTP ${r.status}`;
    return;
  }
  // The session string goes in the URL fragment, so it is never sent to a server or in Referer headers.
  const iframe = document.createElement('iframe');
  iframe.title = d.title;
  iframe.sandbox = 'allow-scripts allow-same-origin';
  iframe.src = `${EMBED_ORIGIN}/sandbox/#session=${encodeURIComponent(body.session)}`;
  $('frame').replaceChildren(iframe);
}

// Navigation requests from inside the dive (external links) — validate origin + source.
window.addEventListener('message', (e) => {
  const iframe = $('frame').querySelector('iframe');
  if (e.origin !== EMBED_ORIGIN || !iframe || e.source !== iframe.contentWindow) return;
  if (e.data?.type === 'navigation-request' && /^https:\/\//.test(e.data.url)) {
    window.open(e.data.url, '_blank', 'noopener,noreferrer');
  }
});

const initial = dives.find((d) => d.key === location.hash.slice(1)) || dives[0];
if (initial) open(initial);
