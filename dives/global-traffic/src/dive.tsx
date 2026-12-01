// SeaTrace · Global Vessel Traffic
// SHARED dive, PUBLIC data only: every tenant sees exactly the same numbers.
// Only the access banner (my_access) differs per user.
import { useSQLQuery } from '@motherduck/react-sql-query';
import { ShieldCheck } from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Scatter, ScatterChart,
  Tooltip, XAxis, YAxis, ZAxis, Legend,
} from 'recharts';

// Data mounts (share URL + alias) are declared in ../blueprint.yml.

const N = (v: unknown): number => (v == null ? 0 : Number(v));
const PALETTE = ['#0777b3', '#bd4e35', '#2d7a00', '#e18727', '#638cad', '#adadad'];
const TEXT = '#231f20';
const MUTED = '#6a6a6a';

function Kpi({ label, value, loading }: { label: string; value: string; loading: boolean }) {
  return (
    <div>
      {loading ? (
        <div className="h-10 w-24 animate-pulse rounded bg-gray-200" />
      ) : (
        <p className="text-4xl font-bold" style={{ color: TEXT }}>{value}</p>
      )}
      <p className="mt-1 text-sm" style={{ color: MUTED }}>{label}</p>
    </div>
  );
}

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

export default function GlobalTraffic() {
  const kpis = useSQLQuery(`
    SELECT count(DISTINCT mmsi) AS vessels,
           count(*) AS positions,
           round(avg(sog_knots), 1) AS avg_sog,
           count(DISTINCT region) AS regions
    FROM "ais"."main"."ais_positions"
  `);
  const latest = useSQLQuery(`
    SELECT p.region, p.lat, p.lon, v.vessel_name, v.vessel_type
    FROM "ais"."main"."ais_positions" p
    JOIN "ais"."main"."vessels" v USING (mmsi)
    QUALIFY row_number() OVER (PARTITION BY p.mmsi ORDER BY p.ts DESC) = 1
  `);
  const byType = useSQLQuery(`
    SELECT vessel_type, count(*) AS vessels
    FROM "ais"."main"."vessels"
    GROUP BY 1 ORDER BY 2 DESC
  `);

  const k = Array.isArray(kpis.data) ? kpis.data[0] : undefined;
  const pts = (Array.isArray(latest.data) ? latest.data : []).map((r) => ({
    region: String(r.region), lat: N(r.lat), lon: N(r.lon), name: String(r.vessel_name),
  }));
  const regions = Array.from(new Set(pts.map((p) => p.region))).sort();
  const types = (Array.isArray(byType.data) ? byType.data : []).map((r) => ({
    type: String(r.vessel_type), vessels: N(r.vessels),
  }));

  return (
    <div className="p-6" style={{ background: '#f8f8f8', minHeight: '100%' }}>
      <h1 className="text-2xl font-semibold" style={{ color: TEXT }}>Global vessel traffic</h1>
      <p className="mb-3 text-sm" style={{ color: MUTED }}>
        Public AIS feed · last 7 days · identical for every SeaTrace tenant
      </p>
      <AccessBanner db="ais" />

      <div className="mb-6 grid grid-cols-4 gap-8">
        <Kpi label="Vessels tracked" value={String(N(k?.vessels))} loading={kpis.isLoading} />
        <Kpi label="AIS positions" value={N(k?.positions).toLocaleString()} loading={kpis.isLoading} />
        <Kpi label="Avg speed (kn)" value={String(N(k?.avg_sog))} loading={kpis.isLoading} />
        <Kpi label="Regions" value={String(N(k?.regions))} loading={kpis.isLoading} />
      </div>

      <div className="grid grid-cols-3 gap-6">
        <div className="col-span-2">
          <h2 className="mb-2 text-sm font-semibold" style={{ color: TEXT }}>Latest position per vessel</h2>
          {latest.isLoading ? (
            <div className="animate-pulse rounded bg-gray-100" style={{ height: 280 }} />
          ) : latest.isError ? (
            <p role="alert">{String(latest.error)}</p>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <ScatterChart margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                <XAxis type="number" dataKey="lon" name="Longitude" domain={[-180, 180]} fontSize={11} />
                <YAxis type="number" dataKey="lat" name="Latitude" domain={[-20, 70]} fontSize={11} />
                <ZAxis range={[40, 40]} />
                <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {regions.map((reg, i) => (
                  <Scatter key={reg} name={reg} data={pts.filter((p) => p.region === reg)} fill={PALETTE[i % PALETTE.length]} />
                ))}
              </ScatterChart>
            </ResponsiveContainer>
          )}
        </div>
        <div>
          <h2 className="mb-2 text-sm font-semibold" style={{ color: TEXT }}>Vessels by type</h2>
          {byType.isLoading ? (
            <div className="animate-pulse rounded bg-gray-100" style={{ height: 280 }} />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={types} layout="vertical" margin={{ left: 30 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                <XAxis type="number" fontSize={11} allowDecimals={false} />
                <YAxis type="category" dataKey="type" fontSize={11} width={90} />
                <Tooltip />
                <Bar dataKey="vessels" fill="#0777b3" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
}
