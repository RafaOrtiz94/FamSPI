/**
 * F.ST-10 · Acta de entrega para compras públicas.
 *
 * Mismo recorrido que en compras privadas, pero controlado por datos (la compra pública
 * no tiene estados de acta):
 *   draft             logística registra el despacho → borrador editable en Google Docs
 *   assign            jefatura técnica asigna al técnico que entrega
 *   logistics-signed  logística sube el acta firmada por logística
 *   final             el técnico asignado sube el F.ST-10 final firmado
 *                     → habilita la fase 2 del F.ST-14 (installation_workflow.delivery_act)
 */
const db = require("../../config/db");
const { ensureFolder, uploadBase64File } = require("../../utils/drive");
const { renderFst10Draft } = require("../servicio/fst10Document.service");
const { trackFst10WorkflowDocument } = require("../servicio/fst14.service");
const { normalizeInstallationWorkflowState } = require("../servicio/installationWorkflow.service");
const service = require("./equipmentPurchases.service");

const DISPATCH_STATUSES = ["waiting_dispatch", "dispatch_ready"];
const LOGISTICS_ROLES = ["jefe_logistica", "logistica", "jefe_operaciones", "acp_comercial", "jefe_comercial", "gerencia", "gerencia_general"];
const CHIEF_TECHNICAL_ROLES = ["jefe_tecnico", "jefe_servicio", "jefe_servicio_tecnico"];
const TECHNICAL_ROLES = ["tecnico", "ing_servicio", ...CHIEF_TECHNICAL_ROLES];

const driveLink = (fileId) => (fileId ? `https://drive.google.com/file/d/${fileId}/view` : null);
const fail = (message, status, code, details) => Object.assign(new Error(message), { status, code, ...(details ? { details } : {}) });
const hasAny = (user, roles) => roles.some((role) => service.hasRoleToken(user, role));
const userName = (user) => String(user?.fullname || user?.name || user?.email || "").trim() || null;

async function loadRequest(id, user) {
  const visible = await service.getById(id, user);
  if (!visible) throw fail("Solicitud no encontrada o sin acceso", 404, "REQUEST_NOT_FOUND");
  const { rows } = await db.query("SELECT * FROM equipment_purchase_requests WHERE id = $1 LIMIT 1", [id]);
  return rows[0];
}

async function actFolder(row) {
  if (!row.drive_folder_id) throw fail("La compra no tiene carpeta de Drive para el acta", 409, "DRIVE_FOLDER_MISSING");
  const folder = await ensureFolder("Acta de entrega", row.drive_folder_id);
  return folder?.id || row.drive_folder_id;
}

async function storeFile(row, { fileId, actBase64, fileName, mimeType }, label) {
  if (fileId) return { id: fileId, link: driveLink(fileId) };
  if (!actBase64 || !fileName) throw fail(`Archivo requerido: ${label}`, 400, "FILE_REQUIRED");
  const base64 = String(actBase64).includes(",") ? String(actBase64).split(",")[1] : String(actBase64);
  const stored = await uploadBase64File(fileName, base64, mimeType || "application/pdf", await actFolder(row));
  return { id: stored.id, link: stored.webViewLink || driveLink(stored.id) };
}

async function clientData(row) {
  if (!row.client_id) return { name: row.client_name || "Cliente" };
  const { rows } = await db.query(
    `SELECT commercial_name, ruc_cedula, shipping_address, shipping_phone, shipping_cellphone
       FROM client_requests WHERE id = $1 LIMIT 1`,
    [row.client_id],
  );
  const c = rows[0] || {};
  return {
    name: c.commercial_name || row.client_name || "Cliente",
    identification: c.ruc_cedula || "",
    address: c.shipping_address || "",
    phone: c.shipping_phone || c.shipping_cellphone || "",
  };
}

const defaultItems = (row) => {
  const serial = row?.extra?.serial_number || row?.extra?.equipment_serial || "";
  return (Array.isArray(row.equipment) ? row.equipment : []).map((eq) => ({
    code: eq.sku || eq.code || "",
    name: eq.name || eq.label || eq.sku || "Equipo",
    quantity: eq.quantity || 1,
    serial: eq.serial || eq.serial_number || serial,
  }));
};

