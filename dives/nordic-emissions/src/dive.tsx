// Nordic Bulk · Emissions & CII
// CUSTOM dive for one tenant: reads the "nordic" share, granted only to
// Nordic Bulk's service account (TLS between tenants). Regions and fuel-cost
// masking come from the token context (secure view).
import { useSQLQuery } from '@motherduck/react-sql-query';
import { ShieldCheck } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

// Data mounts (share URL + alias) are declared in ../blueprint.yml.

const N = (v: unknown): number => (v == null ? 0 : Number(v));
const TEXT = '#231f20';
const MUTED = '#6a6a6a';
const CII_COLOR: Record<string, string> = { A: '#2d7a00', B: '#2d7a00', C: '#638cad', D: '#e18727', E: '#bc1200' };

// Who is this Dive running for? Both security layers as MotherDuck resolved
// them: tenant + service account (identity), role/regions/user (token context).
function AccessBanner({ db }: { db: string }) {
  const me = useSQLQuery(`SELECT tenant_id, service_account, role, regions, app_user FROM "${db}"."main"."my_access"`);
  const m = Array.isArray(me.data) ? me.data[0] : undefined;
  return (
    <div className="mb-5 flex items-center gap-2 rounded px-3 py-2 text-xs" style={{ background: '#e6f1f8', color: '#0777b3' }}>
      <ShieldCheck size={14} />
      {me.isLoading ? 'Resolving access policy…' : m ? (
        <span>
          Enforced by MotherDuck · tenant <b>{String(m.tenant_id)}</b> (service account <b>{String(m.service_account)}</b>)
          · role <b>{String(m.role)}</b> · regions <b>{String(m.regions)}</b> (token context for <b>{String(m.app_user)}</b>)
        </span>
      ) : 'No token context or unknown service account — all secure views return 0 rows.'}
    </div>
  );
}

export default function NordicEmissions() {
  const kpis = useSQLQuery(`
    SELECT round(sum(co2_t)) AS co2, round(sum(fuel_t)) AS fuel,
           round(sum(co2_t) / sum(distance_nm), 3) AS co2_per_nm, sum(fuel_cost_usd) AS fuel_cost
    FROM "nordic_data"."main"."nordic_emissions"
  `);
  const daily = useSQLQuery(`
    SELECT strftime(day, '%m-%d') AS d, round(sum(co2_t), 1) AS co2
    FROM "nordic_data"."main"."nordic_emissions" GROUP BY day ORDER BY day
  `);
  const vessels = useSQLQuery(`
    SELECT vessel_name, region, any_value(cii_rating) AS cii, round(sum(co2_t)) AS co2,
           bool_or(in_eca_zone) AS eca, sum(fuel_cost_usd) AS fuel_cost
    FROM "nordic_data"."main"."nordic_emissions"
    GROUP BY 1, 2 ORDER BY co2 DESC
  `);

  const k = Array.isArray(kpis.data) ? kpis.data[0] : undefined;
  const series = (Array.isArray(daily.data) ? daily.data : []).map((r) => ({ d: String(r.d), co2: N(r.co2) }));
  const rows = Array.isArray(vessels.data) ? vessels.data : [];

  return (
    <div className="p-6" style={{ background: '#f8f8f8', minHeight: '100%' }}>
      <h1 className="text-2xl font-semibold" style={{ color: TEXT }}>Emissions &amp; CII</h1>
      <p className="mb-3 text-sm" style={{ color: MUTED }}>Nordic Bulk Carriers · custom dataset · last 30 days</p>
      <AccessBanner db="nordic_data" />

      <div className="mb-6 grid grid-cols-4 gap-8">
        {[
          ['CO₂ (t)', N(k?.co2).toLocaleString()],
          ['Fuel (t)', N(k?.fuel).toLocaleString()],
          ['CO₂ per nm (t)', String(N(k?.co2_per_nm))],
          ['Fuel cost', k?.fuel_cost == null ? 'hidden' : '$' + Math.round(N(k?.fuel_cost)).toLocaleString()],
        ].map(([label, value]) => (
          <div key={label}>
            {kpis.isLoading ? <div className="h-10 w-24 animate-pulse rounded bg-gray-200" /> : (
              <p className="text-4xl font-bold" style={{ color: value === 'hidden' ? '#bc1200' : TEXT }}>{value}</p>
            )}
            <p className="mt-1 text-sm" style={{ color: MUTED }}>{label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-6">
        <div>
          <h2 className="mb-2 text-sm font-semibold" style={{ color: TEXT }}>Daily CO₂ (t)</h2>
          {daily.isLoading ? <div className="animate-pulse rounded bg-gray-100" style={{ height: 240 }} /> : (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={series}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                <XAxis dataKey="d" fontSize={11} interval={4} />
                <YAxis fontSize={11} />
                <Tooltip />
                <Line type="linear" dataKey="co2" stroke="#0777b3" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
        <div>
          <h2 className="mb-2 text-sm font-semibold" style={{ color: TEXT }}>Vessels by CO₂</h2>
          {vessels.isLoading ? <div className="animate-pulse rounded bg-gray-100" style={{ height: 240 }} /> : (
            <table className="w-full text-xs" style={{ color: TEXT }}>
              <thead>
                <tr className="text-left" style={{ color: MUTED }}>
                  <th className="py-1">Vessel</th><th>Region</th><th>CII</th><th>ECA</th>
                  <th className="text-right">CO₂ (t)</th><th className="text-right">Fuel cost</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={String(r.vessel_name)} style={{ borderTop: '1px solid #e5e5e5' }}>
                    <td className="py-1">{String(r.vessel_name)}</td>
                    <td>{String(r.region)}</td>
                    <td><b style={{ color: CII_COLOR[String(r.cii)] }}>{String(r.cii)}</b></td>
                    <td>{r.eca ? 'yes' : 'no'}</td>
                    <td className="text-right">{N(r.co2).toLocaleString()}</td>
                    <td className="text-right">{r.fuel_cost == null ? <span style={{ color: '#bc1200' }}>hidden</span> : '$' + Math.round(N(r.fuel_cost)).toLocaleString()}</td>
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
