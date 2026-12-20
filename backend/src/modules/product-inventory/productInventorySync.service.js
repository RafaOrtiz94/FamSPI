// Sincronizacion en vivo con Oracle Silver (ADR-004, docs/integraciones/silver).
// El agente de la LAN envia la foto completa de existencias por lote; aqui se valida y se aplica
// con las mismas reglas que la carga del CSV. Una foto sospechosa no se aplica: se guarda el rechazo
// y se avisa a Logistica, que puede resolverlo subiendo el CSV del dia (plan B).
const db = require("../../config/db");
const logger = require("../../config/logger");
const notificationManager = require("../notifications/notificationManager");
const inventory = require("./productInventory.service");

const MAX_ROWS = 100000;
const TEXT_COLUMNS = ["product_code", "product_name", "class_code", "group_name", "warehouse", "sanitary_registration", "unit", "section", "lot", "stand"];
const NUMBER_COLUMNS = ["product_stock", "lot_stock"];
const DATE_COLUMNS = ["manufactured_at", "expires_at"];
const NOTIFY_ROLES = ["jefe_logistica", "logistica", "jefe_ti"];

function badRequest(message, details = null) {
  const error = new Error(message);
  error.status = 400;
  error.code = "SYNC_INVALID_SNAPSHOT";
  error.details = details;
  return error;
}

const cleanText = (value) => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text ? text.slice(0, 500) : null;
};

const toIsoDate = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return match ? `${match[1]}-${match[2]}-${match[3]}` : undefined;
};

// Filas del agente -> mismas columnas que produce el parser del CSV. Rechaza la foto entera si una fila
// es invalida: una foto parcial haria "desaparecer" productos.
function normalizeSyncRows(rows) {
  if (!Array.isArray(rows) || !rows.length) throw badRequest("La foto no trae filas");
  if (rows.length > MAX_ROWS) throw badRequest(`La foto supera ${MAX_ROWS} filas`);
  const errors = [];
  const normalized = rows.map((raw, index) => {
    const row = {};
    for (const col of TEXT_COLUMNS) row[col] = cleanText(raw?.[col]);
    for (const col of NUMBER_COLUMNS) {
      const value = raw?.[col] === null || raw?.[col] === undefined ? 0 : Number(raw[col]);
      row[col] = Number.isFinite(value) ? value : NaN;
    }
    for (const col of DATE_COLUMNS) row[col] = toIsoDate(raw?.[col]);
    const problems = [];
    if (!row.product_code) problems.push("product_code vacio");
    if (NUMBER_COLUMNS.some((col) => Number.isNaN(row[col]))) problems.push("cantidad no numerica");
    if (DATE_COLUMNS.some((col) => row[col] === undefined)) problems.push("fecha invalida (YYYY-MM-DD)");
    if (problems.length && errors.length < 20) errors.push({ index, problems });
    return row;
  });
  if (errors.length) throw badRequest("La foto tiene filas invalidas", { errors });
  return normalized;
}

// Comparacion por lote contra la foto vigente (validacion de la consulta del agente frente al CSV del dia).
async function compareLots(rows) {
  const { rows: current } = await db.query(
    `SELECT l.product_code, l.warehouse, l.lot, SUM(l.lot_stock)::float AS lot_stock
       FROM public.product_inventory_lots l
       JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
      GROUP BY 1, 2, 3`,
  );
  const key = (r) => `${r.product_code}|${r.warehouse || ""}|${r.lot || ""}`;
  const before = new Map(current.map((r) => [key(r), r.lot_stock]));
  const after = new Map();
  for (const r of rows) after.set(key(r), (after.get(key(r)) || 0) + Number(r.lot_stock));
  const mismatches = [];
  for (const [k, qty] of after) {
    const prev = before.get(k);
    if (prev === undefined || Math.abs(prev - qty) > 0.0005) mismatches.push({ lot: k, current: prev ?? null, snapshot: qty });
  }
  for (const [k, qty] of before) if (!after.has(k)) mismatches.push({ lot: k, current: qty, snapshot: null });
  return { lots_current: before.size, lots_snapshot: after.size, mismatch_count: mismatches.length, mismatches: mismatches.slice(0, 50) };
}

async function saveState(client, { result, message = null, warnings = null, extractedAt, rowCount, agent }) {
  await client.query(
    `INSERT INTO public.product_inventory_sync_state (id, last_attempt_at, last_result, last_message, warnings, extracted_at, row_count, agent)
     VALUES (1, NOW(), $1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO UPDATE SET last_attempt_at = NOW(), last_result = $1, last_message = $2, warnings = $3,
       extracted_at = $4, row_count = $5, agent = $6`,
    [result, message, warnings ? JSON.stringify(warnings) : null, extractedAt, rowCount, agent],
  );
}

// Una foto de Silver por dia queda en el historial (la ultima del dia) mas la vigente y las que respaldan
// un egreso o una conversion de kit. Las intermedias se borran para no inflar la base cada 5 minutos.
async function pruneIntradaySyncs(client) {
  const { rowCount } = await client.query(
    `DELETE FROM public.product_inventory_imports i
      WHERE i.source = 'oracle_sync' AND NOT i.is_current
        AND EXISTS (SELECT 1 FROM public.product_inventory_imports later
                     WHERE later.uploaded_at > i.uploaded_at
                       AND (later.uploaded_at AT TIME ZONE 'America/Guayaquil')::date = (i.uploaded_at AT TIME ZONE 'America/Guayaquil')::date)
        AND NOT EXISTS (SELECT 1 FROM public.consumable_dispatch_shipments s WHERE s.inventory_import_id = i.id)
        AND NOT EXISTS (SELECT 1 FROM public.consumable_kit_openings o WHERE o.import_id = i.id)`,
  );
  return rowCount;
}

