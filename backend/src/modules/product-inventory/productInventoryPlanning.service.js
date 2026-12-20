// Planificacion sobre la foto del ERP + demanda de los expedientes (fase 2 v2):
// dias de cobertura, lotes que venceran antes de consumirse y conciliacion egresos SPI vs ERP.
// Todo en EMPAQUES del ERP (el expediente cuenta unidades internas: units / units_per_box).
const db = require("../../config/db");

const DEMAND_WINDOW_DAYS = 90;
const DAYS_PER_MONTH = 30.4375;
const COVERAGE_WARN_DAYS = 60;
const EXPIRY_HORIZON_DAYS = 365;
const RECONCILE_TOLERANCE = 0.5;

// Demanda diaria: el mayor entre lo despachado los ultimos 90 dias y el plan de los expedientes
// registrados (maximo contratado / meses del contrato, 12 si no hay plazo) para no subestimar items nuevos.
function dailyDemand({ dispatchedPackages = 0, plannedMonthlyPackages = 0 }) {
  return Math.max(Number(dispatchedPackages) / DEMAND_WINDOW_DAYS, Number(plannedMonthlyPackages) / DAYS_PER_MONTH);
}

function coverageStatus(days) {
  if (days === null) return "sin_demanda";
  if (days <= 0) return "quiebre";
  if (days < 30) return "critico";
  if (days < COVERAGE_WARN_DAYS) return "bajo";
  return "ok";
}

// FEFO: los pendientes de despacho salen primero y luego la demanda diaria; lo que un lote no
// alcance a consumir antes de su vencimiento queda en riesgo.
function lotsAtRisk({ lots = [], daily = 0, pending = 0, today }) {
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  let consumedBefore = 0;
  const risks = [];
  for (const lot of [...lots].sort((a, b) => String(a.expires_at || "9999").localeCompare(String(b.expires_at || "9999")))) {
    const stock = Number(lot.stock || 0);
    if (lot.expires_at) {
      const days = Math.max(0, (Date.parse(`${lot.expires_at}T00:00:00Z`) - todayMs) / 86400000);
      const capacity = Math.max(0, Number(pending) + daily * days - consumedBefore);
      const atRisk = Math.max(0, stock - capacity);
      if (days <= EXPIRY_HORIZON_DAYS && atRisk >= 1) {
        risks.push({ lot: lot.lot, expires_at: lot.expires_at, days_left: Math.round(days), stock, at_risk: Math.round(atRisk * 100) / 100 });
      }
    }
    consumedBefore += stock;
  }
  return risks;
}

const CURRENT_STOCK_SQL = `
  SELECT fam.root_id AS catalog_id, l.product_code AS code, MAX(l.product_name) AS name,
         (MAX(l.product_stock) * fam.factor)::float AS stock,
         COALESCE(JSON_AGG(JSON_BUILD_OBJECT('lot', l.lot, 'expires_at', l.expires_at, 'stock', (l.lot_stock * fam.factor)::float))
           FILTER (WHERE l.lot_stock > 0), '[]') AS lots
    FROM public.product_inventory_lots l
    JOIN public.catalog_consumable_family fam ON fam.catalog_id = l.catalog_consumable_id
   WHERE l.import_id = $1 AND l.catalog_consumable_id IS NOT NULL
     AND (l.group_name IS NULL OR l.group_name NOT IN (SELECT group_name FROM public.product_inventory_excluded_groups))
     AND l.product_code NOT IN (SELECT product_code FROM public.product_inventory_settings WHERE ignore_alerts)
   GROUP BY fam.root_id, fam.factor, l.product_code`;

