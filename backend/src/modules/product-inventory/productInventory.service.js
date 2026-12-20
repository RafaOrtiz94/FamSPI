const crypto = require("crypto");
const db = require("../../config/db");
const { parseInventoryCsv } = require("./productInventory.parser");

const LOT_COLUMNS = [
  "product_code", "product_name", "class_code", "group_name", "warehouse", "sanitary_registration",
  "product_stock", "lot_stock", "unit", "section", "lot", "manufactured_at", "expires_at", "stand",
];
const LOT_TYPES = [
  "text", "text", "text", "text", "text", "text",
  "numeric", "numeric", "text", "text", "text", "date", "date", "text",
];

function buildError(message, { status = 400, code = "PRODUCT_INVENTORY_ERROR", details = null } = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  if (details) error.details = details;
  return error;
}

function parseUpload(fileBase64) {
  if (!fileBase64) throw buildError("Archivo CSV requerido", { code: "FILE_REQUIRED" });
  const { rows, errors } = parseInventoryCsv(Buffer.from(String(fileBase64), "base64"));
  if (!rows.length) {
    throw buildError("El archivo no contiene filas de inventario reconocibles", { code: "EMPTY_FILE", details: { errors: errors.slice(0, 20) } });
  }
  return { rows, errors };
}

// Un producto por codigo: existencia total (el ERP la repite en cada lote) y cantidad de lotes.
function summarizeProducts(rows) {
  const products = new Map();
  for (const row of rows) {
    const current = products.get(row.product_code);
    if (current) current.lots += 1;
    else products.set(row.product_code, { code: row.product_code, name: row.product_name, stock: Number(row.product_stock), lots: 1 });
  }
  return products;
}

// La foto del ERP vale para el dia en que se cargo (hora de Ecuador).
const TIME_ZONE = "America/Guayaquil";
const REMOVED_RATIO_WARNING = 0.2;

// Senales de un archivo equivocado (repetido, filtrado o incompleto). No bloquean: exigen
// que quien carga lo confirme de forma explicita.
function importWarnings({ before, after, diff, beforeWarehouses, afterWarehouses }) {
  if (!before.size) return [];
  const warnings = [];
  if (!diff.added.length && !diff.removed.length && !diff.changed.length) {
    warnings.push({ code: "NO_CHANGES", message: "El archivo tiene exactamente las mismas existencias que la carga vigente. Verifica que sea el reporte de hoy." });
  }
  if (diff.removed.length >= Math.max(5, before.size * REMOVED_RATIO_WARNING)) {
    const pct = Math.round((diff.removed.length / before.size) * 100);
    warnings.push({ code: "MANY_REMOVED", message: `${diff.removed.length} productos (${pct} %) dejan de aparecer. Puede ser un reporte filtrado o incompleto.` });
  }
  const missing = [...beforeWarehouses].filter((w) => !afterWarehouses.has(w));
  if (missing.length) {
    warnings.push({ code: "MISSING_WAREHOUSE", message: `No vienen las bodegas ${missing.join(", ")}, que si estaban en la carga vigente.` });
  }
  return warnings;
}

const warehousesOf = (rows) => new Set(rows.map((row) => row.warehouse).filter(Boolean));

function diffProducts(before, after) {
  const added = [];
  const removed = [];
  const changed = [];
  for (const [code, product] of after) {
    const prev = before.get(code);
    if (!prev) added.push(product);
    else if (prev.stock !== product.stock) changed.push({ ...product, previous_stock: prev.stock, delta: product.stock - prev.stock });
  }
  for (const [code, product] of before) if (!after.has(code)) removed.push(product);
  return { added, removed, changed };
}

async function getCurrentRows(client = db) {
  const { rows } = await client.query(
    `SELECT l.product_code, l.product_name, l.product_stock::float AS product_stock, l.warehouse
       FROM public.product_inventory_lots l
       JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current`,
  );
  return rows;
}

async function countCatalogMatches(codes, client = db) {
  const { rows } = await client.query(
    `SELECT COUNT(DISTINCT TRIM(supplier_code))::int AS matched
       FROM public.catalog_consumables
      WHERE TRIM(supplier_code) = ANY($1::text[])`,
    [codes],
  );
  return rows[0]?.matched || 0;
}

// Enlace lote -> catalogo: automatico por supplier_code y luego el manual, que tiene prioridad.
async function applyCatalogLinks(client, importId) {
  await client.query("UPDATE public.product_inventory_lots SET catalog_consumable_id = NULL WHERE import_id = $1", [importId]);
  await client.query(
    `UPDATE public.product_inventory_lots l
        SET catalog_consumable_id = c.id
       FROM (SELECT DISTINCT ON (TRIM(supplier_code)) id, TRIM(supplier_code) AS code
               FROM public.catalog_consumables
              WHERE supplier_code IS NOT NULL
              ORDER BY TRIM(supplier_code), id) c
      WHERE l.import_id = $1 AND l.product_code = c.code`,
    [importId],
  );
  await client.query(
    `UPDATE public.product_inventory_lots l
        SET catalog_consumable_id = k.catalog_consumable_id
       FROM public.product_inventory_links k
      WHERE l.import_id = $1 AND l.product_code = k.product_code`,
    [importId],
  );
}

