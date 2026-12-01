#!/usr/bin/env python3
"""Generates docs/architecture.excalidraw and docs/architecture.svg from one
element list (MotherDuck 'modern brutalism' style). Render the PNG with any
headless browser, e.g. `node docs/render_png.mjs`."""
import json, random, html
from pathlib import Path

SAND, INK, WHITE = '#F4EFEA', '#383838', '#FFFFFF'
SKY, GARDEN, WATERMELON, SUN = '#6FC2FF', '#16AA98', '#FF7169', '#FFDE00'
SKY_L, GARDEN_L, WM_L, SUN_L = '#DDF0FF', '#D4F2EE', '#FFE0DD', '#FFF6B8'
W, H = 1760, 1080

els = []      # excalidraw elements
svg = []      # svg fragments
rnd = random.Random(7)

def _base(t, x, y, w, h, **kw):
    e = dict(id=f'e{len(els)}', type=t, x=x, y=y, width=w, height=h, angle=0,
             strokeColor=kw.get('stroke', INK), backgroundColor=kw.get('fill', 'transparent'),
             fillStyle='solid', strokeWidth=kw.get('sw', 2), strokeStyle=kw.get('style', 'solid'),
             roughness=0, opacity=100, groupIds=[], frameId=None,
             roundness=({'type': 3} if kw.get('round', True) else None),
             seed=rnd.randint(1, 2**31), version=1, versionNonce=rnd.randint(1, 2**31),
             isDeleted=False, boundElements=None, updated=1, link=None, locked=False)
    els.append(e)
    return e

def rect(x, y, w, h, fill=WHITE, shadow=True, r=14, dashed=False, sw=2):
    if shadow:
        _base('rectangle', x + 5, y + 5, w, h, fill=INK, stroke=INK)
        svg.append(f'<rect x="{x+5}" y="{y+5}" width="{w}" height="{h}" rx="{r}" fill="{INK}"/>')
    _base('rectangle', x, y, w, h, fill=fill, style='dashed' if dashed else 'solid', sw=sw)
    da = ' stroke-dasharray="8 6"' if dashed else ''
    svg.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{INK}" stroke-width="{sw}"{da}/>')

def text(x, y, s, size=16, mono=False, bold=False, color=INK, anchor='start', upper=False):
    s = s.upper() if upper else s
    lines = s.split('\n')
    cw = size * (0.6 if mono else 0.52)
    w = max(len(l) for l in lines) * cw
    h = size * 1.25 * len(lines)
    ex = x - (w / 2 if anchor == 'middle' else w if anchor == 'end' else 0)
    e = _base('text', ex, y - size, w, h, stroke=color, round=False)
    e.update(text=s, originalText=s, fontSize=size, fontFamily=3 if mono else 2,
             textAlign={'start': 'left', 'middle': 'center', 'end': 'right'}[anchor],
             verticalAlign='top', containerId=None, lineHeight=1.25, baseline=size, autoResize=True)
    fam = "'JetBrains Mono', 'Space Mono', monospace" if mono else "Inter, Helvetica, Arial, sans-serif"
    for i, l in enumerate(lines):
        svg.append(f'<text x="{x}" y="{y + i*size*1.25:.1f}" font-family="{fam}" font-size="{size}" '
                   f'font-weight="{700 if bold else 400}" fill="{color}" text-anchor="{anchor}">{html.escape(l)}</text>')