async function getPlanning() {
  const { PENDING_BY_CATALOG_SQL } = require("./productInventory.service");
  const { rows: imports } = await db.query(
    `SELECT id, uploaded_at FROM public.product_inventory_imports ORDER BY is_current DESC, uploaded_at DESC LIMIT 2`,
  );
  const [current, previous] = imports;
  if (!current) return { coverage: [], expiry_risk: [], reconciliation: null };

  const [stockRes, pendingRes, demandRes, planRes, todayRes] = await Promise.all([
    db.query(CURRENT_STOCK_SQL, [current.id]),
    db.query(PENDING_BY_CATALOG_SQL),
    db.query(
      `SELECT fam.root_id AS catalog_id,
              SUM(dl.sent_units / NULLIF(fl.units_per_box, 0) * fam.factor)::float AS packages
         FROM public.consumable_dispatch_lines dl
         JOIN public.consumable_order_lines ol ON ol.id = dl.consumable_order_line_id
         JOIN public.consumable_file_lines fl ON fl.id = ol.consumable_file_line_id
         JOIN public.catalog_consumable_family fam ON fam.catalog_id = fl.catalog_consumable_id
        WHERE dl.sent_units > 0 AND fl.catalog_consumable_id IS NOT NULL
          AND COALESCE(dl.dispatch_date, dl.dispatched_at::date) > CURRENT_DATE - $1::int
        GROUP BY 1`,
      [DEMAND_WINDOW_DAYS],
    ),
    db.query(
      `SELECT fam.root_id AS catalog_id,
              SUM(fl.max_units / NULLIF(fl.units_per_box, 0) * fam.factor / CASE
                    WHEN f.contract_start IS NOT NULL AND f.contract_end IS NOT NULL
                      THEN GREATEST(1, ROUND((f.contract_end - f.contract_start + 1) / 30.4375))
                    ELSE 12 END)::float AS monthly
         FROM public.consumable_file_lines fl
         JOIN public.consumable_file_sections s ON s.id = fl.consumable_file_section_id
         JOIN public.consumable_files f ON f.id = s.consumable_file_id AND f.status = 'registered'
         JOIN public.catalog_consumable_family fam ON fam.catalog_id = fl.catalog_consumable_id
        WHERE fl.catalog_consumable_id IS NOT NULL AND fl.max_units > 0
        GROUP BY 1`,
    ),
    db.query(`SELECT (NOW() AT TIME ZONE 'America/Guayaquil')::date::text AS today`),
  ]);
  const today = todayRes.rows[0].today;
  const pending = new Map(pendingRes.rows.map((row) => [Number(row.catalog_consumable_id), Number(row.pending_packages || 0)]));
  const dispatched = new Map(demandRes.rows.map((row) => [Number(row.catalog_id), Number(row.packages || 0)]));
  const planned = new Map(planRes.rows.map((row) => [Number(row.catalog_id), Number(row.monthly || 0)]));

  const byCatalog = new Map();
  for (const row of stockRes.rows) {
    const id = Number(row.catalog_id);
    const acc = byCatalog.get(id) || { catalog_id: id, codes: [], name: row.name, stock: 0, lots: [] };
    acc.codes.push(row.code);
    acc.stock += Number(row.stock || 0);
    acc.lots.push(...(row.lots || []).map((lot) => ({ ...lot, expires_at: lot.expires_at ? String(lot.expires_at).slice(0, 10) : null })));
    byCatalog.set(id, acc);
  }
  // Items con demanda pero sin existencia en el ERP tambien cuentan (cobertura 0).
  for (const id of new Set([...pending.keys(), ...dispatched.keys()])) {
    if (!byCatalog.has(id)) byCatalog.set(id, { catalog_id: id, codes: [], name: null, stock: 0, lots: [] });
  }

  const coverage = [];
  const expiryRisk = [];
  for (const item of byCatalog.values()) {
    const daily = dailyDemand({ dispatchedPackages: dispatched.get(item.catalog_id), plannedMonthlyPackages: planned.get(item.catalog_id) });
    const pend = pending.get(item.catalog_id) || 0;
    const free = item.stock - pend;
    const days = daily > 0 ? Math.max(0, Math.floor(free / daily)) : (pend > item.stock ? 0 : null);
    const status = coverageStatus(days);
    if (["quiebre", "critico", "bajo"].includes(status)) {
      coverage.push({
        catalog_id: item.catalog_id, codes: item.codes.join(", "), name: item.name, stock: item.stock,
        pending_packages: Math.round(pend * 100) / 100, monthly_demand: Math.round(daily * DAYS_PER_MONTH * 100) / 100,
        coverage_days: days, status,
      });
    }
    // Sin demanda en SPI no hay base para estimar: esos lotes ya salen en "Lotes por vencer" de Alertas.
    if (daily <= 0 && pend <= 0) continue;
    for (const risk of lotsAtRisk({ lots: item.lots, daily, pending: pend, today })) {
      expiryRisk.push({ catalog_id: item.catalog_id, codes: item.codes.join(", "), name: item.name, monthly_demand: Math.round(daily * DAYS_PER_MONTH * 100) / 100, ...risk });
    }
  }

  const catalogIds = [...byCatalog.keys()];
  if (catalogIds.length) {
    const { rows: names } = await db.query("SELECT id, name FROM public.catalog_consumables WHERE id = ANY($1::int[])", [catalogIds]);
    const nameById = new Map(names.map((row) => [Number(row.id), row.name]));
    [...coverage, ...expiryRisk].forEach((row) => { row.catalog_name = nameById.get(row.catalog_id) || null; row.name = row.name || row.catalog_name; });
  }
  coverage.sort((a, b) => (a.coverage_days ?? 0) - (b.coverage_days ?? 0));
  expiryRisk.sort((a, b) => a.days_left - b.days_left);

  return { today, coverage, expiry_risk: expiryRisk, reconciliation: previous ? await reconcile(previous, current) : null };
}