// Serializa cargas CSV y sincronizaciones de Silver (una sola foto vigente).
const SNAPSHOT_LOCK = 3830001;

// Huella de la foto: mismas filas en cualquier orden => mismo hash. Sirve para no duplicar cargas identicas.
function snapshotHash(rows) {
  const lines = rows.map((row) => JSON.stringify(LOT_COLUMNS.map((col) => row[col] ?? null))).sort();
  return crypto.createHash("sha256").update(lines.join("\n")).digest("hex");
}

// Guarda una foto completa como la vigente (CSV o sincronizacion). Requiere una transaccion abierta.
async function insertSnapshot(client, rows, { fileName = null, userId = null, source }) {
  await client.query("UPDATE public.product_inventory_imports SET is_current = FALSE WHERE is_current");
  const { rows: [header] } = await client.query(
    `INSERT INTO public.product_inventory_imports (file_name, uploaded_by, row_count, product_count, is_current, source, content_hash)
     VALUES ($1, $2, $3, $4, TRUE, $5, $6)
     RETURNING id, file_name, uploaded_by, uploaded_at, row_count, product_count, source`,
    [fileName, userId, rows.length, summarizeProducts(rows).size, source, snapshotHash(rows)],
  );
  const arrays = LOT_COLUMNS.map((col) => rows.map((row) => row[col]));
  await client.query(
    `INSERT INTO public.product_inventory_lots (import_id, ${LOT_COLUMNS.join(", ")})
     SELECT $1, * FROM UNNEST(${LOT_TYPES.map((t, i) => `$${i + 2}::${t}[]`).join(", ")})`,
    [header.id, ...arrays],
  );
  await applyCatalogLinks(client, header.id);
  return header;
}

async function previewImport({ fileBase64 }) {
  const { rows, errors } = parseUpload(fileBase64);
  const after = summarizeProducts(rows);
  const currentRows = await getCurrentRows();
  const before = summarizeProducts(currentRows);
  const diff = diffProducts(before, after);
  return {
    warnings: importWarnings({ before, after, diff, beforeWarehouses: warehousesOf(currentRows), afterWarehouses: warehousesOf(rows) }),
    row_count: rows.length,
    product_count: after.size,
    catalog_matched: await countCatalogMatches([...after.keys()]),
    error_count: errors.length,
    errors: errors.slice(0, 20),
    has_previous: before.size > 0,
    diff,
  };
}

