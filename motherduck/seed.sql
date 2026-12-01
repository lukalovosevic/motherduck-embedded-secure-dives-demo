-- =====================================================================
-- seed.sql — dummy data for the "SeaTrace" vessel-tracking SaaS demo
-- Terraform runs it against the database it creates (infra/terraform/motherduck.tf):
--   duckdb "md:seatrace" -f motherduck/seed.sql
-- Everything is deterministic (hash-based noise), so re-runs give the same data.
-- A tenant is one SeaTrace customer company (nordic, pacific). The tenant_map
-- table (service account -> tenant) is written by Terraform from its tenants
-- variable, not here.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Reference: operating regions (centre point used to place vessels)
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE regions AS
SELECT * FROM (VALUES
  ('North Sea',      56.0,    3.0),
  ('Baltic Sea',     57.5,   19.0),
  ('Mediterranean',  36.0,   16.0),
  ('East Asia',      31.0,  127.0),
  ('Southeast Asia',  4.0,  106.0),
  ('US West Coast',  35.0, -124.5)
) r(region, center_lat, center_lon);

-- ---------------------------------------------------------------------
-- PUBLIC: vessel registry (from public AIS static messages)
--   vessels  1..10 -> operated by tenant "nordic"  (bulk carriers)
--   vessels 11..20 -> operated by tenant "pacific" (reefers)
--   vessels 21..40 -> other vessels (public traffic only)
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE vessels AS
WITH n AS (SELECT range AS i FROM range(1, 41))
SELECT
  i                                                         AS vessel_no,
  (200000000 + i * 7919)::BIGINT                            AS mmsi,
  (9100000 + i * 37)::BIGINT                                AS imo,
  CASE
    WHEN i <= 10 THEN ['Nordic Fjord','Nordic Aurora','Nordic Granite','Nordic Tern','Nordic Saga',
                       'Nordic Bergen','Nordic Skagen','Nordic Gotland','Nordic Hekla','Nordic Viking'][i]
    WHEN i <= 20 THEN ['Pacific Frost','Pacific Mango','Pacific Coral','Pacific Kiwi','Pacific Pearl',
                       'Pacific Breeze','Pacific Orca','Pacific Lotus','Pacific Sakura','Pacific Tide'][i - 10]
    ELSE ['Atlantic Star','Maersk Elba','Cosco Harmony','MSC Aurora','Stena Polaris','Ever Gentle',
          'Hapag Lima','ONE Crane','Yang Ming Unity','CMA Brazil','Front Eagle','Torm Helene',
          'Golar Ice','BW Pavilion','Seaspan Dawn','Hoegh Target','Wallenius Ocean','Star Bulk Alpha',
          'Navios Luna','Eagle Bulk Kite'][i - 20]
  END                                                       AS vessel_name,
  CASE
    WHEN i <= 10 THEN 'Bulk Carrier'
    WHEN i <= 20 THEN 'Reefer'
    ELSE ['Container Ship','Tanker','Bulk Carrier','LNG Carrier','Car Carrier'][1 + i % 5]
  END                                                       AS vessel_type,
  ['Norway','Liberia','Marshall Islands','Panama','Singapore','Malta','Denmark','Japan'][1 + (i * 3) % 8] AS flag,
  (25000 + (hash(i, 'dwt') % 160000))::INTEGER              AS dwt,
  (2004 + (hash(i, 'built') % 20))::INTEGER                 AS built_year,
  CASE
    WHEN i <= 10 THEN ['North Sea','Baltic Sea','Mediterranean'][1 + i % 3]
    WHEN i <= 20 THEN ['East Asia','Southeast Asia','US West Coast'][1 + i % 3]
    ELSE ['North Sea','Baltic Sea','Mediterranean','East Asia','Southeast Asia','US West Coast'][1 + i % 6]
  END                                                       AS home_region
FROM n;

-- ---------------------------------------------------------------------
-- PUBLIC: AIS position reports — 40 vessels, every 2h for the last 7 days
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE ais_positions AS
WITH t AS (
  SELECT range AS step,
         (date_trunc('hour', TIMESTAMP '2026-11-08 12:00:00') - INTERVAL 2 HOUR * range) AS ts
  FROM range(0, 84)
)
SELECT
  v.mmsi,
  t.ts,
  v.home_region                                                                  AS region,
  round(r.center_lat + 2.5 * sin(t.step * 0.06 + v.vessel_no)
        + ((hash(v.mmsi, t.step, 'lat') % 1000) / 1000.0 - 0.5) * 0.3, 4)       AS lat,
  round(r.center_lon + 4.0 * cos(t.step * 0.045 + v.vessel_no * 1.7)
        + ((hash(v.mmsi, t.step, 'lon') % 1000) / 1000.0 - 0.5) * 0.3, 4)       AS lon,
  round(6 + (hash(v.mmsi, t.step, 'sog') % 1000) / 1000.0 * 10, 1)               AS sog_knots,
  (hash(v.mmsi, t.step, 'cog') % 360)::INTEGER                                   AS cog_deg,
  CASE WHEN hash(v.mmsi, t.step, 'nav') % 10 = 0 THEN 'At anchor'
       WHEN hash(v.mmsi, t.step, 'nav') % 10 = 1 THEN 'Moored'
       ELSE 'Under way using engine' END                                         AS nav_status
