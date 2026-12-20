// Mejoras de flujo del Control de Consumibles (revision 2026-11-25, migracion 363):
// facturacion por egreso, resolucion de diferencias de recepcion, semaforo de stock para el pedido,
// vista previa de canje sin montos y ocultamiento de precios para roles sin acceso a valores.
const db = require("../../config/db");
const logger = require("../../config/logger");
const notificationManager = require("../notifications/notificationManager");

const BILLING_ROLES = ["backoffice_comercial"];
const RESOLVE_ROLES = ["jefe_logistica"];
// Mismo criterio que MONEY_ROLES en consumableFiles.service: quien no esta aqui no recibe precios ni valores.
const MONEY_VIEW_ROLES = new Set(["jefe_operaciones", "operaciones", "jefe_financiero", "gerencia", "gerencia_general", "backoffice_comercial", "admin", "administrador"]);
const MONEY_KEYS = new Set([
  "unit_price", "current_unit_price", "dispatched_value", "sent_value", "target_unit_price", "target_value",
  "given_value", "surplus_value", "value_month", "old_price", "new_price",
]);
const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ""));
const round3 = (value) => Number(Number(value || 0).toFixed(3));

function buildError(message, { status = 400, code = "CONSUMABLE_FLOW_ERROR" } = {}) {
  const error = new Error(message);
  error.status = status;
  error.statusCode = status;
  error.code = code;
  return error;
}

// Rol principal + roles extra (migracion 276). No se usa el scope: "comercial" lo comparten roles sin acceso a montos.
function userRoles(user) {
  return [user?.role, ...(Array.isArray(user?.extra_roles) ? user.extra_roles : [])]
    .map((role) => String(role || "").trim().toLowerCase())
    .filter(Boolean);
}
const hasRole = (user, roles) => userRoles(user).some((role) => roles.includes(role) || role === "admin" || role === "administrador");
const canSeeMoney = (user) => userRoles(user).some((role) => MONEY_VIEW_ROLES.has(role));

// Quita precios y valores de cualquier respuesta. "value" solo se quita junto a un precio (canjes),
// para no tocar otros campos con ese nombre. has_price conserva lo que la UI necesita saber.
function stripMoney(node) {
  if (Array.isArray(node)) return node.map(stripMoney);
  if (!node || typeof node !== "object" || node instanceof Date) return node;
  const out = {};
  const priced = Object.prototype.hasOwnProperty.call(node, "unit_price");
  for (const [key, value] of Object.entries(node)) {
    if (MONEY_KEYS.has(key) || (priced && key === "value")) continue;
    out[key] = stripMoney(value);
  }
  if (priced) out.has_price = node.unit_price !== null && node.unit_price !== undefined && Number(node.unit_price) > 0;
  return out;
}

// Middleware del router: aplica stripMoney a todas las respuestas JSON de quien no ve montos.
function hideMoneyMiddleware(req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) => json(req.user && !canSeeMoney(req.user) ? stripMoney(body) : body);
  next();
}

async function usersWithRoles(roles) {
  const { rows } = await db.query(
    `SELECT id FROM public.users
      WHERE active = true AND (LOWER(role) = ANY($1::text[]) OR COALESCE(extra_roles, '{}'::text[]) && $1::text[])`,
    [roles],
  );
  return rows.map((row) => Number(row.id));
}

async function notifyUsers(userIds, { title, message, fileId, source, type = "info", email = false }) {
  const unique = [...new Set(userIds.map(Number).filter(Boolean))];
  await Promise.all(unique.map((userId) => notificationManager.sendNotification({
    userId,
    customTitle: title,
    customMessage: message,
    type,
    source,
    priority: type === "warning" ? 3 : 2,
    data: { consumable_file_id: fileId, workspace_path: `/dashboard/purchases/workspace/consumibles?tab=files&file=${fileId}` },
    email,
    chat: false,
  }))).catch((error) => logger.error({ err: error }, `[consumable-flow] ${source}`));
}

