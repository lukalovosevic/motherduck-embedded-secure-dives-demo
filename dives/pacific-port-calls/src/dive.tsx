// Pacific Reefer · Port Calls
// CUSTOM dive for one tenant: reads the "pacific" share, granted only to
// Pacific Reefer's service account (TLS between tenants). Regions and
// demurrage masking come from the token context (secure view).
import { useSQLQuery } from '@motherduck/react-sql-query';
import { ShieldCheck } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

// Data mounts (share URL + alias) are declared in ../blueprint.yml.

const N = (v: unknown): number => (v == null ? 0 : Number(v));
const TEXT = '#231f20';
const MUTED = '#6a6a6a';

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

export default function PacificPortCalls() {
  const kpis = useSQLQuery(`
    SELECT count(*) AS calls, round(avg(berth_wait_hours), 1) AS wait,
           sum(temp_excursions) AS excursions, sum(demurrage_usd) AS demurrage
    FROM "pacific_data"."main"."pacific_port_calls"
  `);
  const byPort = useSQLQuery(`
    SELECT port, round(avg(berth_wait_hours), 1) AS wait, count(*) AS calls
    FROM "pacific_data"."main"."pacific_port_calls" GROUP BY 1 ORDER BY wait DESC
  `);
  const worst = useSQLQuery(`
    SELECT port_call_id, vessel_name, port, strftime(arrival_ts, '%Y-%m-%d') AS arrival,
           berth_wait_hours, temp_excursions, demurrage_usd
    FROM "pacific_data"."main"."pacific_port_calls"
    ORDER BY berth_wait_hours DESC LIMIT 8
  `);

  const k = Array.isArray(kpis.data) ? kpis.data[0] : undefined;
  const ports = (Array.isArray(byPort.data) ? byPort.data : []).map((r) => ({ port: String(r.port), wait: N(r.wait) }));
  const rows = Array.isArray(worst.data) ? worst.data : [];

  return (
    <div className="p-6" style={{ background: '#f8f8f8', minHeight: '100%' }}>
      <h1 className="text-2xl font-semibold" style={{ color: TEXT }}>Reefer port calls</h1>
      <p className="mb-3 text-sm" style={{ color: MUTED }}>Pacific Reefer Lines · custom dataset · Aug–Nov 2026</p>
      <AccessBanner db="pacific_data" />

      <div className="mb-6 grid grid-cols-4 gap-8">
        {[
          ['Port calls', String(N(k?.calls))],
          ['Avg berth wait (h)', String(N(k?.wait))],
          ['Temp. excursions', String(N(k?.excursions))],
          ['Demurrage', k?.demurrage == null ? 'hidden' : '$' + Math.round(N(k?.demurrage)).toLocaleString()],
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
          <h2 className="mb-2 text-sm font-semibold" style={{ color: TEXT }}>Average berth wait by port (h)</h2>
          {byPort.isLoading ? <div className="animate-pulse rounded bg-gray-100" style={{ height: 240 }} /> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={ports}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                <XAxis dataKey="port" fontSize={11} />
                <YAxis fontSize={11} />
                <Tooltip />
                <Bar dataKey="wait" name="Avg wait (h)" fill="#0777b3" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
        <div>
          <h2 className="mb-2 text-sm font-semibold" style={{ color: TEXT }}>Longest waits</h2>
          {worst.isLoading ? <div className="animate-pulse rounded bg-gray-100" style={{ height: 240 }} /> : (
            <table className="w-full text-xs" style={{ color: TEXT }}>
              <thead>
                <tr className="text-left" style={{ color: MUTED }}>
                  <th className="py-1">Call</th><th>Vessel</th><th>Port</th><th>Arrival</th>
                  <th className="text-right">Wait (h)</th><th className="text-right">Demurrage</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={String(r.port_call_id)} style={{ borderTop: '1px solid #e5e5e5' }}>
                    <td className="py-1">{String(r.port_call_id)}</td>
                    <td>{String(r.vessel_name)}</td>
                    <td>{String(r.port)}</td>
                    <td>{String(r.arrival)}</td>
                    <td className="text-right">{N(r.berth_wait_hours)}</td>
                    <td className="text-right">{r.demurrage_usd == null ? <span style={{ color: '#bc1200' }}>hidden</span> : '$' + N(r.demurrage_usd).toLocaleString()}</td>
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