/** UPDATE con columnas fijas definidas en este archivo (nunca vienen del cliente). */
async function update(id, fields) {
  const columns = Object.keys(fields);
  const assignments = columns.map((col, i) => `${col} = $${i + 2}`).join(", ");
  const { rows } = await db.query(
    `UPDATE equipment_purchase_requests SET ${assignments}, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id, ...columns.map((col) => fields[col])],
  );
  return rows[0];
}

async function draft(row, payload, user) {
  if (!hasAny(user, LOGISTICS_ROLES)) throw fail("Solo logística registra el despacho y genera el F.ST-10", 403, "FORBIDDEN_ROLE_ACTION");
  if (!DISPATCH_STATUSES.includes(row.status)) {
    throw fail("El borrador F.ST-10 se genera cuando el equipo está en despacho", 409, "INVALID_STATUS", { status: row.status });
  }
  if (row.delivery_act_draft_document_id) throw fail("El borrador del acta ya fue generado", 409, "DELIVERY_ACT_DRAFT_EXISTS");

  const items = Array.isArray(payload.items) && payload.items.length ? payload.items : defaultItems(row);
  if (!items.length) throw fail("Registra al menos un equipo despachado", 400, "DISPATCH_ITEMS_REQUIRED");
  const notes = String(payload.notes || "").trim();
  // Observaciones del acta: lista o texto con una por línea (si no vienen, se usan las notas).
  const rawObservations = Array.isArray(payload.observations) ? payload.observations.join("\n") : String(payload.observations || notes);
  const observations = rawObservations.split("\n").map((text) => text.trim()).filter(Boolean);
  const dispatchedAt = payload.dispatched_at ? new Date(payload.dispatched_at) : new Date();
  const dispatchedBy = userName(user);
  const { rows: seq } = await db.query("SELECT nextval('private_purchase_delivery_act_seq') AS seq");
  const actaNumber = row.delivery_act_number || `${new Date().getFullYear()}-SPI-${String(seq[0]?.seq || 1).padStart(4, "0")}`;

  const doc = await renderFst10Draft({
    actaNumber,
    folderId: await actFolder(row),
    client: await clientData(row),
    deliveryDate: row.delivery_start_at || row.delivery_end_at || null,
    items,
    observations,
    dispatchedBy,
    // Fecha tal como la eligió logística ("AAAA-MM-DD"), para que el acta no la desplace un día.
    dispatchedAt: payload.dispatched_at || dispatchedAt,
  });

  return update(row.id, {
    dispatch_items_json: JSON.stringify(items),
    dispatch_notes: notes || null,
    delivery_act_number: actaNumber,
    delivery_act_dispatched_by: dispatchedBy,
    delivery_act_dispatched_at: dispatchedAt,
    delivery_act_observations_json: JSON.stringify(observations),
    delivery_act_draft_document_id: doc.fileId,
    delivery_act_draft_generated_at: new Date(),
  });
}

async function assign(row, payload, user) {
  if (!hasAny(user, CHIEF_TECHNICAL_ROLES)) throw fail("Solo jefatura técnica asigna al técnico", 403, "FORBIDDEN_ROLE_ACTION");
  if (!row.delivery_act_draft_document_id) throw fail("Primero se genera el borrador F.ST-10", 409, "DELIVERY_ACT_DRAFT_MISSING");
  if (row.delivery_act_document_id) throw fail("El F.ST-10 final ya fue cargado", 409, "DOC_ALREADY_EXISTS");
  const email = String(payload.assigned_to_email || "").trim();
  let name = String(payload.assigned_to_name || "").trim();
  if (!email && !name) throw fail("Indica el técnico asignado", 400, "MISSING_TECHNICIAN");
  let technicianId = null;
  if (email) {
    const { rows } = await db.query("SELECT id, fullname FROM users WHERE email = $1 AND active = true", [email]);
    technicianId = rows[0]?.id || null;
    name = name || rows[0]?.fullname || email;
  }
  return update(row.id, {
    delivery_act_assigned_to_user_id: technicianId,
    delivery_act_assigned_to_email: email || null,
    delivery_act_assigned_to_name: name,
    delivery_act_assigned_at: new Date(),
    delivery_act_assigned_by: user?.id || null,
    delivery_act_delivered_by: name,
  });
}

async function logisticsSigned(row, payload, user) {
  if (!hasAny(user, LOGISTICS_ROLES)) throw fail("Solo logística firma el acta de despacho", 403, "FORBIDDEN_ROLE_ACTION");
  if (!row.delivery_act_assigned_to_email && !row.delivery_act_assigned_to_name) {
    throw fail("Primero jefatura técnica asigna al técnico", 409, "TECHNICIAN_NOT_ASSIGNED");
  }
  if (row.delivery_act_logistics_signed_document_id) throw fail("El acta firmada por logística ya fue subida", 409, "DOC_ALREADY_EXISTS");
  const file = await storeFile(row, payload, "acta firmada por logística");
  return update(row.id, {
    delivery_act_logistics_signed_document_id: file.id,
    delivery_act_logistics_signed_at: new Date(),
    delivery_act_logistics_signed_by: userName(user),
  });
}

async function finalAct(row, payload, user) {
  if (!hasAny(user, TECHNICAL_ROLES)) throw fail("Solo el técnico asignado sube el F.ST-10 final", 403, "FORBIDDEN_ROLE_ACTION");
  if (!row.delivery_act_logistics_signed_document_id) throw fail("Falta el acta firmada por logística", 409, "LOGISTICS_SIGNATURE_REQUIRED");
  if (row.delivery_act_document_id) throw fail("El F.ST-10 final ya fue cargado", 409, "DOC_ALREADY_EXISTS");
  const isChief = hasAny(user, CHIEF_TECHNICAL_ROLES);
  const assignedOther =
    (row.delivery_act_assigned_to_user_id && row.delivery_act_assigned_to_user_id !== user?.id) ||
    (row.delivery_act_assigned_to_email && row.delivery_act_assigned_to_email !== user?.email);
  if (assignedOther && !isChief) throw fail("Solo el técnico asignado puede subir el F.ST-10 final", 403, "TECH_ASSIGNED_ONLY");

  const file = await storeFile(row, payload, "F.ST-10 final firmado");
  const now = new Date();
  // pg entrega JSONB como objeto; solo se parsea si llegó como texto (si no, se perdería todo `extra`).
  const extra = typeof row.extra === "string" ? service.safeJsonParse(row.extra, {}) : (row.extra || {});
  const workflow = normalizeInstallationWorkflowState(extra.installation_workflow || {}, { equipment: row.equipment || [] });
  // El bloqueo de cierre se recalcula al leer (mapRequestRow) con los datos reales de la inspección.
  const nextWorkflow = {
    ...workflow,
    delivery_act: { ...workflow.delivery_act, final_file_id: file.id, final_link: file.link, generated_at: now.toISOString() },
  };
  const mergedExtra = service.mergeExtra(extra, { installation_workflow: nextWorkflow });
  const updated = await update(row.id, {
    delivery_act_document_id: file.id,
    delivery_act_generated_at: now,
    delivery_act_delivered_at: now,
    extra: JSON.stringify(mergedExtra),
  });
  await trackFst10WorkflowDocument({
    sourceType: "public_purchase",
    sourceId: String(row.id),
    requestId: row.inspection_request_id || null,
    driveFileId: file.id,
    driveFolderId: row.drive_folder_id || null,
    driveLink: file.link,
    clientName: row.client_name || null,
    equipmentName: (Array.isArray(row.equipment) ? row.equipment : []).map((eq) => eq?.name || eq?.sku).filter(Boolean).join(", ") || null,
    user,
    metadata: { source_module: "equipment_purchases", equipment_purchase_id: row.id, delivery_act_number: row.delivery_act_number || null },
  }).catch(() => null);
  return updated;
}

const STEPS = { draft, assign, "logistics-signed": logisticsSigned, final: finalAct };

/** Ejecuta un paso del acta y devuelve la compra con el mismo formato que getById. */
async function runDeliveryActStep({ id, step, user, payload = {} }) {
  const handler = STEPS[String(step || "").toLowerCase()];
  if (!handler) throw fail("Paso de acta no soportado", 400, "DELIVERY_ACT_STEP_INVALID", { step });
  const row = await loadRequest(id, user);
  const updated = await handler(row, payload || {}, user);
  return service.mapRequestRow(updated);
}

module.exports = { runDeliveryActStep, STEPS };
