// Candidatos a piloto de LabControl. SOLO LECTURA (SET TRANSACTION READ ONLY + ROLLBACK).
// Requiere: gcloud auth login (Secret Manager DB_PASSWORD, proyecto famspi-sbox).
// Uso (desde backend/): NODE_PATH=./node_modules node ../docs/informes_y_documentacion_procesos/saas_consumibles/fase0/scripts/candidatos_piloto.js
const { execSync } = require("child_process");
const { Client } = require("pg");
(async () => {
  const password = execSync('gcloud secrets versions access latest --secret="DB_PASSWORD" --project="famspi-sbox"', { encoding: "utf8" }).trim();
  const c = new Client({ host: "ep-wispy-moon-aqszgsal.c-8.us-east-1.aws.neon.tech", port: 5432, database: "neondb", user: "neondb_owner", password, ssl: { rejectUnauthorized: false } });
  await c.connect();
  await c.query("BEGIN; SET TRANSACTION READ ONLY");
  const { rows } = await c.query(`
    -- El cliente es client_requests (public.clients es legacy). Tras la corrección CC-LC-008 viene en f.client_id.
    WITH f AS (SELECT f.*, COALESCE(f.client_id, NULLIF(f.metadata->'standalone'->>'client_id', '')::int) AS cid
                 FROM public.consumable_files f WHERE f.status = 'registered'),
    d AS (SELECT o.consumable_file_id, dl.* FROM public.consumable_dispatch_lines dl JOIN public.consumable_orders o ON o.id = dl.consumable_order_id)
    SELECT cr.id AS client_id, cr.commercial_name AS cliente, cr.establishment_city AS ciudad, cr.client_sector AS sector,
           count(DISTINCT f.id) AS expedientes, string_agg(DISTINCT f.process_name, ' | ') AS procesos,
           (SELECT count(*) FROM d WHERE d.consumable_file_id = ANY(array_agg(f.id))) AS lineas_despacho,
           (SELECT count(*) FROM d WHERE d.consumable_file_id = ANY(array_agg(f.id)) AND d.lot IS NOT NULL) AS con_lote,
           (SELECT count(DISTINCT to_char(COALESCE(d.dispatch_date, d.dispatched_at::date),'YYYY-MM')) FROM d WHERE d.consumable_file_id = ANY(array_agg(f.id))) AS meses_despacho,
           (SELECT max(COALESCE(d.dispatch_date, d.dispatched_at::date)) FROM d WHERE d.consumable_file_id = ANY(array_agg(f.id))) AS ultimo_despacho,
           max(f.contract_end) AS fin_contrato
      FROM f JOIN public.client_requests cr ON cr.id = f.cid
     GROUP BY cr.id ORDER BY lineas_despacho DESC NULLS LAST`);
  console.table(rows);
  await c.query("ROLLBACK"); await c.end();
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