FROM vessels v
JOIN regions r ON r.region = v.home_region
CROSS JOIN t;

-- ---------------------------------------------------------------------
-- PRIVATE (per tenant): which vessels each tenant operates/charters
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE tenant_fleet AS
SELECT
  CASE WHEN vessel_no <= 10 THEN 'nordic' ELSE 'pacific' END AS tenant_id,
  mmsi,
  vessel_name,
  home_region                                                AS region,
  CASE WHEN vessel_no % 2 = 0 THEN 'Owned' ELSE 'Time-chartered' END AS fleet_status
FROM vessels
WHERE vessel_no <= 20;

-- ---------------------------------------------------------------------
-- PRIVATE (per tenant): voyage enrichment (cargo, commercials, costs)
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE voyages AS
WITH base AS (
  SELECT f.*, k AS leg
  FROM tenant_fleet f CROSS JOIN range(1, 4) AS r(k)
)
SELECT
  upper(tenant_id[1:3]) || '-' || lpad((row_number() OVER (ORDER BY tenant_id, mmsi, leg))::VARCHAR, 4, '0') AS voyage_id,
  tenant_id,
  mmsi,
  vessel_name,
  region,
  CASE region
    WHEN 'North Sea'      THEN ['Rotterdam','Hamburg','Antwerp','Bergen'][1 + (hash(mmsi, leg, 'o') % 4)::INT]
    WHEN 'Baltic Sea'     THEN ['Gdansk','Klaipeda','Riga','Stockholm'][1 + (hash(mmsi, leg, 'o') % 4)::INT]
    WHEN 'Mediterranean'  THEN ['Genoa','Piraeus','Valencia','Koper'][1 + (hash(mmsi, leg, 'o') % 4)::INT]
    WHEN 'East Asia'      THEN ['Busan','Shanghai','Yokohama','Kaohsiung'][1 + (hash(mmsi, leg, 'o') % 4)::INT]
    WHEN 'Southeast Asia' THEN ['Singapore','Port Klang','Laem Chabang','Manila'][1 + (hash(mmsi, leg, 'o') % 4)::INT]
    ELSE                       ['Long Beach','Oakland','Seattle','Vancouver'][1 + (hash(mmsi, leg, 'o') % 4)::INT]
  END                                                                       AS origin_port,
  CASE region
    WHEN 'North Sea'      THEN ['Immingham','Le Havre','Gothenburg','Aberdeen'][1 + (hash(mmsi, leg, 'd') % 4)::INT]
    WHEN 'Baltic Sea'     THEN ['Helsinki','Tallinn','Szczecin','Aarhus'][1 + (hash(mmsi, leg, 'd') % 4)::INT]
    WHEN 'Mediterranean'  THEN ['Marseille','Algeciras','Trieste','Izmir'][1 + (hash(mmsi, leg, 'd') % 4)::INT]
    WHEN 'East Asia'      THEN ['Tokyo','Qingdao','Ningbo','Osaka'][1 + (hash(mmsi, leg, 'd') % 4)::INT]
    WHEN 'Southeast Asia' THEN ['Ho Chi Minh','Jakarta','Tanjung Pelepas','Cebu'][1 + (hash(mmsi, leg, 'd') % 4)::INT]
    ELSE                       ['Los Angeles','San Diego','Tacoma','Ensenada'][1 + (hash(mmsi, leg, 'd') % 4)::INT]
  END                                                                       AS destination_port,
  (DATE '2026-09-01' + INTERVAL 1 DAY * (leg * 21 + hash(mmsi, leg) % 10))::DATE AS departure_date,
  (DATE '2026-09-01' + INTERVAL 1 DAY * (leg * 21 + 9 + hash(mmsi, leg) % 10))::DATE AS eta_date,
  CASE tenant_id
    WHEN 'nordic' THEN ['Iron Ore','Coal','Grain','Timber','Fertilizer'][1 + (hash(mmsi, leg, 'c') % 5)::INT]
    ELSE               ['Bananas','Frozen Fish','Avocados','Pharmaceuticals','Berries'][1 + (hash(mmsi, leg, 'c') % 5)::INT]
  END                                                                       AS cargo_type,
  (8000 + hash(mmsi, leg, 't') % 60000)::INTEGER                            AS cargo_tonnes,
  CASE tenant_id
    WHEN 'nordic' THEN ['Thyssen Steel AG','Baltic Energy Oy','Agro Trade BV','Holz Nord GmbH'][1 + (hash(mmsi, leg, 'k') % 4)::INT]
    ELSE               ['FreshCo Japan KK','Sea Harvest Pte','Andes Produce SA','Medi Cold Chain Inc'][1 + (hash(mmsi, leg, 'k') % 4)::INT]
  END                                                                       AS consignee,
  (1500000 + hash(mmsi, leg, 'v') % 18000000)::BIGINT                       AS cargo_value_usd,
  (11000 + hash(mmsi, leg, 'r') % 24000)::INTEGER                           AS charter_rate_usd_day,
  (90000 + hash(mmsi, leg, 'f') % 400000)::INTEGER                          AS bunker_cost_usd,
  'internal note: renegotiate laycan with ' || (hash(mmsi, leg) % 9)::VARCHAR AS ops_notes
