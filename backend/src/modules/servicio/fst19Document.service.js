// F.ST-19 · Requerimiento de Proceso de Compra (instalación, retiro, entrenamiento de equipo y software).
// Se genera desde la plantilla de Google Docs (marcadores <<...>>) y se guarda como PDF en la carpeta del proceso.
// Cuándo: toda solicitud de compra. Privada venta/alquiler y pública al crearse; comodato privado cuando el
// comercial sube el documento estadístico de su Business Case (o al crearse, si ya estaba subido).
// Siempre (haya o no inspección de ambiente), una sola vez por proceso.
const db = require("../../config/db");
const logger = require("../../config/logger");
const { copyTemplate, replaceTags, exportPdf, drive } = require("../../utils/drive");

const DEFAULT_TEMPLATE_ID = "1ZbHD4bTVn6bfgmIqe835nJYKtvDXlpq3WyMhMVUrvt0";
const EQUIPMENT_STATE_LABELS = { new_available: "Nuevo", new_import: "Nuevo (importación)", cu: "Usado (CU)", installed_client: "Instalado en cliente" };

const toObject = (value) => {
  if (!value) return {};
  if (typeof value === "string") {
    try { return JSON.parse(value) || {}; } catch { return {}; }
  }
  return typeof value === "object" ? value : {};
};
const text = (value) => (value === null || value === undefined ? "" : String(value).trim());
const pad = (n) => String(n).padStart(2, "0");
// Fechas sin hora (columnas date / 'AAAA-MM-DD') se muestran tal cual; con hora, en hora de Ecuador.
const formatDate = (value) => {
  if (!value) return "";
  const dateOnly = typeof value === "string" && value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) return `${dateOnly[3]}/${dateOnly[2]}/${dateOnly[1]}`;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  if (value instanceof Date && date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0) {
    return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
  }
  return date.toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" });
};

async function loadUser(userId) {
  if (!userId) return {};
  const { rows } = await db.query(`SELECT COALESCE(fullname, name, email) AS name, email FROM users WHERE id = $1`, [userId]);
  return rows[0] || {};
}

async function loadClient(clientRequestId) {
  const id = Number(clientRequestId);
  if (!Number.isInteger(id) || id <= 0) return {};
  const { rows } = await db.query(
    `SELECT COALESCE(establishment_address, shipping_address) AS address,
            COALESCE(shipping_contact_name, legal_rep_name) AS contact,
            COALESCE(shipping_cellphone, establishment_cellphone, legal_rep_cellphone) AS cellphone
       FROM client_requests WHERE id = $1`,
    [id],
  );
  return rows[0] || {};
}

function buildReplacements({ advisor, clientName, client, visitDate, installationDate, equipment, requiresLis, accessories, notes }) {
  return {
    "<<Asesor>>": text(advisor?.name),
    "<<Fecha>>": formatDate(new Date()),
    "<<Correo>>": text(advisor?.email),
    "<<Cliente>>": text(clientName),
    "<<Dirección>>": text(client?.address),
    "<<Persona de Contacto>>": text(client?.contact),
    "<<Celular Persona Contacto>>": text(client?.cellphone),
    "<<Fecha tentativa de Visita>>": formatDate(visitDate),
    "<<Fecha de Instalación>>": formatDate(installationDate),
    "<<Nombre del Equipo>>": equipment.map((item) => item.name).join("\n"),
    "<<Estado del Equipo>>": equipment.map((item) => item.state).join("\n"),
    "<<Requiere LIS>>": typeof requiresLis === "boolean" ? (requiresLis ? "Sí" : "No") : "",
    "<<Accesorios/Extras>>": text(accessories),
    "<<Observaciones>>": text(notes),
  };
}

async function renderFst19({ folderId, fileName, replacements }) {
  const doc = await copyTemplate(process.env.DOC_TEMPLATE_FST19 || DEFAULT_TEMPLATE_ID, fileName, folderId);
  try {
    await replaceTags(doc.id, replacements);
    const pdf = await exportPdf(doc.id, folderId, fileName);
    return {
      file_id: pdf.id,
      link: pdf.webViewLink || `https://drive.google.com/file/d/${pdf.id}/view`,
      generated_at: new Date().toISOString(),
    };
  } finally {
    await drive.files.delete({ fileId: doc.id, supportsAllDrives: true }).catch((err) =>
      logger.warn({ err: err.message, docId: doc.id }, "[F.ST-19] No se pudo borrar el Google Doc temporal"));
  }
}

const privateEquipment = (purchase) => {
  let list = purchase.equipment;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch { list = []; }
  }
  return (Array.isArray(list) ? list : [])
    .map((item) => ({
      name: [text(item?.name || item?.label || item?.sku), item?.quantity > 1 ? `x${item.quantity}` : ""].filter(Boolean).join(" "),
      state: EQUIPMENT_STATE_LABELS[item?.type] || text(item?.type),
    }));
};

async function businessCaseEquipment(businessCaseId) {
  const { rows } = await db.query(
    `SELECT e.equipment_name, s.quantity
       FROM bc_equipment_selection s
       JOIN v_equipment_full_catalog e ON e.equipment_id = s.equipment_id
      WHERE s.business_case_id = $1
      ORDER BY s.is_primary DESC, s.id`,
    [businessCaseId],
  );
  return rows.map((row) => ({ name: [text(row.equipment_name), row.quantity > 1 ? `x${row.quantity}` : ""].filter(Boolean).join(" "), state: "Nuevo" }));
}