async function confirmImport({ fileBase64, fileName, acknowledgeWarnings = false, user }) {
  const { rows, errors } = parseUpload(fileBase64);
  // ERP manda: una foto incompleta haria "desaparecer" productos, asi que no se acepta parcial.
  if (errors.length) {
    throw buildError(`${errors.length} linea(s) no reconocidas; revise el archivo`, { code: "INVALID_ROWS", details: { errors: errors.slice(0, 20) } });
  }
  const after = summarizeProducts(rows);
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [SNAPSHOT_LOCK]);
    const currentRows = await getCurrentRows(client);
    const before = summarizeProducts(currentRows);
    const warnings = importWarnings({
      before, after, diff: diffProducts(before, after), beforeWarehouses: warehousesOf(currentRows), afterWarehouses: warehousesOf(rows),
    });
    if (warnings.length && !acknowledgeWarnings) {
      throw buildError("El archivo tiene advertencias: revisalas y confirma de forma explicita", { status: 409, code: "IMPORT_WARNINGS", details: { warnings } });
    }
    const header = await insertSnapshot(client, rows, { fileName, userId: user.id, source: "csv" });
    await client.query("COMMIT");
    return { import: header, diff: diffProducts(before, after) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function listCurrent({ search, group } = {}) {
  const params = [];
  const where = [];
  if (search) {
    params.push(`%${String(search).toLowerCase()}%`);
    where.push(`(LOWER(l.product_name) LIKE $${params.length} OR LOWER(l.product_code) LIKE $${params.length})`);
  }
  if (group) {
    params.push(group);
    where.push(`l.group_name = $${params.length}`);
  }
  const { rows } = await db.query(
    `SELECT l.product_code AS code,
            MAX(l.product_name) AS name,
            MAX(l.group_name) AS group_name,
            MAX(l.unit) AS unit,
            MAX(l.product_stock)::float AS stock,
            (MIN(l.expires_at) FILTER (WHERE l.lot_stock > 0))::text AS next_expiry,
            MAX(l.catalog_consumable_id) AS catalog_consumable_id,
            MAX(c.name) AS catalog_name,
            MAX(p.base_units_per_erp_unit)::float AS base_units_per_erp_unit,
            MAX(p.presentation_kind) AS presentation_kind,
            MAX(p.notes) AS presentation_notes,
            MAX(p.reviewed_at) AS presentation_reviewed_at,
            MAX(root.id) AS family_catalog_id,
            MAX(root.name) AS family_catalog_name,
            MAX(root.units_per_kit)::float AS family_units_per_kit,
            CASE WHEN MAX(p.product_code) IS NOT NULL THEN 'reviewed'
                 WHEN MAX(l.catalog_consumable_id) IS NOT NULL THEN 'unreviewed'
                 ELSE 'unlinked' END AS equivalence_status,
            CASE WHEN MAX(k.catalog_consumable_id) IS NOT NULL THEN 'manual'
                 WHEN MAX(l.catalog_consumable_id) IS NOT NULL THEN 'auto' END AS link_source,
            MAX(s.min_stock)::float AS min_stock,
            COALESCE(BOOL_OR(s.ignore_alerts), FALSE) AS ignore_alerts,
            JSON_AGG(JSON_BUILD_OBJECT(
              'lot', l.lot, 'stock', l.lot_stock::float, 'expires_at', l.expires_at,
              'section', l.section, 'stand', l.stand, 'warehouse', l.warehouse
            ) ORDER BY l.expires_at NULLS LAST) AS lots
       FROM public.product_inventory_lots l
       JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
       LEFT JOIN public.product_inventory_settings s ON s.product_code = l.product_code
       LEFT JOIN public.product_inventory_links k ON k.product_code = l.product_code
       LEFT JOIN public.catalog_consumables c ON c.id = l.catalog_consumable_id
       LEFT JOIN public.product_inventory_presentations p ON p.product_code = l.product_code
       LEFT JOIN public.catalog_consumables root ON root.id = COALESCE(c.product_root_id, c.id)
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      GROUP BY l.product_code
      ORDER BY MAX(l.product_name)`,
    params,
  );
  // ERP conserva cada codigo y empaque. SPI suma solo equivalencias revisadas para mostrar
  // disponibilidad operativa sin fingir que las unidades sueltas son kits fisicos.
  const families = new Map();
  for (const row of rows) {
    if (row.equivalence_status !== "reviewed" || !row.family_catalog_id) continue;
    const key = Number(row.family_catalog_id);
    const family = families.get(key) || {
      id: key,
      name: row.family_catalog_name || row.catalog_name,
      presentations: [],
    };
    family.presentations.push({
      code: row.code, name: row.name, stock: Number(row.stock || 0), unit: row.unit || null,
      kind: row.presentation_kind, units_per_presentation: Number(row.base_units_per_erp_unit),
    });
    families.set(key, family);
  }
  const kitsByCode = new Map(rows.filter((row) => row.presentation_kind === "kit").map((row) => [row.code, row]));
  return rows.map((row) => {
    const family = families.get(Number(row.family_catalog_id));
    const base = row.equivalence_status !== "reviewed" && /-FAM$/i.test(row.code) ? kitsByCode.get(row.code.replace(/-FAM$/i, "")) : null;
    const pairSuggestion = base ? {
      kit_code: base.code,
      kit_name: base.name,
      // "4 X 3 ML" en el nombre del kit = 4 unidades por kit (solo sugerencia: logistica lo confirma).
      units_per_kit: Number((String(base.name || "").match(/(\d+)\s*X\s/i) || [])[1]) || null,
    } : null;
    const result = family ? { ...row, related_presentations: family.presentations } : row;
    return pairSuggestion ? { ...result, pair_suggestion: pairSuggestion } : result;
  });
}

const DEFAULT_EXPIRY_DAYS = 90;

async function getImportRows(importId) {
  const { rows } = await db.query(
    `SELECT product_code, product_name, product_stock::float AS product_stock
       FROM public.product_inventory_lots WHERE import_id = $1`,
    [importId],
  );
  return rows;
}

// Pendiente de despacho por item de catalogo en pedidos aprobados/parciales de consumable-files.
// Misma formula que dispatchOrder: carryover + base + extra aprobado - (enviado + arrastrado).
// El expediente cuenta unidades internas (p. ej. tests: units_per_box = 750 por kit) y el ERP cuenta
// empaques (UND), asi que se compara en empaques: pendiente / units_per_box.
const PENDING_BY_CATALOG_SQL = `
  SELECT catalog_consumable_id,
         SUM(pending_units)::float AS pending_units,
         SUM(pending_units / NULLIF(units_per_box, 0))::float AS pending_packages,
         COUNT(DISTINCT order_id)::int AS orders
    FROM (
  SELECT fam.root_id AS catalog_consumable_id, fl.units_per_box / fam.factor AS units_per_box, o.id AS order_id,
         GREATEST(0,
           ol.carryover_units + ol.base_requested_units
           + CASE WHEN ol.extra_status = 'approved' THEN COALESCE(ol.approved_extra_units, 0) ELSE 0 END
           - COALESCE(d.sent, 0)) AS pending_units
    FROM public.consumable_order_lines ol
    JOIN public.consumable_orders o ON o.id = ol.consumable_order_id AND o.status IN ('approved', 'partially_dispatched')
    JOIN public.consumable_file_lines fl ON fl.id = ol.consumable_file_line_id AND fl.catalog_consumable_id IS NOT NULL
    JOIN public.catalog_consumable_family fam ON fam.catalog_id = fl.catalog_consumable_id
    LEFT JOIN (
      SELECT consumable_order_line_id,
             SUM(sent_units) + COALESCE(SUM(pending_units) FILTER (WHERE carried_forward_order_id IS NOT NULL), 0) AS sent
        FROM public.consumable_dispatch_lines GROUP BY consumable_order_line_id
    ) d ON d.consumable_order_line_id = ol.id
    ) pending_lines
   WHERE pending_units > 0
   GROUP BY catalog_consumable_id`;

// Fuera de alertas: grupos excluidos (alquileres/servicios) y productos marcados "ignorar en alertas".
const NOT_EXCLUDED_GROUP = `(l.group_name IS NULL OR l.group_name NOT IN (SELECT group_name FROM public.product_inventory_excluded_groups))
  AND l.product_code NOT IN (SELECT product_code FROM public.product_inventory_settings WHERE ignore_alerts)`;

async function getAlerts({ days } = {}) {
  const horizon = Number.isInteger(Number(days)) && Number(days) > 0 ? Math.min(Number(days), 730) : DEFAULT_EXPIRY_DAYS;
  const [expiring, stock, shortages, imports] = await Promise.all([
    db.query(
      `SELECT l.product_code AS code, l.product_name AS name, l.lot, l.lot_stock::float AS stock,
              l.expires_at::text AS expires_at, (l.expires_at - CURRENT_DATE)::int AS days_left
         FROM public.product_inventory_lots l
         JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
        WHERE l.lot_stock > 0 AND l.expires_at IS NOT NULL AND l.expires_at <= CURRENT_DATE + $1::int
          AND ${NOT_EXCLUDED_GROUP}
        ORDER BY l.expires_at, l.product_name`,
      [horizon],
    ),
    db.query(
      `SELECT p.code, p.name, p.stock, s.min_stock::float AS min_stock
         FROM (SELECT l.product_code AS code, MAX(l.product_name) AS name, MAX(l.product_stock)::float AS stock
                 FROM public.product_inventory_lots l
                 JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
                WHERE ${NOT_EXCLUDED_GROUP}
                GROUP BY l.product_code) p
         LEFT JOIN public.product_inventory_settings s ON s.product_code = p.code
        WHERE (p.stock <= 0 OR p.stock < s.min_stock)
          AND NOT (p.stock <= 0 AND EXISTS (SELECT 1 FROM public.product_inventory_presentations pp
                                             WHERE pp.product_code = p.code AND pp.presentation_kind = 'unit'))
        ORDER BY p.stock, p.name`,
    ),
    db.query(
      `WITH stock AS (
         SELECT catalog_consumable_id, STRING_AGG(code, ', ') AS code, MAX(name) AS name, SUM(stock)::float AS stock
           FROM (SELECT fam.root_id AS catalog_consumable_id, l.product_code AS code, MAX(l.product_name) AS name,
                        MAX(l.product_stock) * fam.factor AS stock
                   FROM public.product_inventory_lots l
                   JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
                   JOIN public.catalog_consumable_family fam ON fam.catalog_id = l.catalog_consumable_id
                  WHERE l.catalog_consumable_id IS NOT NULL
                  GROUP BY fam.root_id, fam.factor, l.product_code) per_code
          GROUP BY catalog_consumable_id
       )
       SELECT p.catalog_consumable_id, c.name AS catalog_name, s.code, s.name, COALESCE(s.stock, 0) AS stock,
              p.pending_units, p.pending_packages, p.orders
         FROM (${PENDING_BY_CATALOG_SQL}) p
         JOIN public.catalog_consumables c ON c.id = p.catalog_consumable_id
         LEFT JOIN stock s ON s.catalog_consumable_id = p.catalog_consumable_id
        WHERE p.pending_packages > COALESCE(s.stock, 0) + 0.0005
        ORDER BY p.pending_packages - COALESCE(s.stock, 0) DESC`,
    ),
    db.query(
      `SELECT id, uploaded_at, is_current FROM public.product_inventory_imports
        ORDER BY is_current DESC, uploaded_at DESC LIMIT 2`,
    ),
  ]);

  const [current, previous] = imports.rows;
  let changes = null;
  if (current?.is_current && previous) {
    const [after, before] = await Promise.all([getImportRows(current.id), getImportRows(previous.id)]);
    changes = { previous_uploaded_at: previous.uploaded_at, ...diffProducts(summarizeProducts(before), summarizeProducts(after)) };
  }

  return {
    expiry_days: horizon,
    expiring: expiring.rows,
    stock: stock.rows,
    shortages: shortages.rows,
    changes,
  };
}

// Ajustes por producto. Solo se cambian los campos presentes: minStock (null/"" lo borra) e ignoreAlerts.
async function setProductSettings({ code, minStock, ignoreAlerts, user }) {
  const productCode = String(code || "").trim();
  if (!productCode) throw buildError("Codigo de producto requerido", { code: "CODE_REQUIRED" });
  const touchMin = minStock !== undefined;
  const touchIgnore = ignoreAlerts !== undefined;
  if (!touchMin && !touchIgnore) throw buildError("Sin cambios", { code: "NO_CHANGES" });
  let minValue = null;
  if (touchMin && minStock !== null && minStock !== "") {
    minValue = Number(minStock);
    if (!Number.isFinite(minValue) || minValue < 0) throw buildError("Existencia minima invalida", { code: "INVALID_MIN_STOCK" });
  }
  const { rows: [saved] } = await db.query(
    `INSERT INTO public.product_inventory_settings (product_code, min_stock, ignore_alerts, updated_by, updated_at)
     VALUES ($1, $2, COALESCE($3, FALSE), $4, NOW())
     ON CONFLICT (product_code) DO UPDATE
       SET min_stock = CASE WHEN $5 THEN EXCLUDED.min_stock ELSE product_inventory_settings.min_stock END,
           ignore_alerts = COALESCE($3, product_inventory_settings.ignore_alerts),
           updated_by = EXCLUDED.updated_by, updated_at = NOW()
     RETURNING product_code, min_stock::float AS min_stock, ignore_alerts`,
    [productCode, minValue, touchIgnore ? Boolean(ignoreAlerts) : null, user.id, touchMin],
  );
  if (saved.min_stock === null && !saved.ignore_alerts) {
    await db.query("DELETE FROM public.product_inventory_settings WHERE product_code = $1", [productCode]);
  }
  return saved;
}

// Existencia vigente por item de catalogo (para el despacho de consumable-files). Solo informativo.
async function getStockByCatalog(ids) {
  const catalogIds = String(ids || "").split(",").map(Number).filter((id) => Number.isInteger(id) && id > 0);
  if (!catalogIds.length) return {};
  const { rows } = await db.query(
    `SELECT catalog_id, SUM(stock)::float AS stock, MIN(next_expiry)::text AS next_expiry, SUM(lots)::int AS lots
       FROM (SELECT l.catalog_consumable_id AS catalog_id, l.product_code,
                    MAX(l.product_stock) AS stock,
                    MIN(l.expires_at) FILTER (WHERE l.lot_stock > 0) AS next_expiry,
                    COUNT(*) FILTER (WHERE l.lot_stock > 0) AS lots
               FROM public.product_inventory_lots l
               JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
              WHERE l.catalog_consumable_id = ANY($1::int[])
              GROUP BY l.catalog_consumable_id, l.product_code) per_code
      GROUP BY catalog_id`,
    [catalogIds.slice(0, 200)],
  );
  // Lotes con existencia en orden FEFO (vence primero, sale primero) para sugerir en el despacho.
  const { rows: lots } = await db.query(
    `SELECT l.catalog_consumable_id AS catalog_id, l.lot, l.expires_at::text AS expires_at, l.lot_stock::float AS stock
       FROM public.product_inventory_lots l
       JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
      WHERE l.catalog_consumable_id = ANY($1::int[]) AND l.lot_stock > 0 AND l.lot IS NOT NULL
      ORDER BY l.expires_at NULLS LAST, l.lot`,
    [catalogIds.slice(0, 200)],
  );
  const { rows: presentations } = await db.query(
    `SELECT l.catalog_consumable_id AS catalog_id, l.product_code AS code, MAX(l.product_name) AS name,
            MAX(l.product_stock)::float AS stock, MAX(l.unit) AS unit,
            MAX(p.presentation_kind) AS presentation_kind,
            MAX(p.base_units_per_erp_unit)::float AS units_per_presentation
       FROM public.product_inventory_lots l
       JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
       LEFT JOIN public.product_inventory_presentations p ON p.product_code = l.product_code
      WHERE l.catalog_consumable_id = ANY($1::int[])
      GROUP BY l.catalog_consumable_id, l.product_code
      ORDER BY l.catalog_consumable_id, l.product_code`,
    [catalogIds.slice(0, 200)],
  );
  const result = Object.fromEntries(rows.map((row) => [row.catalog_id, { ...row, lots_detail: [], presentations: [] }]));
  for (const lot of lots) result[lot.catalog_id]?.lots_detail.push({ lot: lot.lot, expires_at: lot.expires_at, stock: lot.stock });
  for (const presentation of presentations) result[presentation.catalog_id]?.presentations.push(presentation);
  // Todos los codigos ERP revisados de la familia (kit y unidad suelta suelen estar en versiones distintas),
  // con la existencia del CSV vigente de cada codigo.
  const { rows: family } = await db.query(
    `SELECT req.id AS catalog_id, p.product_code AS code, p.presentation_kind, p.catalog_consumable_id AS presentation_catalog_id,
            p.base_units_per_erp_unit::float AS units_per_presentation,
            COALESCE(st.stock, 0)::float AS stock, st.name
       FROM public.catalog_consumables req
       JOIN public.catalog_consumables fc ON COALESCE(fc.product_root_id, fc.id) = COALESCE(req.product_root_id, req.id)
       JOIN public.product_inventory_presentations p ON p.catalog_consumable_id = fc.id
       LEFT JOIN LATERAL (
         SELECT MAX(l.product_stock) AS stock, MAX(l.product_name) AS name
           FROM public.product_inventory_lots l
           JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
          WHERE l.product_code = p.product_code
       ) st ON TRUE
      WHERE req.id = ANY($1::int[])
      ORDER BY req.id, p.base_units_per_erp_unit DESC, p.product_code`,
    [catalogIds.slice(0, 200)],
  );
  for (const row of family) {
    const key = row.catalog_id;
    if (!result[key]) result[key] = { catalog_id: key, stock: 0, lots_detail: [], presentations: [] };
    (result[key].family = result[key].family || []).push(row);
  }
  return result;
}

// catalogId null/vacio borra el enlace manual y vuelve al automatico por supplier_code.
async function setCatalogLink({ code, catalogId, user }) {
  const productCode = String(code || "").trim();
  if (!productCode) throw buildError("Codigo de producto requerido", { code: "CODE_REQUIRED" });
  const hasLink = catalogId !== null && catalogId !== undefined && catalogId !== "";
  const id = Number(catalogId);
  if (hasLink && !(Number.isInteger(id) && id > 0)) throw buildError("Item de catalogo invalido", { code: "INVALID_CATALOG_ID" });
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    if (hasLink) {
      const { rowCount } = await client.query("SELECT 1 FROM public.catalog_consumables WHERE id = $1", [id]);
      if (!rowCount) throw buildError("Item de catalogo no encontrado", { status: 404, code: "CATALOG_NOT_FOUND" });
      await client.query(
        `INSERT INTO public.product_inventory_links (product_code, catalog_consumable_id, updated_by, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (product_code) DO UPDATE
           SET catalog_consumable_id = EXCLUDED.catalog_consumable_id, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [productCode, id, user.id],
      );
    } else {
      await client.query("DELETE FROM public.product_inventory_links WHERE product_code = $1", [productCode]);
    }
    const { rows: [current] } = await client.query("SELECT id FROM public.product_inventory_imports WHERE is_current");
    if (current) await applyCatalogLinks(client, current.id);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const matches = await listCurrent({ search: productCode });
  return matches.find((product) => product.code === productCode) || { code: productCode };
}

// No se adivina la equivalencia: la presentacion elegida define la misma unidad base.
async function setPresentationEquivalence({ code, catalogId, baseUnitsPerErpUnit, presentationKind, notes = null, user }) {
  const productCode = String(code || "").trim();
  const id = Number(catalogId);
  const factor = Number(baseUnitsPerErpUnit);
  const kind = String(presentationKind || "").trim().toLowerCase();
  if (!productCode) throw buildError("Codigo de producto requerido", { code: "CODE_REQUIRED" });
  if (!Number.isInteger(id) || id <= 0) throw buildError("Presentacion de catalogo invalida", { code: "INVALID_CATALOG_ID" });
  if (!Number.isInteger(factor) || factor <= 0) throw buildError("Las unidades por presentacion deben ser un entero mayor a cero", { code: "PRESENTATION_FACTOR_REQUIRED" });
  if (!new Set(["kit", "unit", "determination", "other"]).has(kind)) throw buildError("Tipo de presentacion invalido", { code: "PRESENTATION_KIND_INVALID" });
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows: [catalog] } = await client.query("SELECT id, units_per_kit FROM public.catalog_consumables WHERE id = $1 FOR UPDATE", [id]);
    if (!catalog) throw buildError("Presentacion de catalogo no encontrada", { status: 404, code: "CATALOG_NOT_FOUND" });
    if (Math.abs(Number(catalog.units_per_kit || 0) - factor) > 0.0005) {
      throw buildError("La equivalencia debe coincidir con las unidades por kit de la presentacion elegida. Crea o selecciona la presentacion correcta primero.", { status: 409, code: "PRESENTATION_FACTOR_MISMATCH" });
    }
    await client.query(
      `INSERT INTO public.product_inventory_presentations
         (product_code, catalog_consumable_id, base_units_per_erp_unit, presentation_kind, notes, reviewed_by, reviewed_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
       ON CONFLICT (product_code) DO UPDATE SET catalog_consumable_id = EXCLUDED.catalog_consumable_id,
         base_units_per_erp_unit = EXCLUDED.base_units_per_erp_unit, presentation_kind = EXCLUDED.presentation_kind,
         notes = EXCLUDED.notes, reviewed_by = EXCLUDED.reviewed_by, reviewed_at = NOW(), updated_at = NOW()`,
      [productCode, id, factor, kind, String(notes || "").trim() || null, user.id],
    );
    await client.query(
      `INSERT INTO public.product_inventory_links (product_code, catalog_consumable_id, updated_by, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (product_code) DO UPDATE SET catalog_consumable_id = EXCLUDED.catalog_consumable_id,
         updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [productCode, id, user.id],
    );
    const { rows: [current] } = await client.query("SELECT id FROM public.product_inventory_imports WHERE is_current");
    if (current) await applyCatalogLinks(client, current.id);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const matches = await listCurrent({ search: productCode });
  return matches.find((product) => product.code === productCode) || { code: productCode };
}

async function listGroups() {
  const { rows } = await db.query(
    `SELECT g.group_name, g.products, (e.group_name IS NOT NULL) AS excluded
       FROM (SELECT l.group_name, COUNT(DISTINCT l.product_code)::int AS products
               FROM public.product_inventory_lots l
               JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
              WHERE l.group_name IS NOT NULL
              GROUP BY l.group_name) g
       LEFT JOIN public.product_inventory_excluded_groups e ON e.group_name = g.group_name
      ORDER BY g.group_name`,
  );
  return rows;
}

async function setGroupExcluded({ group, excluded, user }) {
  const groupName = String(group || "").trim();
  if (!groupName) throw buildError("Grupo requerido", { code: "GROUP_REQUIRED" });
  if (excluded) {
    await db.query(
      `INSERT INTO public.product_inventory_excluded_groups (group_name, updated_by, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (group_name) DO UPDATE SET updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [groupName, user.id],
    );
  } else {
    await db.query("DELETE FROM public.product_inventory_excluded_groups WHERE group_name = $1", [groupName]);
  }
  return { group_name: groupName, excluded: Boolean(excluded) };
}

// Vigencia de la carga actual: desactualizada si no se cargo hoy.
// Vigencia de la foto. CSV: vale el dia de la carga. Silver: uploaded_at se renueva en cada sincronizacion,
// asi que se considera vieja si pasan SYNC_STALE_MINUTES sin noticias del agente.
const SYNC_STALE_MINUTES = 30;
const UPLOADER_NAME_SQL = "COALESCE(u.fullname, u.name, CASE WHEN i.source = 'oracle_sync' THEN 'Silver (automático)' END)";

async function getStatus() {
  const [{ rows }, { rows: [sync] }] = await Promise.all([
    db.query(
      `SELECT i.uploaded_at, i.product_count, i.source, ${UPLOADER_NAME_SQL} AS uploaded_by_name,
              ((NOW() AT TIME ZONE $1)::date - (i.uploaded_at AT TIME ZONE $1)::date)::int AS age_days,
              FLOOR(EXTRACT(EPOCH FROM (NOW() - i.uploaded_at)) / 60)::int AS age_minutes
         FROM public.product_inventory_imports i
         LEFT JOIN public.users u ON u.id = i.uploaded_by
        WHERE i.is_current`,
      [TIME_ZONE],
    ),
    db.query(
      `SELECT last_attempt_at, last_result, last_message, warnings, extracted_at
         FROM public.product_inventory_sync_state WHERE id = 1`,
    ),
  ]);
  const syncInfo = sync || null;
  if (!rows[0]) return { has_import: false, stale: true, age_days: null, sync: syncInfo };
  const current = rows[0];
  const stale = current.source === "oracle_sync" ? current.age_minutes > SYNC_STALE_MINUTES : current.age_days > 0;
  return { has_import: true, stale, ...current, sync: syncInfo };
}

async function listImports() {
  const { rows } = await db.query(
    `SELECT i.id, i.file_name, i.uploaded_at, i.row_count, i.product_count, i.is_current, i.source,
            ${UPLOADER_NAME_SQL} AS uploaded_by_name
       FROM public.product_inventory_imports i
       LEFT JOIN public.users u ON u.id = i.uploaded_by
      ORDER BY i.uploaded_at DESC
      LIMIT 50`,
  );
  return rows;
}

// Kits abiertos en egresos de los ultimos 60 dias. "Pendiente en ERP" mientras no se cargue un CSV
// posterior a la apertura (el CSV es la foto que ya refleja la conversion kit -> unidades).
async function listKitOpenings() {
  const { rows } = await db.query(
    `SELECT o.id, o.kit_product_code, o.unit_product_code, o.kits_opened, o.units_per_kit::float AS units_per_kit,
            o.units_used::float AS units_used, o.units_left::float AS units_left, o.opened_at,
            c.name AS catalog_name, u.fullname AS opened_by_name, dl.egreso_number,
            o.kit_stock_before::float AS kit_stock_before,
            (SELECT MAX(l.product_stock)::float FROM public.product_inventory_lots l
               JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
              WHERE l.product_code = o.kit_product_code) AS kit_stock_now,
            o.opened_at > COALESCE((SELECT MAX(uploaded_at) FROM public.product_inventory_imports WHERE is_current), 'epoch') AS pending_erp
       FROM public.consumable_kit_openings o
       LEFT JOIN public.catalog_consumables c ON c.id = o.catalog_consumable_id
       LEFT JOIN public.users u ON u.id = o.opened_by
       LEFT JOIN public.consumable_dispatch_lines dl ON dl.id = o.dispatch_line_id
      WHERE o.opened_at > NOW() - INTERVAL '60 days'
      ORDER BY o.opened_at DESC
      LIMIT 100`,
  );
  // Aperturas registradas en Silver (transformaciones SA 002, ADR-005 fase 3): son la fuente; tambien verifican
  // las declaradas en SPI (misma clave de kit entre 3 dias antes y 7 despues = reflejada en el ERP).
  const { rows: silver } = await db.query(
    `SELECT d.id AS doc_id, d.doc_type || ' ' || d.doc_number AS egreso_number, d.doc_date AS opened_at, d.transformation_ref,
            l.product_code AS kit_product_code, SUM(l.quantity)::float AS kits_opened, c.name AS catalog_name,
            (SELECT MAX(r.kit_loose_total)::float FROM public.erp_unit_ratios r WHERE r.kit_code = l.product_code) AS loose_per_kit,
            (SELECT string_agg(r.product_code, ', ' ORDER BY r.product_code) FROM public.erp_unit_ratios r WHERE r.kit_code = l.product_code) AS unit_product_code
       FROM public.erp_dispatch_docs d
       JOIN public.erp_dispatch_doc_lines l ON l.doc_id = d.id
       LEFT JOIN public.catalog_consumables c ON c.id = l.catalog_consumable_id
      WHERE d.transaction_code = '002' AND d.status = 'VG' AND d.doc_date > NOW() - INTERVAL '60 days'
      GROUP BY d.id, l.product_code, c.name
      ORDER BY d.doc_date DESC
      LIMIT 100`,
  ).catch(() => ({ rows: [] })); // sin la migracion 384 no hay transformaciones
  const reflectedInSilver = (row) => silver.some((t) => t.kit_product_code === row.kit_product_code
    && new Date(t.opened_at) >= new Date(new Date(row.opened_at).getTime() - 3 * 86400000)
    && new Date(t.opened_at) <= new Date(new Date(row.opened_at).getTime() + 7 * 86400000));
  // pendiente: aun no hay CSV posterior; reflejado: en el CSV posterior el kit bajo al menos lo convertido;
  // revisar: hay CSV posterior y el kit no bajo (la conversion no se hizo en el ERP o entro compra).
  const spi = rows.map((row) => ({
    ...row,
    source: "spi",
    erp_status: reflectedInSilver(row) ? "reflected" : row.pending_erp ? "pending"
      : row.kit_stock_before === null || row.kit_stock_before === undefined
        || Number(row.kit_stock_now || 0) <= Number(row.kit_stock_before) - Number(row.kits_opened) + 0.0005 ? "reflected" : "check",
  }));
  const fromSilver = silver.map((t) => ({
    id: `silver-${t.doc_id}-${t.kit_product_code}`,
    source: "silver",
    kit_product_code: t.kit_product_code,
    unit_product_code: t.unit_product_code || null,
    kits_opened: t.kits_opened,
    units_per_kit: t.loose_per_kit,
    units_left: t.loose_per_kit ? Math.round(t.kits_opened * t.loose_per_kit * 1000) / 1000 : null,
    units_used: null,
    opened_at: t.opened_at,
    catalog_name: t.catalog_name,
    opened_by_name: "Silver",
    egreso_number: t.egreso_number,
    erp_status: "reflected",
  }));
  return [...spi, ...fromSilver].sort((a, b) => new Date(b.opened_at) - new Date(a.opened_at));
}

// Empareja un codigo de unidad suelta con su kit: crea (o reutiliza) la version "unidad" de la familia
// con DET/KIT = unidades base por unidad y registra la equivalencia revisada.
async function pairUnitCode({ code, kitCode, unitsPerKit, user }) {
  const productCode = String(code || "").trim();
  const pieces = Number(unitsPerKit);
  if (!productCode || !kitCode) throw buildError("Codigo de unidad y de kit requeridos", { code: "CODE_REQUIRED" });
  if (!Number.isInteger(pieces) || pieces < 2) throw buildError("Indica cuantas unidades trae el kit (2 o mas)", { code: "UNITS_PER_KIT_REQUIRED" });
  const { rows: [kit] } = await db.query(
    `SELECT p.base_units_per_erp_unit::float AS factor, c.id, c.name, c.type, c.supplier, c.version, COALESCE(c.product_root_id, c.id) AS root_id
       FROM public.product_inventory_presentations p JOIN public.catalog_consumables c ON c.id = p.catalog_consumable_id
      WHERE p.product_code = $1 AND p.presentation_kind = 'kit'`,
    [String(kitCode).trim()],
  );
  if (!kit) throw buildError("El kit debe tener su equivalencia revisada como kit", { status: 409, code: "KIT_NOT_REVIEWED" });
  const unitFactor = kit.factor / pieces;
  if (!Number.isInteger(unitFactor)) throw buildError(`El kit tiene ${kit.factor} unidades base: no se divide en ${pieces} unidades enteras`, { status: 409, code: "UNIT_FACTOR_NOT_INTEGER" });
  let { rows: [version] } = await db.query(
    `SELECT id FROM public.catalog_consumables
      WHERE COALESCE(product_root_id, id) = $1 AND units_per_kit = $2 AND TRIM(COALESCE(supplier_code, '')) = $3 LIMIT 1`,
    [kit.root_id, unitFactor, productCode],
  );
  if (!version) {
    ({ rows: [version] } = await db.query(
      `INSERT INTO public.catalog_consumables (name, type, units_per_kit, status, supplier, supplier_code, product_root_id, version)
       VALUES ($1, $2, $3, 'active', $4, $5, $6, $7) RETURNING id`,
      [`${kit.name} (unidad)`, kit.type, unitFactor, kit.supplier, productCode, kit.root_id, kit.version],
    ));
  }
  return setPresentationEquivalence({
    code: productCode, catalogId: version.id, baseUnitsPerErpUnit: unitFactor, presentationKind: "unit",
    notes: `Unidad suelta del kit ${kitCode} (${pieces} por kit)`, user,
  });
}

module.exports = {
  pairUnitCode,
  listKitOpenings,
  previewImport,
  confirmImport,
  insertSnapshot,
  snapshotHash,
  getCurrentRows,
  warehousesOf,
  SNAPSHOT_LOCK,
  LOT_COLUMNS,
  listCurrent,
  listImports,
  getStatus,
  importWarnings,
  getAlerts,
  setProductSettings,
  getStockByCatalog,
  setCatalogLink,
  setPresentationEquivalence,
  listGroups,
  setGroupExcluded,
  summarizeProducts,
  diffProducts,
  PENDING_BY_CATALOG_SQL,
};