FROM base;

-- ---------------------------------------------------------------------
-- PRIVATE + COMMERCIAL (managers only — table-level security)
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE contracts AS
WITH n AS (SELECT range AS i FROM range(1, 13))
SELECT
  'CT-' || lpad(i::VARCHAR, 3, '0')                                  AS contract_id,
  CASE WHEN i <= 6 THEN 'nordic' ELSE 'pacific' END                  AS tenant_id,
  CASE WHEN i <= 6 THEN ['Vale SA','Rio Tinto','Cargill','Glencore','Yara','Stora Enso'][i]
       ELSE ['Dole Asia','Maruha Nichiro','Mission Produce','Pfizer Logistics','Driscoll''s','Chiquita'][i - 6] END AS counterparty,
  CASE WHEN i % 3 = 0 THEN 'COA' WHEN i % 3 = 1 THEN 'Time Charter' ELSE 'Voyage Charter' END AS contract_type,
  (DATE '2026-01-01' + INTERVAL 1 MONTH * (i % 6))::DATE             AS start_date,
  (DATE '2027-01-01' + INTERVAL 1 MONTH * (i % 9))::DATE             AS end_date,
  (12000 + hash(i, 'rate') % 22000)::INTEGER                         AS day_rate_usd,
  (4000000 + hash(i, 'tv') % 30000000)::BIGINT                       AS total_value_usd,
  round(4 + (hash(i, 'm') % 1600) / 100.0, 1)                        AS margin_pct
FROM n;

-- ---------------------------------------------------------------------
-- CUSTOM DATASET for tenant "nordic": daily emissions per vessel
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE nordic_emissions AS
SELECT
  f.mmsi,
  f.vessel_name,
  f.region,
  (DATE '2026-10-09' + INTERVAL 1 DAY * d)::DATE                     AS day,
  round(180 + (hash(f.mmsi, d, 'nm') % 220), 0)                      AS distance_nm,
  round(18 + (hash(f.mmsi, d, 'fuel') % 1700) / 100.0, 2)            AS fuel_t,
  round((18 + (hash(f.mmsi, d, 'fuel') % 1700) / 100.0) * 3.114, 2)  AS co2_t,
  f.region IN ('North Sea', 'Baltic Sea')                            AS in_eca_zone,
  ['A','B','C','C','D','E'][1 + (hash(f.mmsi, 'cii') % 6)::INT]             AS cii_rating,
  round((18 + (hash(f.mmsi, d, 'fuel') % 1700) / 100.0) * 640, 0)    AS fuel_cost_usd
FROM tenant_fleet f CROSS JOIN range(0, 30) AS r(d)
WHERE f.tenant_id = 'nordic';

-- ---------------------------------------------------------------------
-- CUSTOM DATASET for tenant "pacific": reefer port calls
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE pacific_port_calls AS
SELECT
  'PC-' || lpad((row_number() OVER (ORDER BY f.mmsi, k))::VARCHAR, 3, '0') AS port_call_id,
  f.mmsi,
  f.vessel_name,
  f.region,
  CASE f.region
    WHEN 'East Asia'      THEN ['Busan','Shanghai','Yokohama','Kaohsiung'][1 + (hash(f.mmsi, k) % 4)::INT]
    WHEN 'Southeast Asia' THEN ['Singapore','Port Klang','Laem Chabang','Manila'][1 + (hash(f.mmsi, k) % 4)::INT]
    ELSE                       ['Long Beach','Oakland','Seattle','Vancouver'][1 + (hash(f.mmsi, k) % 4)::INT]
  END                                                                AS port,
  (TIMESTAMP '2026-08-01 06:00:00' + INTERVAL 1 HOUR * (k * 230 + hash(f.mmsi, k, 'h') % 72)) AS arrival_ts,
  round((hash(f.mmsi, k, 'w') % 960) / 10.0, 1)                      AS berth_wait_hours,
  (120 + hash(f.mmsi, k, 'p') % 380)::INTEGER                        AS reefer_plugs_used,
  (hash(f.mmsi, k, 'x') % 4)::INTEGER                                AS temp_excursions,
  (round((hash(f.mmsi, k, 'w') % 960) / 10.0, 1) * 1250)::INTEGER    AS demurrage_usd
FROM tenant_fleet f CROSS JOIN range(1, 9) AS r(k)
WHERE f.tenant_id = 'pacific';