async function loadBatch(batchId) {
  if (!isUuid(batchId)) throw buildError("Despacho invalido", { code: "INVALID_BATCH" });
  const { rows } = await db.query(
    `SELECT dl.consumable_order_id, o.consumable_file_id, f.process_name, MAX(dl.egreso_number) AS egreso_number
       FROM public.consumable_dispatch_lines dl
       JOIN public.consumable_orders o ON o.id = dl.consumable_order_id
       JOIN public.consumable_files f ON f.id = o.consumable_file_id
      WHERE dl.dispatch_batch_id = $1 AND dl.sent_units > 0
      GROUP BY dl.consumable_order_id, o.consumable_file_id, f.process_name`,
    [batchId],
  );
  if (!rows.length) {
    const { rows: [returned] } = await db.query(
      "SELECT egreso_number FROM public.consumable_dispatch_shipments WHERE dispatch_batch_id = $1 AND status = 'returned'",
      [batchId],
    );
    if (returned) throw buildError(`El egreso ${returned.egreso_number || ""} fue devuelto por logistica: no se factura ni se despacha`, { status: 409, code: "BATCH_RETURNED" });
    throw buildError("Despacho no encontrado", { status: 404, code: "BATCH_NOT_FOUND" });
  }
  return rows[0];
}

/** Factura de un egreso (backoffice_comercial). Se factura lo despachado; una factura por egreso, inmutable. */
async function invoiceDispatch({ batchId, invoiceNumber, invoiceDate, notes, user }) {
  if (!hasRole(user, BILLING_ROLES)) throw buildError("Solo backoffice comercial registra facturas", { status: 403, code: "FORBIDDEN_INVOICE" });
  const number = String(invoiceNumber || "").trim().slice(0, 60);
  if (number.length < 3) throw buildError("Ingresa el numero de factura", { code: "INVOICE_NUMBER_REQUIRED" });
  const day = String(invoiceDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw buildError("Ingresa la fecha de la factura", { code: "INVOICE_DATE_REQUIRED" });
  const batch = await loadBatch(batchId);
  const { rowCount } = await db.query(
    `INSERT INTO public.consumable_dispatch_invoices (dispatch_batch_id, consumable_order_id, invoice_number, invoice_date, notes, invoiced_by)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (dispatch_batch_id) DO NOTHING`,
    [batchId, batch.consumable_order_id, number, day, String(notes || "").trim().slice(0, 500) || null, user.id],
  );
  if (!rowCount) throw buildError("Este egreso ya tiene factura registrada", { status: 409, code: "INVOICE_ALREADY_REGISTERED" });
  return { file_id: batch.consumable_file_id };
}

/**
 * Resolucion de una diferencia reportada por el cliente (jefe_logistica).
 * replenish: lines [{ dispatch_line_id, units }] -> pendiente que entra en el siguiente pedido (no consume el maximo).
 * closed: se cierra con motivo (transporte, merma, error del cliente).
 */
async function resolveReceipt({ batchId, resolution, notes, lines = [], user }) {
  if (!hasRole(user, RESOLVE_ROLES)) throw buildError("Solo el jefe de logistica resuelve diferencias", { status: 403, code: "FORBIDDEN_RESOLVE" });
  if (!["replenish", "closed"].includes(resolution)) throw buildError("Resolucion invalida", { code: "INVALID_RESOLUTION" });
  const reason = String(notes || "").trim().slice(0, 500);
  if (reason.length < 5) throw buildError("Explica la resolucion (minimo 5 caracteres)", { code: "RESOLUTION_NOTES_REQUIRED" });
  const batch = await loadBatch(batchId);
  const client = await db.getClient();
  let replenished = [];
  try {
    await client.query("BEGIN");
    const { rows: [receipt] } = await client.query(
      "SELECT id, status, resolution, received_lines FROM public.consumable_dispatch_receipts WHERE dispatch_batch_id = $1 FOR UPDATE",
      [batchId],
    );
    if (!receipt || receipt.status !== "discrepancy") throw buildError("Este despacho no tiene una diferencia reportada", { status: 409, code: "RECEIPT_NOT_DISCREPANCY" });
    if (receipt.resolution) throw buildError("La diferencia ya fue resuelta", { status: 409, code: "RECEIPT_ALREADY_RESOLVED" });
    if (resolution === "replenish") {
      const { rows: sent } = await client.query(
        `SELECT dl.id, dl.sent_units::float AS sent_units, ol.consumable_file_line_id, l.item_name
           FROM public.consumable_dispatch_lines dl
           JOIN public.consumable_order_lines ol ON ol.id = dl.consumable_order_line_id
           JOIN public.consumable_file_lines l ON l.id = ol.consumable_file_line_id
          WHERE dl.dispatch_batch_id = $1 AND dl.sent_units > 0`,
        [batchId],
      );
      const byId = new Map(sent.map((row) => [Number(row.id), row]));
      // Si el cliente dijo cuanto recibio por item, solo se repone ese faltante (sin cantidades: tope = lo enviado).
      const reported = Array.isArray(receipt.received_lines) ? receipt.received_lines : null;
      const shortageOf = (line) => {
        if (!reported) return line.sent_units;
        const row = reported.find((item) => Number(item.dispatch_line_id) === Number(line.id));
        return row ? Math.max(0, round3(Number(row.sent_units) - Number(row.received_units))) : 0;
      };
      for (const entry of Array.isArray(lines) ? lines : []) {
        const line = byId.get(Number(entry?.dispatch_line_id));
        const units = round3(entry?.units);
        if (!line || !(units > 0)) continue;
        if (units > line.sent_units) throw buildError(`No puedes reponer mas de lo enviado en ${line.item_name}`, { code: "REPLENISH_EXCEEDS_SENT" });
        const shortage = shortageOf(line);
        if (units > shortage + 0.0005) {
          throw buildError(shortage > 0
            ? `En ${line.item_name} el cliente reporto que faltan ${shortage}: no puedes reponer mas`
            : `El cliente no reporto faltante en ${line.item_name}`, { code: "REPLENISH_EXCEEDS_SHORTAGE" });
        }
        await client.query(
          "INSERT INTO public.consumable_replenishments (consumable_file_line_id, receipt_id, units, created_by) VALUES ($1, $2, $3, $4)",
          [line.consumable_file_line_id, receipt.id, units, user.id],
        );
        replenished.push(`${line.item_name}: ${units}`);
      }
      if (!replenished.length) throw buildError("Indica cuantas unidades se reponen", { code: "REPLENISH_UNITS_REQUIRED" });
    }
    await client.query(
      `UPDATE public.consumable_dispatch_receipts
          SET resolution = $2, resolution_notes = $3, resolved_by = $4, resolved_at = NOW()
        WHERE id = $1`,
      [receipt.id, resolution, reason, user.id],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const { rows: [order] } = await db.query("SELECT requested_by FROM public.consumable_orders WHERE id = $1", [batch.consumable_order_id]);
  await notifyUsers([order?.requested_by, ...(await usersWithRoles(["jefe_operaciones", ...BILLING_ROLES]))], {
    title: resolution === "replenish" ? "Diferencia de entrega: se repone" : "Diferencia de entrega cerrada",
    message: `${batch.process_name} · egreso ${batch.egreso_number || "-"}: ${resolution === "replenish" ? `se repone ${replenished.join(", ")} en el siguiente pedido` : "cerrada sin reposicion"}. Motivo: ${reason}`,
    fileId: batch.consumable_file_id,
    source: "consumable_files_receipt_resolution",
  });
  return { file_id: batch.consumable_file_id };
}

/**
 * Semaforo de stock por linea para quien arma el pedido, sin exponer cantidades:
 * ok = alcanza para lo pendiente + lo sugerido; low = alcanza en parte; none = sin existencia; unknown = sin enlace/inventario.
 */
async function getStockStatus(control = []) {
  const ids = [...new Set(control.map((row) => row.catalog_consumable_id).filter(Boolean))];
  const stock = ids.length ? await require("../product-inventory/productInventory.service").getStockByCatalog(ids.join(",")) : {};
  return control.map((row) => {
    const entry = row.catalog_consumable_id ? stock[row.catalog_consumable_id] : null;
    if (!row.catalog_consumable_id || !Object.keys(stock).length) return { file_line_id: row.file_line_id, level: "unknown" };
    const units = Number(entry?.stock || 0) * Number(row.units_per_box || 1);
    const need = Number(row.pending_dispatch_units || 0) + Number(row.suggestion?.suggested_units || 0);
    const level = units <= 0 ? "none" : units < Math.max(need, 1) ? "low" : "ok";
    return { file_line_id: row.file_line_id, level };
  });
}

/** Cobertura de un canje en % (sin montos), para que el comercial arme el canje. */
async function previewSwap({ fileId, targetLineId, targetUnits, sources = [] }) {
  const { lines } = await require("./consumableSwaps.service").loadSwapLines(fileId);
  const byId = new Map(lines.map((line) => [Number(line.id), line]));
  const price = (id) => Number(byId.get(Number(id))?.unit_price || 0);
  const targetValue = Number(targetUnits || 0) * price(targetLineId);
  const givenValue = (Array.isArray(sources) ? sources : []).reduce((sum, s) => sum + Number(s?.units || 0) * price(s?.line_id), 0);
  return { coverage_pct: targetValue > 0 ? Math.round((givenValue / targetValue) * 1000) / 10 : 0 };
}

module.exports = {
  BILLING_ROLES, canSeeMoney, stripMoney, hideMoneyMiddleware, usersWithRoles, notifyUsers,
  invoiceDispatch, resolveReceipt, getStockStatus, previewSwap,
};