// Entre dos cargas: lo que SPI registro como egreso (en empaques) frente a cuanto bajo la
// existencia del ERP. Solo items con egresos SPI en la ventana; un ingreso de compra en el ERP
// tambien explica diferencias, por eso es informativo.
async function reconcile(previous, current) {
  const { rows } = await db.query(
    `WITH erp AS (
       SELECT root_id AS catalog_id,
              SUM(stock) FILTER (WHERE import_id = $1)::float AS before,
              SUM(stock) FILTER (WHERE import_id = $2)::float AS after,
              STRING_AGG(DISTINCT product_code, ', ') AS codes
         FROM (SELECT import_id, fam.root_id, product_code, MAX(product_stock) * fam.factor AS stock
                 FROM public.product_inventory_lots
                 JOIN public.catalog_consumable_family fam ON fam.catalog_id = catalog_consumable_id
                WHERE import_id IN ($1, $2) AND catalog_consumable_id IS NOT NULL
                GROUP BY import_id, fam.root_id, fam.factor, product_code) per_code
        GROUP BY root_id
     ), spi AS (
       SELECT fam.root_id AS catalog_id,
              SUM(dl.sent_units / NULLIF(fl.units_per_box, 0) * fam.factor)::float AS packages,
              STRING_AGG(DISTINCT dl.egreso_number, ', ') AS egresos
         FROM public.consumable_dispatch_lines dl
         JOIN public.consumable_order_lines ol ON ol.id = dl.consumable_order_line_id
         JOIN public.consumable_file_lines fl ON fl.id = ol.consumable_file_line_id
         JOIN public.catalog_consumable_family fam ON fam.catalog_id = fl.catalog_consumable_id
        WHERE dl.sent_units > 0 AND fl.catalog_consumable_id IS NOT NULL
          AND dl.dispatched_at > $3 AND dl.dispatched_at <= $4
        GROUP BY 1
     )
     SELECT spi.catalog_id, c.name, erp.codes, COALESCE(erp.before, 0) AS erp_before, COALESCE(erp.after, 0) AS erp_after,
            spi.packages AS spi_packages, spi.egresos
       FROM spi
       JOIN public.catalog_consumables c ON c.id = spi.catalog_id
       LEFT JOIN erp ON erp.catalog_id = spi.catalog_id`,
    [previous.id, current.id, previous.uploaded_at, current.uploaded_at],
  );
  const items = rows.map((row) => {
    const erpDrop = Math.round((Number(row.erp_before) - Number(row.erp_after)) * 100) / 100;
    const spi = Math.round(Number(row.spi_packages || 0) * 100) / 100;
    const diff = Math.round((spi - erpDrop) * 100) / 100;
    const status = Math.abs(diff) <= RECONCILE_TOLERANCE ? "cuadra" : diff > 0 ? "erp_no_desconto" : "erp_bajo_mas";
    return { ...row, erp_drop: erpDrop, spi_packages: spi, difference: diff, status };
  }).sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference));
  return { from: previous.uploaded_at, to: current.uploaded_at, items };
}

module.exports = { getPlanning, dailyDemand, coverageStatus, lotsAtRisk };