def arrow(pts, label=None, lx=None, ly=None, color=INK, dashed=False, step=None):
    x0, y0 = pts[0]
    e = _base('arrow', x0, y0, 1, 1, stroke=color, style='dashed' if dashed else 'solid', round=False)
    e.update(points=[[px - x0, py - y0] for px, py in pts], startArrowhead=None, endArrowhead='arrow',
             lastCommittedPoint=None, startBinding=None, endBinding=None, elbowed=False)
    e['roundness'] = None
    d = 'M ' + ' L '.join(f'{px} {py}' for px, py in pts)
    da = ' stroke-dasharray="7 5"' if dashed else ''
    svg.append(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="2.5"{da} marker-end="url(#ah)"/>')
    if step is not None:
        badge(lx - 26 if label else lx, ly, step)
    if label:
        text(lx - 10 if step is None else lx - 8, ly + 5, label, 13, mono=True)

def badge(x, y, n):
    _base('ellipse', x - 13, y - 13, 26, 26, fill=SUN)
    svg.append(f'<circle cx="{x}" cy="{y}" r="13" fill="{SUN}" stroke="{INK}" stroke-width="2"/>')
    text(x, y + 5, str(n), 14, mono=True, bold=True, anchor='middle')

def zone(x, y, w, h, title, fill):
    rect(x, y, w, h, fill=fill, shadow=False, r=18, dashed=True)
    tw = len(title) * 10.5 + 28
    rect(x + 20, y - 18, tw, 34, fill=INK, shadow=False, r=999)
    text(x + 20 + tw / 2, y + 5, title, 16, mono=True, bold=True, color=SAND, anchor='middle', upper=True)

TF_C, BP_C = '#C9B8FF', SUN   # Terraform / Blueprints tags
def chip(x, y, label, fill):
    w = len(label) * 7.6 + 16
    rect(x, y, w, 20, fill=fill, shadow=False, r=999)
    text(x + w / 2, y + 14, label, 11, mono=True, bold=True, anchor='middle')

# ---------------------------------------------------------------- title
text(40, 58, 'Customer-facing analytics with table, row & column level security', 28, bold=True)
text(40, 88, 'Embedded MotherDuck Dives · identity separates tenants (one service account each) · token context separates users within a tenant', 15, mono=True, color='#5a5a5a')

# ---------------------------------------------------------------- zone 1: browser
zone(30, 130, 330, 910, 'End users · browser', WHITE)
y = 170
for comp, accent, users in [('Nordic Bulk Carriers', SKY, [('Anna', 'Fleet Manager'), ('Erik', 'Ops Analyst')]),
                            ('Pacific Reefer Lines', GARDEN, [('Kenji', 'Fleet Manager'), ('Mei', 'Ops Analyst')])]:
    rect(50, y, 290, 200, fill=SAND, shadow=False, r=14)
    rect(62, y + 14, 16, 16, fill=accent, shadow=False, r=2)
    text(88, y + 28, comp, 15, bold=True)
    for i, (n, r) in enumerate(users):
        rect(66, y + 48 + i * 72, 258, 56, fill=WHITE)
        text(80, y + 72 + i * 72, n, 16, bold=True)
        text(80, y + 92 + i * 72, r, 13, mono=True, color='#5a5a5a')
    y += 225
# iframe
rect(50, 640, 290, 380, fill=SKY_L)
text(66, 668, 'SeaTrace dashboard page', 15, bold=True)
text(66, 690, 'header · tenant · user · logout', 12, mono=True, color='#5a5a5a')
rect(66, 708, 258, 296, fill=WHITE, shadow=False, r=10)
text(80, 734, '<iframe sandbox>', 13, mono=True, bold=True)
text(80, 756, 'embed-motherduck.com/', 12, mono=True)
text(80, 774, 'sandbox/#session=…', 12, mono=True)
text(80, 804, 'session lives in the URL', 12, mono=True, color='#5a5a5a')
text(80, 822, 'fragment → never sent to', 12, mono=True, color='#5a5a5a')
text(80, 840, 'a server / Referer', 12, mono=True, color='#5a5a5a')
rect(80, 862, 230, 126, fill=SAND, shadow=False, r=8)
text(195, 890, 'SAME Dive for all', 13, mono=True, bold=True, anchor='middle')
text(195, 912, 'different rows,', 13, mono=True, anchor='middle')
text(195, 932, 'masked columns,', 13, mono=True, anchor='middle')
text(195, 952, 'blocked tables', 13, mono=True, anchor='middle')

# ---------------------------------------------------------------- zone 2: AWS
zone(400, 130, 440, 910, 'SeaTrace app · AWS', SUN_L)
rect(420, 170, 400, 640, fill=WHITE)
text(440, 200, 'App Runner · Node/Express', 17, bold=True)
text(440, 222, 'HTTPS · autoscaling container', 12, mono=True, color='#5a5a5a')
rect(440, 240, 360, 70, fill=SAND, shadow=False, r=10)
text(456, 266, 'Login (hardcoded demo users)', 14, bold=True)
text(456, 288, 'signed httpOnly session cookie', 12, mono=True)
rect(440, 330, 360, 250, fill=SAND, shadow=False, r=10)
text(456, 356, 'Two-layer mapping (app side)', 14, bold=True)
text(456, 380, '① tenant → service account', 12, mono=True, bold=True)
for i, (c, sa, col) in enumerate([('nordic', 'seatrace_tenant_nordic', SKY), ('pacific', 'seatrace_tenant_pacific', GARDEN)]):
    yy = 390 + i * 30
    rect(452, yy, 336, 24, fill=col, shadow=False, r=2)
    text(462, yy + 17, f'{c:<8}→ {sa}', 11, mono=True)
text(456, 470, '② user (in tenant) → token context', 12, mono=True, bold=True)
rect(452, 480, 336, 72, fill=WHITE, shadow=False, r=2)
text(462, 498, 'erik@nordicbulk →', 11, mono=True)
text(462, 514, '{role: ops_analyst,', 11, mono=True, bold=True)
text(462, 530, ' regions: [North Sea, Baltic Sea],', 11, mono=True, bold=True)
text(462, 546, ' user, name: erik@…}', 11, mono=True, bold=True)
text(456, 572, 'browser never picks either', 11, mono=True, color='#b3261e')
rect(440, 600, 360, 190, fill=SAND, shadow=False, r=10)
text(456, 626, 'Mint embed session', 14, bold=True)
text(456, 650, 'POST /v1/dives/{id}/', 12, mono=True)
text(456, 668, '     embed-session', 12, mono=True)
text(456, 690, '{ "username": <tenant acct>,', 12, mono=True, bold=True)
text(456, 706, '  "context": {…} }', 12, mono=True, bold=True)
text(456, 734, 'menu gate per role/tenant', 12, mono=True, color='#5a5a5a')
text(456, 752, '(UX only — MotherDuck', 12, mono=True, color='#5a5a5a')
text(456, 770, ' enforces the real rules)', 12, mono=True, color='#5a5a5a')
rect(420, 850, 190, 120, fill=WHITE)
text(436, 880, 'Secrets Manager', 14, bold=True)
text(436, 904, 'embed backend', 12, mono=True)
text(436, 922, 'token (admin role)', 12, mono=True)
text(436, 940, 'session secret', 12, mono=True)
rect(630, 850, 190, 120, fill=WHITE)
text(646, 880, 'ECR', 14, bold=True)
text(646, 904, 'container image', 12, mono=True)
text(646, 922, 'make image', 12, mono=True)
arrow([(515, 850), (515, 812)], dashed=True)

# ---------------------------------------------------------------- zone 3: MotherDuck
zone(880, 130, 850, 910, 'MotherDuck', SKY_L)
rect(900, 170, 380, 120, fill=WHITE)
text(916, 200, 'REST API', 17, bold=True)
text(916, 224, 'embed-session → short-lived', 12, mono=True)
text(916, 242, 'read-scaling token for the tenant', 12, mono=True)
text(916, 260, 'account + context (fixed at mint)', 12, mono=True)
rect(1320, 170, 390, 120, fill=WHITE)
text(1336, 200, 'Embedded Dive runtime', 17, bold=True)
text(1336, 224, '5 Dives: 3 shared, 1 custom per', 12, mono=True)
text(1336, 242, 'tenant · queries run AS the tenant', 12, mono=True)
text(1336, 260, 'account, carrying session_context()', 12, mono=True, bold=True)

text(900, 340, 'Hypertenancy · one service account per tenant', 14, bold=True)
sas = [('seatrace_tenant_nordic', SKY), ('seatrace_tenant_pacific', GARDEN)]
for i, (n, c) in enumerate(sas):
    x = 900 + i * 412
    rect(x, 352, 398, 58, fill=c)
    text(x + 14, 376, n, 13, mono=True, bold=True)
    for j in range(3):
        rect(x + 250 + j * 46, 362, 38, 38, fill=WHITE, shadow=False, r=6)
        text(x + 269 + j * 46, 386, '🦆', 16, anchor='middle')
    text(x + 14, 398, 'own Duckling sizing · own cost line', 11, mono=True)

text(900, 456, 'TLS between tenants · share grants per tenant account', 14, bold=True)
shares = [
    ('seatrace_public', 'ais_positions, vessels', 'both', WHITE),
    ('seatrace_fleet', 'SV fleet_positions, voyages', 'both · RLS+CLS', SKY_L),
    ('seatrace_commercial', 'SV contracts', 'both · role-gated', WM_L),
    ('seatrace_nordic', 'SV nordic_emissions', 'Nordic only', GARDEN_L),
    ('seatrace_pacific', 'SV pacific_port_calls', 'Pacific only', GARDEN_L),
]
for i, (n, t, who, c) in enumerate(shares):
    x = 900 + i * 165
    rect(x, 472, 152, 112, fill=c)
    text(x + 10, 496, n.replace('seatrace_', ''), 14, mono=True, bold=True)
    text(x + 10, 518, t.replace(', ', ',\n'), 11, mono=True)
    text(x + 10, 570, who, 11, mono=True, color='#b3261e')

rect(900, 630, 810, 160, fill=WHITE)
text(916, 658, 'RLS + CLS · secure view: tenant from identity, role & regions from the token', 14, bold=True)
code = ['SECURE VIEW REPLACES voyages AS (',
        "  SELECT …, CASE WHEN session_context('role') = 'fleet_manager' THEN v.cargo_value_usd END AS cargo_value_usd",
        "  FROM voyages v JOIN tenant_map t ON t.username = current_user          -- ① identity",
        "  WHERE v.tenant_id = t.tenant_id",
        "    AND (session_context('regions') = '*'                                -- ② token context",
        "         OR list_contains(TRY_CAST(session_context('regions') AS VARCHAR[]), v.region)))"]
for i, l in enumerate(code):
    text(916, 684 + i * 17, l, 12, mono=True)

rect(900, 830, 810, 190, fill=SAND)
text(916, 860, 'Source database · seatrace (owned by the SaaS platform)', 15, bold=True)
tabs = [('PUBLIC', 'ais_positions · vessels · regions', WHITE),
        ('PRIVATE', 'tenant_fleet · voyages · contracts', SKY_L),
        ('CUSTOM', 'nordic_emissions · pacific_port_calls', GARDEN_L),
        ('TENANT', 'tenant_map  (service account → tenant) — never shared', SUN)]
for i, (k, v, c) in enumerate(tabs):
    yy = 876 + i * 34
    rect(916, yy, 90, 26, fill=c, shadow=False, r=2)
    text(961, yy + 18, k, 12, mono=True, bold=True, anchor='middle')
    text(1018, yy + 18, v, 13, mono=True)

# ---------------------------------------------------------------- flow arrows
arrow([(340, 240), (440, 275)], step=1, lx=385, ly=236)
arrow([(620, 310), (620, 330)], step=None)
badge(642, 320, 2)
arrow([(620, 580), (620, 600)])
arrow([(800, 660), (860, 660), (860, 230), (900, 230)], step=3, lx=862, ly=420)
arrow([(1090, 290), (1090, 310), (840, 310), (840, 700), (800, 700)], dashed=True)
badge(840, 470, 4)
arrow([(440, 770), (380, 770), (380, 760), (340, 760)], step=5, lx=380, ly=730)
arrow([(324, 1004), (324, 1032), (1745, 1032), (1745, 230), (1712, 230)], dashed=True)
text(1000, 1052, 'Dive in iframe ⇄ MotherDuck (session token, no app backend in the data path)', 12, mono=True)
arrow([(1280, 230), (1320, 230)])
arrow([(1515, 290), (1515, 350)], step=None)
badge(1540, 318, 6)
arrow([(1300, 584), (1300, 630)])
arrow([(1300, 790), (1300, 830)])
badge(1330, 610, 7)

# who deploys what
chip(700, 196, 'TF', TF_C)                 # App Runner
chip(560, 862, 'TF', TF_C)                 # Secrets Manager
chip(770, 862, 'TF', TF_C)                 # ECR
chip(1650, 176, 'BP', BP_C)                # Dives
chip(1650, 330, 'TF', TF_C)                # service accounts + Duckling sizing
chip(1650, 442, 'TF', TF_C)                # shares + grants
chip(1650, 644, 'TF', TF_C)                # secure views
chip(1650, 846, 'TF', TF_C)                # database + seed + tenant_map

# legend
legend = ['① sign in', '② tenant → service account, user → context', '③ backend mints embed session (admin token)',
          '④ short-lived session returned', '⑤ iframe loads Dive with #session', '⑥ queries run as the tenant account + context',
          '⑦ shares (TLS) → secure views (RLS/CLS) → source tables']
for i, l in enumerate(legend):
    text(40 + (i % 4) * 430, H + 30 + (i // 4) * 26, l, 13, mono=True)
# deployment pipeline
yy = H + 84
chip(40, yy - 15, 'TF', TF_C); text(80, yy, 'Terraform: tenant accounts, Duckling sizing, database + seed, shares, secure views, share grants, AWS', 13, mono=True)
chip(40, yy + 11, 'BP', BP_C); text(80, yy + 26, 'MotherDuck Blueprints: the 5 Dives + read grants per tenant account   ·   make deploy = terraform apply → blueprints deploy → docker push → terraform apply', 13, mono=True)

# ---------------------------------------------------------------- write
doc = dict(type='excalidraw', version=2, source='https://excalidraw.com', elements=els,
           appState=dict(viewBackgroundColor=SAND, gridSize=None), files={})
out = Path(__file__).parent
(out / 'architecture.excalidraw').write_text(json.dumps(doc, indent=1))
(out / 'architecture.svg').write_text(
    f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H + 140}" viewBox="0 0 {W} {H + 140}">'
    '<defs><style>@import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;700&amp;family=JetBrains+Mono:wght@400;700&amp;display=swap");</style>'
    f'<marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="{INK}"/></marker></defs>'
    f'<rect width="100%" height="100%" fill="{SAND}"/>' + ''.join(svg) +
    '</svg>')
print('wrote', len(els), 'elements')
