// SeaTrace · My Fleet
// SHARED dive, SECURED data: the same dive (same SQL) returns different rows
// and masked columns per user. Inside MotherDuck secure views, the tenant
// comes from the service account the embed session runs as (current_user),
// and role/regions from the session's token context (session_context).
// Nothing is filtered in this component.
import { useSQLQuery } from '@motherduck/react-sql-query';
import {
  CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis, Legend,
} from 'recharts';
import { ShieldCheck } from 'lucide-react';

// Data mounts (share URL + alias) are declared in ../blueprint.yml.

const N = (v: unknown): number => (v == null ? 0 : Number(v));
const PALETTE = ['#0777b3', '#bd4e35', '#2d7a00', '#e18727', '#638cad', '#adadad'];
const TEXT = '#231f20';
const MUTED = '#6a6a6a';
const usd = (v: unknown) => (v == null ? null : '$' + Math.round(N(v)).toLocaleString());

function Masked({ label }: { label: string }) {
  return (
    <span className="rounded px-1 text-xs" style={{ background: '#fde8e4', color: '#bc1200' }}>{label}</span>
  );
}

export default function MyFleet() {
  const me = useSQLQuery(`SELECT tenant_id, service_account, role, regions, app_user FROM "fleet"."main"."my_access"`);
  const kpis = useSQLQuery(`
    SELECT count(DISTINCT mmsi) AS vessels, count(*) AS voyages,
           sum(cargo_tonnes) AS tonnes, sum(cargo_value_usd) AS cargo_value
    FROM "fleet"."main"."voyages"
  `);
  const latest = useSQLQuery(`
    SELECT vessel_name, region, lat, lon, sog_knots, nav_status
    FROM "fleet"."main"."fleet_positions"
    QUALIFY row_number() OVER (PARTITION BY mmsi ORDER BY ts DESC) = 1
  `);
  const voyages = useSQLQuery(`
    SELECT voyage_id, vessel_name, region, origin_port || ' → ' || destination_port AS route,
           strftime(eta_date, '%Y-%m-%d') AS eta, cargo_type, cargo_tonnes, consignee,
           cargo_value_usd, charter_rate_usd_day, viewer_role
    FROM "fleet"."main"."voyages"
    ORDER BY eta_date DESC, voyage_id
    LIMIT 12
  `);

  const m = Array.isArray(me.data) ? me.data[0] : undefined;
  const k = Array.isArray(kpis.data) ? kpis.data[0] : undefined;
  const pts = (Array.isArray(latest.data) ? latest.data : []).map((r) => ({
    name: String(r.vessel_name), region: String(r.region), lat: N(r.lat), lon: N(r.lon),
  }));
  const regions = Array.from(new Set(pts.map((p) => p.region))).sort();
  const rows = Array.isArray(voyages.data) ? voyages.data : [];
  const analyst = m && String(m.role) === 'ops_analyst';

  return (
    <div className="p-6" style={{ background: '#f8f8f8', minHeight: '100%' }}>
      <h1 className="text-2xl font-semibold" style={{ color: TEXT }}>My fleet</h1>
      <p className="mb-3 text-sm" style={{ color: MUTED }}>Live positions and voyages of the vessels you operate</p>

      <div className="mb-5 flex items-center gap-2 rounded px-3 py-2 text-xs" style={{ background: '#e6f1f8', color: '#0777b3' }}>
        <ShieldCheck size={14} />
        {me.isLoading ? 'Resolving access policy…' : m ? (
          <span>
            Enforced by MotherDuck · tenant <b>{String(m.tenant_id)}</b> (service account <b>{String(m.service_account)}</b>)
            · role <b>{String(m.role)}</b> · regions <b>{String(m.regions)}</b> (token context for <b>{String(m.app_user)}</b>)
          </span>
        ) : 'No token context or unknown service account — all secure views return 0 rows.'}
      </div>

      <div className="mb-5 grid grid-cols-4 gap-8">
        {[
          ['Vessels', String(N(k?.vessels))],
          ['Voyages', String(N(k?.voyages))],
          ['Cargo (t)', N(k?.tonnes).toLocaleString()],
          ['Cargo value', k?.cargo_value == null ? null : usd(k?.cargo_value)],
        ].map(([label, value]) => (
          <div key={label as string}>
            {kpis.isLoading ? <div className="h-10 w-24 animate-pulse rounded bg-gray-200" /> : (
              <p className="text-4xl font-bold" style={{ color: TEXT }}>{value ?? <Masked label="hidden for your role" />}</p>
            )}
            <p className="mt-1 text-sm" style={{ color: MUTED }}>{label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-5 gap-6">
        <div className="col-span-2">
          <h2 className="mb-2 text-sm font-semibold" style={{ color: TEXT }}>Latest positions</h2>
          {latest.isLoading ? <div className="animate-pulse rounded bg-gray-100" style={{ height: 260 }} /> : (
            <ResponsiveContainer width="100%" height={260}>
              <ScatterChart margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                <XAxis type="number" dataKey="lon" name="Lon" domain={['dataMin - 3', 'dataMax + 3']} fontSize={11} tickFormatter={(v) => Number(v).toFixed(0)} />
                <YAxis type="number" dataKey="lat" name="Lat" domain={['dataMin - 3', 'dataMax + 3']} fontSize={11} tickFormatter={(v) => Number(v).toFixed(0)} />
                <ZAxis range={[60, 60]} />
                <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {regions.map((reg, i) => (
                  <Scatter key={reg} name={reg} data={pts.filter((p) => p.region === reg)} fill={PALETTE[i % PALETTE.length]} />
                ))}
              </ScatterChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="col-span-3">
          <h2 className="mb-2 text-sm font-semibold" style={{ color: TEXT }}>Recent voyages</h2>
          {voyages.isLoading ? <div className="animate-pulse rounded bg-gray-100" style={{ height: 260 }} /> : voyages.isError ? (
            <p role="alert">{String(voyages.error)}</p>
          ) : (
            <table className="w-full text-xs" style={{ color: TEXT }}>
              <thead>
                <tr className="text-left" style={{ color: MUTED }}>
                  <th className="py-1">Voyage</th><th>Vessel</th><th>Route</th><th>ETA</th><th>Cargo</th>
                  <th>Consignee</th><th className="text-right">Value</th><th className="text-right">Rate/day</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={String(r.voyage_id)} style={{ borderTop: '1px solid #e5e5e5' }}>
                    <td className="py-1">{String(r.voyage_id)}</td>
                    <td>{String(r.vessel_name)}</td>
                    <td>{String(r.route)}</td>
                    <td>{String(r.eta)}</td>
                    <td>{String(r.cargo_type)}</td>
                    <td>{String(r.consignee)}</td>
                    <td className="text-right">{r.cargo_value_usd == null ? <Masked label="hidden" /> : usd(r.cargo_value_usd)}</td>
                    <td className="text-right">
                      {analyst ? <span title="banded to nearest $5k">≥{usd(r.charter_rate_usd_day)}</span> : usd(r.charter_rate_usd_day)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