async function saveOnPrivatePurchase(purchaseId, fst19) {
  await db.query(
    `UPDATE private_purchase_requests
        SET extra = COALESCE(extra, '{}'::jsonb) || jsonb_build_object('fst19', $2::jsonb), updated_at = NOW()
      WHERE id = $1`,
    [purchaseId, JSON.stringify(fst19)],
  );
}

/**
 * Compra privada. ensureFolder(purchaseId, clientSnapshot, folderId) -> folderId (lo aporta el servicio de compras
 * privadas para no crear dependencia circular). businessCase opcional: fila del BC vinculado (LIS, metadata).
 */
async function generateForPrivatePurchase(purchaseId, { ensureFolder, businessCase = null, reason = "created" } = {}) {
  const { rows } = await db.query(`SELECT * FROM private_purchase_requests WHERE id = $1`, [purchaseId]);
  const purchase = rows[0];
  if (!purchase) return { skipped: "not_found" };
  if (toObject(purchase.extra).fst19?.file_id) return { skipped: "already_generated" };

  const snapshot = toObject(purchase.client_snapshot);
  const clientName = snapshot.commercial_name || snapshot.name || "Cliente";
  const folderId = await ensureFolder(purchaseId, snapshot, purchase.drive_folder_id);
  const bcMetadata = toObject(businessCase?.modern_bc_metadata);
  const [advisor, client, bcEquipment] = await Promise.all([
    loadUser(purchase.created_by),
    loadClient(purchase.client_request_id || snapshot.id || businessCase?.client_id),
    businessCase ? businessCaseEquipment(businessCase.id) : [],
  ]);
  const fst19 = await renderFst19({
    folderId,
    fileName: `F.ST-19 - ${clientName} - PP-${purchaseId}`.replace(/[\\/:*?"<>|]+/g, "-"),
    replacements: buildReplacements({
      advisor,
      clientName,
      client: { ...client, address: bcMetadata.installation_address || client.address },
      visitDate: purchase.inspection_min_date,
      installationDate: purchase.delivery_start_at,
      equipment: bcEquipment.length ? bcEquipment : privateEquipment(purchase),
      requiresLis: typeof businessCase?.includes_lis === "boolean" ? businessCase.includes_lis : null,
      accessories: purchase.includes_starter_kit ? "Kit de inicio" : "",
      notes: purchase.notes,
    }),
  });
  await saveOnPrivatePurchase(purchaseId, { ...fst19, reason });
  logger.info({ purchaseId, fileId: fst19.file_id, reason }, "[F.ST-19] Generado para compra privada");
  return fst19;
}

/** Comodato privado: al subir el comercial el documento estadístico del Business Case (cierra su parte). */
async function generateForBusinessCaseDeterminations(businessCaseId, { requireStatistics = false } = {}) {
  const { rows } = await db.query(`SELECT * FROM equipment_purchase_requests WHERE id = $1`, [businessCaseId]);
  const bc = rows[0];
  if (!bc) return { skipped: "not_found" };
  const metadata = toObject(bc.modern_bc_metadata);
  if (requireStatistics && !toObject(metadata.determinations_gate).document?.uploaded_at) return { skipped: "statistics_pending" };
  const privateId = metadata.private_purchase_id || (await db.query(
    `SELECT id FROM private_purchase_requests WHERE business_case_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [businessCaseId],
  )).rows[0]?.id;
  // Sin compra privada vinculada (BC público): el F.ST-19 lo genera la compra pública al crearse.
  if (!privateId) return { skipped: "no_private_purchase" };

  const privatePurchasesService = require("../private-purchases/privatePurchases.service");
  return generateForPrivatePurchase(privateId, {
    ensureFolder: (id, snapshot, folderId) => privatePurchasesService._ensureDriveFolder(id, snapshot, folderId),
    businessCase: bc,
    reason: "business_case_statistics_uploaded",
  });
}

/** Compra pública: al crearse. */
async function generateForPublicPurchase(purchaseId) {
  const { rows } = await db.query(`SELECT * FROM equipment_purchase_requests WHERE id = $1`, [purchaseId]);
  const purchase = rows[0];
  if (!purchase) return { skipped: "not_found" };
  const extra = toObject(purchase.extra);
  if (extra.fst19?.file_id) return { skipped: "already_generated" };

  const clientName = purchase.client_name || "Cliente";
  const [advisor, client] = await Promise.all([loadUser(purchase.created_by), loadClient(purchase.client_id)]);
  let equipment = privateEquipment(purchase);
  if (!equipment.length && purchase.business_case_id) equipment = await businessCaseEquipment(purchase.business_case_id);
  const fst19 = await renderFst19({
    folderId: purchase.drive_folder_id || null,
    fileName: `F.ST-19 - ${clientName}`.replace(/[\\/:*?"<>|]+/g, "-"),
    replacements: buildReplacements({
      advisor,
      clientName,
      client,
      visitDate: purchase.inspection_min_date,
      installationDate: purchase.delivery_start_at,
      equipment,
      requiresLis: typeof extra.requires_lis === "boolean" ? extra.requires_lis : null,
      accessories: purchase.includes_starter_kit ? "Kit de inicio" : "",
      notes: purchase.notes,
    }),
  });
  await db.query(
    `UPDATE equipment_purchase_requests
        SET extra = COALESCE(extra, '{}'::jsonb) || jsonb_build_object('fst19', $2::jsonb), updated_at = NOW()
      WHERE id = $1`,
    [purchaseId, JSON.stringify({ ...fst19, reason: "created" })],
  );
  logger.info({ purchaseId, fileId: fst19.file_id }, "[F.ST-19] Generado para compra pública");
  return fst19;
}

module.exports = { generateForPrivatePurchase, generateForBusinessCaseDeterminations, generateForPublicPurchase, buildReplacements };
