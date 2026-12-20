// API interna para FAM LabControl (contrato packages/contracts/spi-bridge.v1.yaml). Fase 1-2: lecturas y recepciones; Fase 3: saldo y pedidos.
// Toda consulta por cliente exige clients.labcontrol_enabled = true.
const db = require("../../config/db");

const CATALOG_PAGE = 500;

function httpError(status, code, message) {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

const toPurchaseType = (v) => (String(v || "").toLowerCase() === "public" ? "publica" : "privada");
const num = (v) => (v === null || v === undefined ? null : Number(v));

// El cliente real del SPI es public.client_requests con status = 'approved' (public.clients es legacy y está vacía).
async function assertEnabledClient(clientId) {
  const { rows } = await db.query(
    "SELECT id, labcontrol_enabled FROM public.client_requests WHERE id = $1 AND status = 'approved'", [clientId]);
  if (!rows[0]) throw httpError(404, "LC_CLIENT_NOT_FOUND", "Cliente no encontrado");
  if (rows[0].labcontrol_enabled !== true) throw httpError(403, "LC_CLIENT_NOT_ENABLED", "Cliente no habilitado para LabControl");
}

async function getClient(clientId) {
  await assertEnabledClient(clientId);
  const { rows } = await db.query(
    `SELECT id, COALESCE(NULLIF(legal_person_business_name, ''), commercial_name) AS razon_social, commercial_name AS nombre_comercial,
            ruc_cedula AS ruc, establishment_city AS ciudad, establishment_province AS provincia, client_sector
       FROM public.client_requests WHERE id = $1`,
    [clientId],
  );
  const sites = await db.query(
    `SELECT id, name, address, city, is_main FROM public.client_locations WHERE client_id = $1 ORDER BY is_main DESC, name`,
    [clientId],
  );
  return { ...rows[0], sites: sites.rows };
}

async function getEquipment(clientId) {
  await assertEnabledClient(clientId);
  const { rows } = await db.query(
    `SELECT ea.id, ea.equipment_model_id, em.name AS model_name, ea.serial_number, ea.client_location_id,
            ea.current_status, ea.installed_at
       FROM public.equipment_assets ea
       JOIN public.equipment_models em ON em.id = ea.equipment_model_id
      WHERE ea.client_id = $1 AND ea.retired_at IS NULL
      ORDER BY em.name, ea.serial_number`,
    [clientId],
  );
  return rows.map((r) => ({ ...r, id: Number(r.id), equipment_model_id: Number(r.equipment_model_id), client_location_id: num(r.client_location_id) }));
}

async function getProcesses(clientId, status = "registered") {
  await assertEnabledClient(clientId);
  const { rows } = await db.query(
    `SELECT f.id, f.purchase_type, f.process_name, f.process_code, f.status, f.contract_start, f.contract_end, f.business_case_id,
            COALESCE(json_agg(json_build_object('section_id', s.id, 'area_code', s.area_code, 'label', s.label) ORDER BY s.sort_order, s.id)
                     FILTER (WHERE s.id IS NOT NULL), '[]') AS areas
       FROM public.consumable_files f
       LEFT JOIN public.consumable_file_sections s ON s.consumable_file_id = f.id
      WHERE f.client_id = $1 AND f.status = $2
      GROUP BY f.id
      ORDER BY f.contract_end NULLS LAST, f.registered_at`,
    [clientId, status],
  );
  return rows.map((r) => ({ ...r, purchase_type: toPurchaseType(r.purchase_type) }));
}

async function assertEnabledFile(fileId) {
  const { rows: f } = await db.query(
    `SELECT f.client_id, c.labcontrol_enabled FROM public.consumable_files f JOIN public.client_requests c ON c.id = f.client_id WHERE f.id = $1`,
    [fileId],
  );
  if (!f[0]) throw httpError(404, "LC_PROCESS_NOT_FOUND", "Expediente no encontrado");
  if (f[0].labcontrol_enabled !== true) throw httpError(403, "LC_CLIENT_NOT_ENABLED", "Cliente no habilitado para LabControl");
}

async function getLimits(fileId) {
  await assertEnabledFile(fileId);
  const { rows } = await db.query(
    `SELECT l.id AS line_id, l.consumable_file_section_id AS section_id, l.catalog_consumable_id, l.item_name, l.item_type,
            l.equipment_id AS equipment_model_id, l.presentation_unit, l.units_per_box, l.max_units
       FROM public.consumable_file_lines l
       JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
      WHERE s.consumable_file_id = $1
      ORDER BY s.sort_order, l.id`,
    [fileId],
  );
  return rows.map((r) => ({ ...r, line_id: Number(r.line_id), section_id: Number(r.section_id), units_per_box: num(r.units_per_box), max_units: Number(r.max_units || 0) }));
}

/** Catálogo paginado por id (cursor = último id), con versión de familia y especificación vigente. */
async function getCatalog({ updatedSince = null, cursor = null } = {}) {
  const { rows } = await db.query(
    `SELECT c.id, fam.root_id, fam.factor, c.name, c.type, c.supplier_code, c.units_per_kit, c.valid_from, c.valid_to,
            (SELECT json_build_object('tests_per_pack', s.tests_per_pack, 'containers_per_pack', s.containers_per_pack,
                                      'stability_open_days', s.stability_open_days, 'stability_onboard_days', s.stability_onboard_days,
                                      'single_use', s.single_use, 'consumption_basis', s.consumption_basis)
               FROM public.catalog_consumable_specs s
              WHERE s.supplier_code = c.supplier_code AND (s.valid_to IS NULL OR s.valid_to > CURRENT_DATE)
              ORDER BY s.valid_from DESC LIMIT 1) AS specs
       FROM public.catalog_consumables c
       JOIN public.catalog_consumable_family fam ON fam.catalog_id = c.id
      WHERE ($1::timestamptz IS NULL OR c.updated_at > $1::timestamptz)
        AND ($2::int IS NULL OR c.id > $2::int)
      ORDER BY c.id
      LIMIT ${CATALOG_PAGE + 1}`,
    [updatedSince, cursor],
  );
  const page = rows.slice(0, CATALOG_PAGE).map((r) => ({
    ...r, id: Number(r.id), root_id: Number(r.root_id), factor: Number(r.factor), units_per_kit: num(r.units_per_kit),
  }));
  return { items: page, next_cursor: rows.length > CATALOG_PAGE ? String(page[page.length - 1].id) : null };
}

const DISPATCH_PAGE = 200;

/** Despachos del cliente desde una fecha (Fase 2, enmienda 1 del ADR-002: LabControl consulta cada 5 min). */
async function getDispatches(clientId, since) {
  await assertEnabledClient(clientId);
  const { rows } = await db.query(
    `SELECT dl.dispatch_batch_id, f.id AS consumable_file_id, o.id AS order_id, o.period,
            max(dl.dispatch_date) AS dispatch_date, max(dl.egreso_number) AS egreso_number, max(dl.created_at) AS created_at,
            r.status AS receipt_status,
            json_agg(json_build_object(
              'dispatch_line_id', dl.id,
              'catalog_consumable_id', COALESCE(dl.catalog_consumable_id, l.catalog_consumable_id),
              'item_name', l.item_name, 'lot', dl.lot, 'lot_expires_at', dl.lot_expires_at,
              'packages', dl.packages, 'units_per_box', COALESCE(dl.units_per_box, l.units_per_box), 'sent_units', dl.sent_units
            ) ORDER BY dl.id) AS lines
       FROM public.consumable_dispatch_lines dl
       JOIN public.consumable_order_lines ol ON ol.id = dl.consumable_order_line_id
       JOIN public.consumable_file_lines l ON l.id = ol.consumable_file_line_id
       JOIN public.consumable_orders o ON o.id = dl.consumable_order_id
       JOIN public.consumable_files f ON f.id = o.consumable_file_id
       LEFT JOIN public.consumable_dispatch_receipts r ON r.dispatch_batch_id = dl.dispatch_batch_id
      WHERE f.client_id = $1 AND dl.dispatch_batch_id IS NOT NULL AND dl.sent_units > 0 AND dl.created_at >= $2::timestamptz
        AND COALESCE(dl.catalog_consumable_id, l.catalog_consumable_id) IS NOT NULL
      GROUP BY dl.dispatch_batch_id, f.id, o.id, o.period, r.status
      ORDER BY max(dl.created_at)
      LIMIT ${DISPATCH_PAGE}`,
    [clientId, since],
  );
  return rows.map((b) => ({
    ...b,
    order_id: Number(b.order_id),
    lines: b.lines.map((l) => ({ ...l, dispatch_line_id: Number(l.dispatch_line_id), packages: num(l.packages), units_per_box: num(l.units_per_box), sent_units: Number(l.sent_units) })),
  }));
}

/**
 * Recepción confirmada en LabControl → misma respuesta que la del cliente por QR (reutiliza consumableReceipts.service:
 * validación, notas de diferencia y aviso a Logística). Idempotente por Idempotency-Key.
 */
async function respondReceipt({ idempotencyKey, body }) {
  const prev = await db.query("SELECT status, response FROM public.labcontrol_bridge_requests WHERE idempotency_key = $1", [idempotencyKey]);
  if (prev.rows[0]) return { status: prev.rows[0].status, body: prev.rows[0].response };
  const { rows: owner } = await db.query(
    `SELECT c.labcontrol_enabled FROM public.consumable_dispatch_lines dl
       JOIN public.consumable_orders o ON o.id = dl.consumable_order_id
       JOIN public.consumable_files f ON f.id = o.consumable_file_id
       JOIN public.client_requests c ON c.id = f.client_id
      WHERE dl.dispatch_batch_id = $1 LIMIT 1`,
    [body.dispatch_batch_id],
  );
  if (!owner[0]) throw httpError(404, "LC_DISPATCH_NOT_FOUND", "Despacho no encontrado");
  if (owner[0].labcontrol_enabled !== true) throw httpError(403, "LC_CLIENT_NOT_ENABLED", "Cliente no habilitado para LabControl");

  const receipts = require("../consumable-files/consumableReceipts.service");
  const { token } = await receipts.ensureReceipt({ batchId: body.dispatch_batch_id, user: null });
  let status = 200, response;
  try {
    await receipts.respondPublicReceipt({
      token,
      decision: body.status,
      receiverName: `${body.receiver_name} (LabControl)`,
      notes: body.notes,
      receivedLines: (body.lines || []).map((l) => ({ id: l.dispatch_line_id, received_units: l.received_units })),
      ip: "labcontrol",
    });
    response = { ok: true, status: body.status };
  } catch (error) {
    if (!error.status || error.status >= 500) throw error;
    status = error.status;
    response = { ok: false, code: error.code, message: error.message };
  }
  await db.query(
    `INSERT INTO public.labcontrol_bridge_requests (idempotency_key, method, path, status, response)
     VALUES ($1, 'POST', '/receipts', $2, $3) ON CONFLICT (idempotency_key) DO NOTHING`,
    [idempotencyKey, status, response],
  );
  return { status, body: response };
}

// ------------------------------------------------------------------ Fase 3: saldo y pedidos
// Saldo por línea = max_units − lo ya pedido (misma función que usa el SPI al crear pedidos). LabControl nunca lo recalcula.
async function getBalance(fileId) {
  await assertEnabledFile(fileId);
  const files = require("../consumable-files/consumableFiles.service");
  const consumed = await files.getBaseConsumptionMap(fileId);
  const { rows } = await db.query(
    `SELECT l.id, l.max_units FROM public.consumable_file_lines l
       JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
      WHERE s.consumable_file_id = $1 ORDER BY l.id`,
    [fileId],
  );
  return rows.map((r) => {
    const max = Number(r.max_units || 0), used = Number(consumed.get(Number(r.id)) || 0);
    return { line_id: Number(r.id), max_units: max, consumed_units: used, available_units: Math.max(0, Number((max - used).toFixed(3))) };
  });
}

/** Usuario técnico con el que LabControl crea pedidos (variable LABCONTROL_SPI_USER_EMAIL; su rol debe poder crear pedidos). */
async function technicalUser() {
  const email = String(process.env.LABCONTROL_SPI_USER_EMAIL || "").trim().toLowerCase();
  if (!email) throw httpError(503, "LC_TECH_USER_MISSING", "Usuario técnico de LabControl no configurado");
  const { rows } = await db.query("SELECT * FROM public.users WHERE lower(email) = $1", [email]);
  if (!rows[0]) throw httpError(503, "LC_TECH_USER_MISSING", "Usuario técnico de LabControl no existe");
  return rows[0];
}

/**
 * Pedido aprobado en LabControl → pedido nuevo del expediente (createOrder del SPI: lo que exceda el saldo queda
 * como excedente pendiente de Operaciones). Idempotente por Idempotency-Key: reintentar nunca duplica el pedido.
 */
async function createOrder({ fileId, idempotencyKey, body }) {
  const prev = await db.query("SELECT status, response FROM public.labcontrol_bridge_requests WHERE idempotency_key = $1", [idempotencyKey]);
  if (prev.rows[0]) return { status: prev.rows[0].status, body: prev.rows[0].response };
  await assertEnabledFile(fileId);
  const user = await technicalUser();
  const ref = String(body.source_ref || idempotencyKey).slice(0, 120);
  const who = body.requested_by_email ? ` · aprobado por ${String(body.requested_by_email).slice(0, 120)}` : "";
  const files = require("../consumable-files/consumableFiles.service");
  let status = 201, response;
  try {
    const detail = await files.createOrder({
      fileId,
      period: body.period,
      notes: `Pedido desde LabControl [${ref}]${who}`,
      lines: body.lines.map((l) => ({ consumable_file_line_id: l.line_id, requested_new_units: l.requested_units })),
      user,
    });
    const order = (detail.orders || []).find((o) => String(o.notes || "").includes(`[${ref}]`));
    response = { order_id: Number(order.id), status: order.status };
  } catch (error) {
    if (!error.status || error.status >= 500) throw error;
    status = error.status === 403 ? 503 : error.status; // 403 = el usuario técnico no tiene el rol: es configuración, no del cliente
    response = { ok: false, code: error.code, message: error.message };
  }
  await db.query(
    `INSERT INTO public.labcontrol_bridge_requests (idempotency_key, method, path, status, response)
     VALUES ($1, 'POST', $2, $3, $4) ON CONFLICT (idempotency_key) DO NOTHING`,
    [idempotencyKey, `/processes/${fileId}/orders`, status, response],
  );
  return { status, body: response };
}

async function getOrder(fileId, orderId) {
  await assertEnabledFile(fileId);
  const { rows } = await db.query(
    "SELECT id, status, period, approved_at, updated_at FROM public.consumable_orders WHERE id = $1 AND consumable_file_id = $2", [orderId, fileId]);
  if (!rows[0]) throw httpError(404, "LC_ORDER_NOT_FOUND", "Pedido no encontrado");
  return { order_id: Number(rows[0].id), status: rows[0].status, period: rows[0].period, approved_at: rows[0].approved_at, updated_at: rows[0].updated_at };
}

module.exports = { getClient, getEquipment, getProcesses, getLimits, getCatalog, getDispatches, respondReceipt, getBalance, createOrder, getOrder, toPurchaseType, CATALOG_PAGE, DISPATCH_PAGE };