// Estado de stock de los pedidos abiertos (y aviso "ya hay stock"). No debe tumbar la sincronizacion.
async function refreshStock() {
  try {
    await require("../consumable-files/consumableStock.service").refreshOrderStockStatus();
  } catch (error) {
    logger.warn({ error: error.message }, "[PRODUCT_INVENTORY_SYNC] estado de stock de pedidos");
  }
}

async function notifyRejection(message) {
  try {
    const { rows } = await db.query(
      "SELECT id FROM public.users WHERE active = true AND (LOWER(role) = ANY($1::text[]) OR COALESCE(extra_roles, '{}'::text[]) && $1::text[])",
      [NOTIFY_ROLES],
    );
    await Promise.all(rows.map(({ id }) => notificationManager.sendNotification({
      userId: id,
      customTitle: "Silver envió un inventario sospechoso",
      customMessage: `${message} Se mantiene la foto anterior. Revisa y, si es correcto, sube el CSV de hoy.`,
      type: "warning",
      source: "product_inventory_sync",
      priority: 2,
      data: { workspace_path: "/dashboard/inventario-producto?tab=imports" },
      email: false,
      chat: false,
    })));
  } catch (error) {
    logger.warn({ err: error.message }, "[PRODUCT_INVENTORY_SYNC] no se pudo avisar el rechazo");
  }
}

/**
 * Aplica la foto enviada por el agente.
 * - dryRun: no guarda nada; compara contra la foto vigente (validar la consulta frente al CSV del dia).
 * - unchanged: misma huella que la vigente de Silver => solo renueva uploaded_at.
 * - rejected: advertencias graves (desaparece >= 20 %, falta una bodega) => se mantiene la anterior.
 * - applied: nueva foto vigente.
 */
async function syncSnapshot({ rows: rawRows, extractedAt = null, agent = null, dryRun = false }) {
  const rows = normalizeSyncRows(rawRows);
  const extracted = extractedAt && !Number.isNaN(new Date(extractedAt).getTime()) ? new Date(extractedAt).toISOString() : null;
  const agentName = cleanText(agent);
  const after = inventory.summarizeProducts(rows);

  if (dryRun) {
    const currentRows = await inventory.getCurrentRows();
    return {
      result: "dry_run",
      row_count: rows.length,
      product_count: after.size,
      diff: inventory.diffProducts(inventory.summarizeProducts(currentRows), after),
      lots: await compareLots(rows),
    };
  }

  const hash = inventory.snapshotHash(rows);
  const client = await db.getClient();
  let rejectedMessage = null;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [inventory.SNAPSHOT_LOCK]);
    const { rows: [current] } = await client.query(
      "SELECT id, source, content_hash FROM public.product_inventory_imports WHERE is_current",
    );
    const { rows: [previousState] } = await client.query("SELECT last_result FROM public.product_inventory_sync_state WHERE id = 1");
    const state = { extractedAt: extracted, rowCount: rows.length, agent: agentName };

    if (current && current.source === "oracle_sync" && current.content_hash === hash) {
      await client.query("UPDATE public.product_inventory_imports SET uploaded_at = NOW() WHERE id = $1", [current.id]);
      await saveState(client, { ...state, result: "unchanged" });
      await client.query("COMMIT");
      await refreshStock();
      return { result: "unchanged", import_id: current.id };
    }

    const currentRows = await inventory.getCurrentRows(client);
    const before = inventory.summarizeProducts(currentRows);
    const diff = inventory.diffProducts(before, after);
    // Silver es la fuente de verdad: las alertas solo comparan una foto de Silver con la anterior de Silver.
    // La primera sincronizacion reemplaza la foto del CSV sin compararla (el CSV puede ser de prueba o viejo).
    const warnings = current?.source !== "oracle_sync" ? [] : inventory.importWarnings({
      before, after, diff,
      beforeWarehouses: inventory.warehousesOf(currentRows),
      afterWarehouses: inventory.warehousesOf(rows),
    }).filter((w) => w.code !== "NO_CHANGES");

    if (warnings.length) {
      rejectedMessage = warnings.map((w) => w.message).join(" ");
      await saveState(client, { ...state, result: "rejected", message: rejectedMessage, warnings });
      await client.query("COMMIT");
      if (previousState?.last_result !== "rejected") await notifyRejection(rejectedMessage);
      logger.warn({ warnings }, "[PRODUCT_INVENTORY_SYNC] foto rechazada");
      return { result: "rejected", warnings };
    }

    const header = await inventory.insertSnapshot(client, rows, { fileName: agentName ? `Silver · ${agentName}` : "Silver", source: "oracle_sync" });
    const pruned = await pruneIntradaySyncs(client);
    await saveState(client, { ...state, result: "applied" });
    await client.query("COMMIT");
    await refreshStock();
    return {
      result: "applied",
      import_id: header.id,
      pruned,
      diff: { added: diff.added.length, removed: diff.removed.length, changed: diff.changed.length },
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { syncSnapshot, normalizeSyncRows };
