// SeaTrace · Voyage Economics
// SHARED dive, ROLE secured: reads the "commercial" share. The tenant comes
// from the service account (identity); the contracts secure view returns rows
// only when the token context's role is fleet_manager. Analysts get zeros.
import { useSQLQuery } from '@motherduck/react-sql-query';
import { ShieldCheck } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

// Data mounts (share URL + alias) are declared in ../blueprint.yml.

const N = (v: unknown): number => (v == null ? 0 : Number(v));
const TEXT = '#231f20';
const MUTED = '#6a6a6a';
const musd = (v: number) => '$' + (v / 1e6).toFixed(1) + 'M';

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

export default function VoyageEconomics() {
  const kpis = useSQLQuery(`
    SELECT count(*) AS contracts, sum(total_value_usd) AS book, round(avg(margin_pct), 1) AS margin,
           round(avg(day_rate_usd)) AS day_rate
    FROM "commercial"."main"."contracts"
  `);
  const contracts = useSQLQuery(`
    SELECT contract_id, counterparty, contract_type, strftime(start_date, '%Y-%m') AS start_m,
           strftime(end_date, '%Y-%m') AS end_m, day_rate_usd, total_value_usd, margin_pct
    FROM "commercial"."main"."contracts" ORDER BY total_value_usd DESC
  `);
  const byCargo = useSQLQuery(`
    SELECT cargo_type, sum(cargo_value_usd) AS value, sum(bunker_cost_usd) AS bunker
    FROM "fleet"."main"."voyages" GROUP BY 1 ORDER BY 2 DESC
  `);

  const k = Array.isArray(kpis.data) ? kpis.data[0] : undefined;
  const rows = Array.isArray(contracts.data) ? contracts.data : [];
  const cargo = (Array.isArray(byCargo.data) ? byCargo.data : []).map((r) => ({
    cargo: String(r.cargo_type), value: N(r.value) / 1e6, bunker: N(r.bunker) / 1e6,
  }));

  return (
    <div className="p-6" style={{ background: '#f8f8f8', minHeight: '100%' }}>
      <h1 className="text-2xl font-semibold" style={{ color: TEXT }}>Voyage economics</h1>
      <p className="mb-3 text-sm" style={{ color: MUTED }}>Contract book and cargo value · fleet managers only</p>
      <AccessBanner db="fleet" />
      {k && N(k.contracts) === 0 && (
        <p className="mb-6 rounded px-3 py-2 text-xs" role="status" style={{ background: '#fde8e4', color: '#bc1200' }}>
          No contracts visible: MotherDuck's secure view returns contracts only to fleet managers, and cargo values are masked.
        </p>
      )}

      <div className="mb-6 grid grid-cols-4 gap-8">
        {[
          ['Active contracts', String(N(k?.contracts))],
          ['Contract book', musd(N(k?.book))],
          ['Avg margin', N(k?.margin) + '%'],
          ['Avg day rate', '$' + N(k?.day_rate).toLocaleString()],
        ].map(([label, value]) => (
          <div key={label}>
            {kpis.isLoading ? <div className="h-10 w-24 animate-pulse rounded bg-gray-200" /> : kpis.isError ? (
              <p className="text-sm" role="alert">{String(kpis.error)}</p>
            ) : <p className="text-4xl font-bold" style={{ color: TEXT }}>{value}</p>}
            <p className="mt-1 text-sm" style={{ color: MUTED }}>{label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-6">
        <div>
          <h2 className="mb-2 text-sm font-semibold" style={{ color: TEXT }}>Contracts by value</h2>
          {contracts.isLoading ? <div className="animate-pulse rounded bg-gray-100" style={{ height: 240 }} /> : (
            <table className="w-full text-xs" style={{ color: TEXT }}>
              <thead>
                <tr className="text-left" style={{ color: MUTED }}>
                  <th className="py-1">Contract</th><th>Counterparty</th><th>Type</th><th>Term</th>
                  <th className="text-right">Value</th><th className="text-right">Margin</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={String(r.contract_id)} style={{ borderTop: '1px solid #e5e5e5' }}>
                    <td className="py-1">{String(r.contract_id)}</td>
                    <td>{String(r.counterparty)}</td>
                    <td>{String(r.contract_type)}</td>
                    <td>{String(r.start_m)} → {String(r.end_m)}</td>
                    <td className="text-right">{musd(N(r.total_value_usd))}</td>
                    <td className="text-right">{N(r.margin_pct)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div>
          <h2 className="mb-2 text-sm font-semibold" style={{ color: TEXT }}>Cargo value vs bunker cost by cargo ($M)</h2>
          {byCargo.isLoading ? <div className="animate-pulse rounded bg-gray-100" style={{ height: 240 }} /> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={cargo}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                <XAxis dataKey="cargo" fontSize={11} />
                <YAxis fontSize={11} tickFormatter={(v) => `${v}M`} />
                <Tooltip formatter={(v: number) => `$${v.toFixed(1)}M`} />
                <Bar dataKey="value" name="Cargo value" fill="#0777b3" />
                <Bar dataKey="bunker" name="Bunker cost" fill="#e18727" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
}
