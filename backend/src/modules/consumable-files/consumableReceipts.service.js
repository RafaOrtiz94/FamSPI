// Recepcion confirmada por el cliente (fase 3 v2). Cada despacho (dispatch_batch_id) tiene un
// token publico; el acta impresa lo lleva como QR. El cliente confirma o reporta diferencia una vez.
const crypto = require("crypto");
const db = require("../../config/db");
const logger = require("../../config/logger");
const notificationManager = require("../notifications/notificationManager");

function buildError(message, { status = 400, code = "CONSUMABLE_RECEIPT_ERROR" } = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

const isUuid = (value) => /^[0-9a-f-]{36}$/i.test(String(value || ""));

// Crea (si no existe) el registro de recepcion del despacho y devuelve token y estado.
async function ensureReceipt({ batchId, user }) {
  if (!isUuid(batchId)) throw buildError("Despacho invalido", { code: "INVALID_BATCH" });
  const { rows: batch } = await db.query(
    "SELECT consumable_order_id FROM public.consumable_dispatch_lines WHERE dispatch_batch_id = $1 AND sent_units > 0 LIMIT 1",
    [batchId],
  );
  if (!batch.length) throw buildError("Despacho no encontrado", { status: 404, code: "BATCH_NOT_FOUND" });
  await db.query(
    `INSERT INTO public.consumable_dispatch_receipts (dispatch_batch_id, consumable_order_id, token, created_by)
     VALUES ($1, $2, $3, $4) ON CONFLICT (dispatch_batch_id) DO NOTHING`,
    [batchId, batch[0].consumable_order_id, crypto.randomBytes(24).toString("base64url"), user?.id || null],
  );
  const { rows } = await db.query(
    `SELECT token, status, receiver_name, responded_at FROM public.consumable_dispatch_receipts WHERE dispatch_batch_id = $1`,
    [batchId],
  );
  return rows[0];
}

async function loadByToken(token) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(String(token || ""))) throw buildError("Enlace invalido", { status: 404, code: "RECEIPT_NOT_FOUND" });
  const { rows } = await db.query(
    `SELECT r.id, r.dispatch_batch_id, r.status, r.receiver_name, r.notes, r.responded_at,
            o.id AS order_id, o.order_number, o.period, o.requested_by, f.id AS file_id, f.process_name,
            COALESCE(f.metadata->'standalone'->>'client_name', f.metadata->'standalone'->>'contracting_entity') AS client_name
       FROM public.consumable_dispatch_receipts r
       JOIN public.consumable_orders o ON o.id = r.consumable_order_id
       JOIN public.consumable_files f ON f.id = o.consumable_file_id
      WHERE r.token = $1`,
    [token],
  );
  if (!rows.length) throw buildError("Enlace invalido o vencido", { status: 404, code: "RECEIPT_NOT_FOUND" });
  return rows[0];
}

// Vista publica: solo lo necesario para verificar la entrega (sin precios ni usuarios internos).
async function getPublicReceipt(token) {
  const receipt = await loadByToken(token);
  const { rows: items } = await db.query(
    `SELECT dl.id, l.item_name || COALESCE(' · ' || vc.supplier_code || COALESCE(' (' || dl.packages::float::text || ' x ' || dl.units_per_box::float::text || ')', ''), '') AS item_name, dl.lot, dl.lot_expires_at::text AS lot_expires_at, dl.sent_units::float AS units, COALESCE(dl.units_per_box, l.units_per_box)::float AS per_box, ep.presentation_kind AS erp_kind, ep.base_units_per_erp_unit::float AS erp_factor,
            dl.egreso_number, dl.dispatch_date::text AS dispatch_date
       FROM public.consumable_dispatch_lines dl
       JOIN public.consumable_order_lines ol ON ol.id = dl.consumable_order_line_id
       JOIN public.consumable_file_lines l ON l.id = ol.consumable_file_line_id
       LEFT JOIN public.catalog_consumables vc ON vc.id = dl.catalog_consumable_id
       LEFT JOIN public.product_inventory_presentations ep ON ep.product_code = dl.erp_product_code
      WHERE dl.dispatch_batch_id = $1 AND dl.sent_units > 0
      ORDER BY 2`,
    [receipt.dispatch_batch_id],
  );
  return {
    status: receipt.status,
    client_name: receipt.client_name,
    process_name: receipt.process_name,
    order: `#${receipt.order_number ?? receipt.order_id} (${receipt.period})`,
    egreso_number: items[0]?.egreso_number || null,
    dispatch_date: items[0]?.dispatch_date || null,
    receiver_name: receipt.receiver_name,
    responded_at: receipt.responded_at,
    notes: receipt.status === "pending" ? null : receipt.notes,
    items: items.map(({ id, item_name, lot, lot_expires_at, units, per_box, erp_kind, erp_factor }) => ({ id: Number(id), item_name, lot, lot_expires_at, units, per_box: ["kit", "unit"].includes(erp_kind) && erp_factor > 0 ? erp_factor : per_box > 1 ? per_box : 1, unit_label: erp_kind === "unit" ? "unidad(es)" : erp_kind === "kit" ? "kit(s)" : null, erp_kind: erp_kind || null })),
  };
}

// Cantidades recibidas distintas a lo enviado -> texto "Recibido: ITEM 2 de 3" antepuesto a las observaciones
// (se ve tal cual en el historial interno y en la notificacion, sin columna nueva).
async function describeReceivedDifferences(batchId, receivedLines) {
  if (!Array.isArray(receivedLines) || !receivedLines.length) return { text: "", lines: [] };
  const { rows } = await db.query(
    `SELECT dl.id, l.item_name || COALESCE(' · ' || vc.supplier_code || COALESCE(' (' || dl.packages::float::text || ' x ' || dl.units_per_box::float::text || ')', ''), '') AS item_name, dl.sent_units::float AS units
       FROM public.consumable_dispatch_lines dl
       JOIN public.consumable_order_lines ol ON ol.id = dl.consumable_order_line_id
       JOIN public.consumable_file_lines l ON l.id = ol.consumable_file_line_id
       LEFT JOIN public.catalog_consumables vc ON vc.id = dl.catalog_consumable_id
      WHERE dl.dispatch_batch_id = $1 AND dl.sent_units > 0`,
    [batchId],
  );
  const byId = new Map(rows.map((row) => [Number(row.id), row]));
  // Lo recibido nunca supera lo enviado: si llego de mas, el cliente lo describe en las notas.
  const over = receivedLines
    .map((entry) => ({ line: byId.get(Number(entry?.id)), received: Number(entry?.received_units) }))
    .find(({ line, received }) => line && Number.isFinite(received) && received > Number(line.units) + 0.0005);
  if (over) {
    throw buildError(`${over.line.item_name}: no puede llegar mas de lo enviado (${over.line.units}). Si llego de mas, describelo en las notas.`, { code: "RECEIVED_OVER_SENT" });
  }
  const diffs = receivedLines
    .map((entry) => ({ line: byId.get(Number(entry?.id)), received: Number(entry?.received_units) }))
    .filter(({ line, received }) => line && Number.isFinite(received) && received >= 0 && received !== Number(line.units));
  return {
    text: diffs.map(({ line, received }) => `${line.item_name}: ${received} de ${line.units}`).join("; "),
    // Estructurado para que logistica pueda reponer exactamente la diferencia (migracion 363).
    lines: diffs.map(({ line, received }) => ({ dispatch_line_id: Number(line.id), item_name: line.item_name, sent_units: Number(line.units), received_units: received })),
  };
}

async function respondPublicReceipt({ token, decision, receiverName, receiverIdDoc, notes, receivedLines, ip }) {
  if (!["received", "discrepancy"].includes(decision)) throw buildError("Respuesta invalida", { code: "INVALID_DECISION" });
  const name = String(receiverName || "").trim().slice(0, 120);
  if (name.length < 3) throw buildError("Ingresa el nombre de quien recibe", { code: "RECEIVER_REQUIRED" });
  const receipt = await loadByToken(token);
  const diff = decision === "discrepancy" ? await describeReceivedDifferences(receipt.dispatch_batch_id, receivedLines) : { text: "", lines: [] };
  const differences = diff.text;
  const freeNotes = String(notes || "").trim();
  const cleanNotes = [differences && `Recibido: ${differences}`, freeNotes].filter(Boolean).join(". ").slice(0, 1000) || null;
  if (decision === "discrepancy" && !cleanNotes) throw buildError("Indica que cantidad llego o describe la diferencia", { code: "NOTES_REQUIRED" });
  const { rowCount } = await db.query(
    `UPDATE public.consumable_dispatch_receipts
        SET status = $2, receiver_name = $3, receiver_id_doc = $4, notes = $5, responded_at = NOW(), responded_ip = $6,
            received_lines = $7
      WHERE id = $1 AND status = 'pending'`,
    [receipt.id, decision, name, String(receiverIdDoc || "").trim().slice(0, 30) || null, cleanNotes, String(ip || "").slice(0, 60),
      diff.lines.length ? JSON.stringify(diff.lines) : null],
  );
  if (!rowCount) throw buildError("Esta entrega ya fue respondida", { status: 409, code: "RECEIPT_ALREADY_RESPONDED" });

  const { rows: users } = await db.query(
    `SELECT id FROM public.users
      WHERE active = true AND (LOWER(role) = 'jefe_logistica' OR id = $1
        OR ($2 AND (LOWER(role) = ANY($3::text[]) OR COALESCE(extra_roles, '{}'::text[]) && $3::text[])))`,
    [receipt.requested_by || 0, decision === "discrepancy", ["jefe_operaciones", "backoffice_comercial"]],
  );
  const discrepancy = decision === "discrepancy";
  await Promise.all(users.map((user) => notificationManager.sendNotification({
    userId: user.id,
    customTitle: discrepancy ? "Cliente reporta diferencia en entrega" : "Cliente confirmo la recepcion",
    customMessage: `${receipt.client_name || receipt.process_name} · pedido #${receipt.order_number ?? receipt.order_id}: ${discrepancy ? cleanNotes : `recibido por ${name}`}`,
    type: discrepancy ? "warning" : "success",
    source: "consumable_files_receipt",
    priority: discrepancy ? 3 : 1,
    data: { consumable_file_id: receipt.file_id, workspace_path: `/dashboard/purchases/workspace/consumibles?tab=files&file=${receipt.file_id}` },
    email: discrepancy,
    chat: false,
  }))).catch((error) => logger.error({ err: error }, "[consumable-files] notify receipt"));
  return getPublicReceipt(token);
}

module.exports = { ensureReceipt, getPublicReceipt, respondPublicReceipt };
