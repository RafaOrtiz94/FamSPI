// SGD - Sistema de Gestión Documental (fase 1). Flujo de una versión:
//   borrador (Google Doc) → revision (48 h) → [observaciones] correccion (24 h) → aprobacion (48 h)
//   → [observaciones] correccion → aprobacion … → firmas (FamSign) → vigente (la anterior pasa a obsoleto).
// Plazos en horas laborables L-V 09-18 (supportTicketBusinessHours). Cada fase queda en sgd_version_events con
// actor, cargo y hora del servidor; ese registro y la intención de firma van al final del PDF que se firma.
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const db = require("../../config/db");
const logger = require("../../config/logger");
const notificationManager = require("../notifications/notificationManager");
const { addBusinessHours } = require("../support-tickets/supportTicketBusinessHours");

const SOURCE_MODULE = "sgd";
const SOURCE_ENTITY = "document_version";
const SLA_HOURS = { revision: 48, correccion: 24, aprobacion: 48 };
const OPEN_STATUSES = ["borrador", "revision", "correccion", "aprobacion", "firmas"];
const SEE_ALL_ROLES = new Set(["calidad", "jefe_calidad", "gerencia", "gerencia_general", "admin", "administrador"]);
const QUALITY_ROLES = ["calidad", "jefe_calidad"];
const DOC_TYPES = new Set(["procedimiento", "protocolo", "instructivo", "manual", "registro", "externo", "otro"]);
const AREA_CODES = ["CA", "BO", "ST", "RH", "AD", "VE", "CP", "TI"];
const STATUS_LABEL = {
  borrador: "En elaboración", revision: "En revisión", correccion: "En corrección", aprobacion: "En aprobación",
  firmas: "En firmas", vigente: "Vigente", obsoleto: "Obsoleto", anulado: "Anulado",
};
const DOC_PATH = (id) => `/dashboard/sgd/${id}`;
// Control documental (revisión periódica, copias, externos, relaciones, solicitudes). Carga diferida: depende de este archivo.
const control = () => require("./sgdControl.service");

// Carpetas en Drive: SGD / <área> / <tipo> / <código - título> / (Google Docs y PDF firmados de cada versión)
// con subcarpetas "Obsoletos" y "Anulados". El autor de cada versión queda en la trazabilidad, no en la carpeta.
const SGD_ROOT_FOLDER_ID = process.env.SGD_DRIVE_FOLDER_ID || "1-5WYdv46KaRRZHJE_2OcX7BbzMlHmgVI";
const AREA_FOLDER = {
  CA: "CA - Calidad", BO: "BO - Bodega", ST: "ST - Servicio Técnico", RH: "RH - Talento Humano",
  AD: "AD - Adquisiciones y Compras", VE: "VE - Ventas", CP: "CP - Compras Públicas", TI: "TI - Tecnología",
};
const TYPE_FOLDER = {
  procedimiento: "Procedimientos (SOP)", protocolo: "Protocolos", instructivo: "Instructivos", manual: "Manuales", registro: "Registros y formatos", externo: "Documentos externos", otro: "Otros",
};

const httpError = (status, message) => Object.assign(new Error(message), { status });

function rolesOf(user = {}) {
  return new Set([user.role, ...(Array.isArray(user.extra_roles) ? user.extra_roles : [])]
    .filter(Boolean).map((r) => String(r).toLowerCase()));
}
const canSeeAll = (user) => [...rolesOf(user)].some((r) => SEE_ALL_ROLES.has(r));

function responsibleOf(v) {
  if (v.status === "revision") return v.reviewer_id;
  if (v.status === "aprobacion") return v.approver_id;
  if (v.status === "borrador" || v.status === "correccion") return v.author_id;
  return null;
}

async function userSnapshot(userId, client = db) {
  const { rows } = await client.query(
    `SELECT u.id, u.email,
            COALESCE(NULLIF(TRIM(CONCAT_WS(' ', cp.profile->'personal'->>'nombres', cp.profile->'personal'->>'apellidos')), ''), u.fullname, u.email) AS name,
            COALESCE(NULLIF(TRIM(cp.profile->'laboral'->>'cargo'), ''), op.title_es, op.title, u.role) AS cargo
       FROM users u
       LEFT JOIN collaborator_profiles cp ON cp.user_id = u.id
       LEFT JOIN LATERAL (
         SELECT p.title, p.title_es FROM org_position_holders h JOIN org_positions p ON p.id = h.position_id
          WHERE h.user_id = u.id ORDER BY h.sort LIMIT 1
       ) op ON TRUE
      WHERE u.id = $1`,
    [userId],
  );
  return rows[0] || null;
}

// ---------- Google Docs ----------
const SECTIONS = [
  "1. OBJETIVO", "2. ALCANCE", "3. DOCUMENTOS Y REGISTROS RELACIONADOS", "4. RESPONSABILIDADES",
  "5. DEFINICIONES", "6. REQUISITOS", "7. DESCRIPCIÓN DEL PROCEDIMIENTO", "8. CONTROL DE CAMBIOS",
];

function skeletonText({ code, title, versionNumber }) {
  return [
    "PROCEDIMIENTO OPERATIVO ESTÁNDAR",
    `CÓDIGO: ${code}`,
    `VERSIÓN: ${versionNumber}`,
    "VIGENCIA: (se completa al quedar vigente)",
    `TÍTULO: ${title}`,
    "Referencia: Requisito Legal/Norma Internacional: Normativa vigente de Buenas Prácticas de Almacenamiento, Distribución y Transporte.",
    "",
    ...SECTIONS.flatMap((s) => [s, "", ""]),
    "Este documento es confidencial, la información contenida en él es propiedad de FAMPROJECT CIA. LTDA.",
    "",
  ].join("\n");
}

const folderName = (text) => String(text).replace(/[\\/]/g, "-").trim().slice(0, 150);

async function documentFolder({ area_code: area, doc_type: type, code, title }, sub = null) {
  const { ensureFolderPath } = require("../../utils/drive");
  const path = [AREA_FOLDER[area] || area, TYPE_FOLDER[type] || TYPE_FOLDER.otro, folderName(`${code} - ${title}`)];
  return ensureFolderPath(sub ? [...path, sub] : path, SGD_ROOT_FOLDER_ID);
}

async function moveFile(fileId, toFolderId) {
  const { drive } = require("../../config/google");
  const { data } = await drive.files.get({ fileId, fields: "parents", supportsAllDrives: true });
  const from = (data.parents || []).filter((id) => id !== toFolderId).join(",");
  await drive.files.update({ fileId, addParents: toFolderId, ...(from ? { removeParents: from } : {}), supportsAllDrives: true });
}

// Un Doc vigente u obsoleto queda en solo lectura: lo oficial es el PDF firmado y los cambios van por una versión nueva.
async function lockGoogleDoc(fileId) {
  if (!fileId) return;
  const { drive } = require("../../config/google");
  const { data } = await drive.permissions.list({ fileId, fields: "permissions(id,role,type)", supportsAllDrives: true });
  for (const p of data.permissions || []) {
    if (["writer", "commenter"].includes(p.role) && p.type === "user") {
      await drive.permissions.update({ fileId, permissionId: p.id, supportsAllDrives: true, requestBody: { role: "reader" } });
    }
  }
}

const signedPdfName = (doc, versionNumber) => folderName(`${doc.code} V${versionNumber} - ${doc.title} (firmado)`) + ".pdf";

// Tras quedar vigente: PDF firmado a la carpeta del documento; Doc y PDF de versiones anteriores a "Obsoletos".
async function archiveInDrive(doc, version, pdfBase64) {
  const { drive } = require("../../config/google");
  const { uploadBase64File } = require("../../utils/drive");
  const folder = await documentFolder(doc);
  let pdf = pdfBase64;
  if (!pdf) {
    const { rows: [row] } = await db.query(
      "SELECT COALESCE(final_pdf_base64, source_pdf_base64) AS pdf FROM signature_workflow_documents WHERE workflow_id = $1 ORDER BY id LIMIT 1",
      [version.signature_workflow_id]);
    pdf = row?.pdf;
  }
  if (pdf) await uploadBase64File(signedPdfName(doc, version.version_number), pdf, "application/pdf", folder.id);
  await lockGoogleDoc(version.google_doc_id).catch((error) => logger.warn({ error: error?.message, versionId: version.id }, "[SGD] No se pudo bloquear el Google Doc"));
  const { rows: old } = await db.query(
    "SELECT version_number, google_doc_id FROM sgd_document_versions WHERE document_id = $1 AND status = 'obsoleto' AND version_number < $2",
    [doc.id, version.version_number]);
  if (!old.length) return;
  const obsolete = await documentFolder(doc, "Obsoletos");
  for (const o of old) {
    if (o.google_doc_id) await moveFile(o.google_doc_id, obsolete.id).catch(() => null);
    const name = signedPdfName(doc, o.version_number).replace(/'/g, "\\'");
    const { data } = await drive.files.list({ q: `'${folder.id}' in parents and name = '${name}' and trashed = false`,
      fields: "files(id)", supportsAllDrives: true, includeItemsFromAllDrives: true });
    for (const f of data.files || []) await moveFile(f.id, obsolete.id).catch(() => null);
  }
}

async function createGoogleDoc({ folderId: folder, code, title, versionNumber, sourceDocId, writers = [], commenters = [] }) {
  const { drive, docs } = require("../../config/google");
  const name = `${code} V${versionNumber} - ${title}`;
  let docId;
  if (sourceDocId) {
    const { data } = await drive.files.copy({ fileId: sourceDocId, supportsAllDrives: true, requestBody: { name, ...(folder ? { parents: [folder] } : {}) } });
    docId = data.id;
    await docs.documents.batchUpdate({ documentId: docId, requestBody: { requests: [
      { replaceAllText: { containsText: { text: `VERSIÓN: ${versionNumber - 1}`, matchCase: true }, replaceText: `VERSIÓN: ${versionNumber}` } },
    ] } });
  } else {
    const { data } = await docs.documents.create({ requestBody: { title: name } });
    docId = data.documentId;
    const text = skeletonText({ code, title, versionNumber });
    await docs.documents.batchUpdate({ documentId: docId, requestBody: { requests: [
      { insertText: { location: { index: 1 }, text } },
      { updateTextStyle: { range: { startIndex: 1, endIndex: 1 + text.length }, textStyle: { weightedFontFamily: { fontFamily: "Times New Roman" }, fontSize: { magnitude: 12, unit: "PT" } }, fields: "weightedFontFamily,fontSize" } },
    ] } });
    if (folder) await moveFile(docId, folder).catch((error) => logger.warn({ error: error?.message, docId }, "[SGD] No se pudo mover el Google Doc a su carpeta"));
  }
  const share = async (email, role) => drive.permissions.create({
    fileId: docId, supportsAllDrives: true, sendNotificationEmail: false, requestBody: { role, type: "user", emailAddress: email },
  }).catch((error) => logger.warn({ error: error?.message, email }, "[SGD] No se pudo compartir el Google Doc"));
  await Promise.all([...new Set(writers)].filter(Boolean).map((e) => share(e, "writer")));
  await Promise.all([...new Set(commenters)].filter((e) => e && !writers.includes(e)).map((e) => share(e, "commenter")));
  return { id: docId, url: `https://docs.google.com/document/d/${docId}/edit` };
}

async function exportGoogleDocPdf(docId) {
  const { drive } = require("../../config/google");
  const res = await drive.files.export({ fileId: docId, mimeType: "application/pdf" }, { responseType: "arraybuffer" });
  return Buffer.from(res.data);
}

// ---------- Consultas ----------
const VERSION_SELECT = `
  SELECT v.*, CASE WHEN v.imported THEN v.historic_author ELSE ua.fullname END AS author_name, CASE WHEN v.imported THEN v.historic_reviewer ELSE ur.fullname END AS reviewer_name, CASE WHEN v.imported THEN v.historic_approver ELSE up.fullname END AS approver_name
    FROM sgd_document_versions v
    LEFT JOIN users ua ON ua.id = v.author_id
    LEFT JOIN users ur ON ur.id = v.reviewer_id
    LEFT JOIN users up ON up.id = v.approver_id`;

async function listDocuments(user, { status } = {}) {
  const all = canSeeAll(user);
  const { rows } = await db.query(
    `SELECT d.id, d.code, d.title, d.doc_type, d.area_code, d.updated_at,
            v.id AS version_id, v.version_number, v.status, v.stage_due_at, v.stage_started_at,
            v.author_id, v.reviewer_id, v.approver_id, v.round,
            CASE WHEN v.imported THEN v.historic_author ELSE ua.fullname END AS author_name, CASE WHEN v.imported THEN v.historic_reviewer ELSE ur.fullname END AS reviewer_name, CASE WHEN v.imported THEN v.historic_approver ELSE up.fullname END AS approver_name,
            cv.version_number AS current_version_number, cv.effective_at AS current_effective_at,
            ak.version_id AS ack_version_id, (ak.version_id IS NOT NULL) AS my_ack_pending
       FROM sgd_documents d
       JOIN LATERAL (SELECT * FROM sgd_document_versions x WHERE x.document_id = d.id ORDER BY x.version_number DESC LIMIT 1) v ON TRUE
       LEFT JOIN sgd_document_versions cv ON cv.id = d.current_version_id
       LEFT JOIN users ua ON ua.id = v.author_id
       LEFT JOIN users ur ON ur.id = v.reviewer_id
       LEFT JOIN users up ON up.id = v.approver_id
       LEFT JOIN LATERAL (
         SELECT a.version_id FROM sgd_acknowledgements a
          WHERE a.version_id = d.current_version_id AND a.user_id = $2 AND a.acknowledged_at IS NULL
       ) ak ON TRUE
      WHERE ($1::boolean OR ak.version_id IS NOT NULL OR EXISTS (
              SELECT 1 FROM sgd_document_versions m WHERE m.document_id = d.id AND $2 IN (m.author_id, m.reviewer_id, m.approver_id)))
        AND ($3::text IS NULL OR v.status = $3)
      ORDER BY d.updated_at DESC`,
    [all, user.id, status || null],
  );
  return rows.map((r) => ({ ...r, status_label: STATUS_LABEL[r.status], my_turn: responsibleOf(r) === user.id }));
}

async function loadVersion(versionId, client = db, lock = false) {
  const { rows } = await client.query(`${VERSION_SELECT} WHERE v.id = $1${lock ? " FOR UPDATE OF v" : ""}`, [versionId]);
  if (!rows[0]) throw httpError(404, "Versión no encontrada.");
  return rows[0];
}

async function getDocument(documentId, user) {
  const { rows: [doc] } = await db.query("SELECT * FROM sgd_documents WHERE id = $1", [documentId]);
  if (!doc) throw httpError(404, "Documento no encontrado.");
  const { rows: versions } = await db.query(`${VERSION_SELECT} WHERE v.document_id = $1 ORDER BY v.version_number DESC`, [documentId]);
  const participant = versions.some((v) => [v.author_id, v.reviewer_id, v.approver_id].includes(user.id));
  const manager = participant || canSeeAll(user);
  // Lo vigente es público para todo el personal (POE CA-01-05: consulta en la nube); lo que está en curso, no.
  if (!manager && !doc.current_version_id) throw httpError(403, "Este documento aún no está vigente.");
  const visible = manager ? versions : versions.filter((v) => ["vigente", "obsoleto"].includes(v.status));
  const ids = visible.map((v) => v.id);
  const [{ rows: events }, { rows: observations }] = await Promise.all([
    db.query("SELECT * FROM sgd_version_events WHERE version_id = ANY($1::bigint[]) ORDER BY created_at, id", [ids]),
    db.query(
      `SELECT o.*, u.fullname AS author_name, r.fullname AS resolved_by_name FROM sgd_observations o
         LEFT JOIN users u ON u.id = o.author_id LEFT JOIN users r ON r.id = o.resolved_by
        WHERE o.version_id = ANY($1::bigint[]) ORDER BY o.created_at, o.id`, [ids]),
  ]);
  const { rows: [myAck] } = await db.query(
    "SELECT acknowledged_at FROM sgd_acknowledgements WHERE version_id = $1 AND user_id = $2", [doc.current_version_id, user.id]);
  let ackSummary = null;
  if (manager && doc.current_version_id) {
    const { rows } = await db.query(
      `SELECT a.user_id, u.fullname, a.acknowledged_at, a.reminded_at FROM sgd_acknowledgements a JOIN users u ON u.id = a.user_id
        WHERE a.version_id = $1 ORDER BY a.acknowledged_at NULLS FIRST, u.fullname`, [doc.current_version_id]);
    ackSummary = {
      total: rows.length,
      done: rows.filter((x) => x.acknowledged_at).length,
      pending: rows.filter((x) => !x.acknowledged_at).map((x) => ({ user_id: x.user_id, fullname: x.fullname, reminded_at: x.reminded_at })),
      last_reminded_at: rows.reduce((m, x) => (x.reminded_at && (!m || x.reminded_at > m) ? x.reminded_at : m), null),
    };
  }
  const ctl = control();
  const currentAuthor = versions.find((v) => v.id === doc.current_version_id)?.author_id;
  const curator = ctl.isQuality(user) || (currentAuthor && currentAuthor === user.id);
  const [links, copies, changeRequests] = await Promise.all([
    ctl.listLinks(doc.id),
    manager ? ctl.listCopies(doc.id) : [],
    ctl.listChangeRequests(doc.id, user, manager),
  ]);
  return {
    ...doc,
    can_cancel: canSeeAll(user),
    can_manage: manager,
    can_curate: !!curator,
    is_quality: ctl.isQuality(user),
    links,
    controlled_copies: copies,
    change_requests: changeRequests,
    my_ack: myAck ? { pending: !myAck.acknowledged_at, acknowledged_at: myAck.acknowledged_at } : null,
    ack_summary: ackSummary,
    audience_label: await audienceLabel(doc),
    versions: visible.map((v) => ({
      ...v,
      status_label: STATUS_LABEL[v.status],
      responsible_id: responsibleOf(v),
      my_turn: responsibleOf(v) === user.id,
      events: events.filter((e) => e.version_id === v.id),
      observations: manager ? observations.filter((o) => o.version_id === v.id) : [],
    })),
  };
}

// ---------- Difusión ----------
async function orgAreas() {
  const { rows } = await db.query("SELECT id, COALESCE(name_es, name) AS name FROM org_areas ORDER BY sort, id").catch(() => ({ rows: [] }));
  return rows;
}

async function parseAudience(body = {}) {
  const ids = [...new Set((Array.isArray(body.audience_area_ids) ? body.audience_area_ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const all = body.audience_all === true || body.audience_all === "true" || !ids.length;
  if (!all) {
    const { rows } = await db.query("SELECT id FROM org_areas WHERE id = ANY($1::int[])", [ids]);
    if (rows.length !== ids.length) throw httpError(400, "Una de las áreas de difusión no existe.");
  }
  return { audience_all: all, audience_area_ids: all ? [] : ids };
}

async function audienceLabel(doc) {
  if (doc.audience_all !== false) return "Todo el personal";
  const { rows } = await db.query("SELECT COALESCE(name_es, name) AS name FROM org_areas WHERE id = ANY($1::int[]) ORDER BY sort", [doc.audience_area_ids || []]);
  return rows.map((x) => x.name).join(", ") || "Sin áreas";
}

async function audienceUserIds(doc, client = db) {
  const { rows } = doc.audience_all !== false
    ? await client.query("SELECT id FROM users WHERE active = true")
    : await client.query(
      `SELECT DISTINCT h.user_id AS id FROM org_position_holders h JOIN org_positions p ON p.id = h.position_id
         JOIN users u ON u.id = h.user_id AND u.active = true
        WHERE p.area_id = ANY($1::int[])`, [doc.audience_area_ids || []]);
  return rows.map((x) => x.id);
}

async function notifyAudience({ doc, userIds, title, message }) {
  const path = DOC_PATH(doc.id);
  const results = await Promise.allSettled(userIds.map((userId) => notificationManager.sendNotification({
    userId, customTitle: title, customMessage: message, type: "task", priority: 2, source: "sgd",
    email: true, push: true, chat: false, ignoreEmailSchedule: true,
    meta: { process_key: `sgd:${doc.id}`, target_path: path, cta_label: "Leer y confirmar", email_subject: `SGD ${doc.code}: ${title}` },
    data: { process_key: `sgd:${doc.id}`, target_path: path, cta_label: "Leer y confirmar" },
  })));
  results.filter((x) => x.status === "rejected").forEach((x) => logger.error({ error: x.reason?.message }, "[SGD] Aviso de difusión no enviado"));
}

async function acknowledge(user, versionId) {
  const { rows: [row] } = await db.query(
    `UPDATE sgd_acknowledgements a SET acknowledged_at = COALESCE(a.acknowledged_at, NOW())
       FROM sgd_document_versions v
      WHERE a.version_id = $1 AND a.user_id = $2 AND v.id = a.version_id AND v.status = 'vigente'
      RETURNING v.document_id, a.acknowledged_at`, [versionId, user.id]);
  if (!row) throw httpError(409, "No tienes una lectura pendiente de esta versión.");
  return getDocument(row.document_id, user);
}

async function remindAcknowledgements(user, versionId) {
  const v = await loadVersion(versionId);
  const doc = await docOf(v.document_id);
  if (v.status !== "vigente") throw httpError(409, "Solo se recuerda la lectura de la versión vigente.");
  if (v.author_id !== user.id && !canSeeAll(user)) throw httpError(403, "Solo quien elaboró o Calidad pueden recordar la lectura.");
  const { rows } = await db.query(
    `UPDATE sgd_acknowledgements SET reminded_at = NOW()
      WHERE version_id = $1 AND acknowledged_at IS NULL AND (reminded_at IS NULL OR reminded_at < NOW() - interval '12 hours')
      RETURNING user_id`, [v.id]);
  if (!rows.length) throw httpError(409, "No hay pendientes o ya se les recordó en las últimas 12 horas.");
  await notifyAudience({ doc, userIds: rows.map((x) => x.user_id), title: `Recordatorio: lee ${doc.code} V${v.version_number}`,
    message: `Aún no confirmas que leíste «${doc.title}» V${v.version_number}. Ábrelo en SPI y marca «Leí y entendí».` });
  const out = await getDocument(doc.id, user);
  return { ...out, reminded: rows.length };
}

// ---------- Lista maestra (F.CA-06 procedimientos / F.CA-07 registros) ----------
async function masterList({ docType } = {}) {
  const { rows } = await db.query(
    `SELECT d.id, d.code, d.title, d.doc_type, d.area_code, d.audience_all, d.audience_area_ids,
            d.review_due_at, (d.review_due_at - CURRENT_DATE) AS review_days_left,
            d.archive_mode, d.archive_location, d.retention_years, d.disposition, d.external_issuer, d.external_edition,
            v.id AS version_id, v.version_number, v.effective_at, v.change_summary,
            CASE WHEN v.imported THEN v.historic_author ELSE ua.fullname END AS author_name, CASE WHEN v.imported THEN v.historic_reviewer ELSE ur.fullname END AS reviewer_name, CASE WHEN v.imported THEN v.historic_approver ELSE up.fullname END AS approver_name,
            (SELECT COUNT(*)::int FROM sgd_acknowledgements a WHERE a.version_id = v.id) AS ack_total,
            (SELECT COUNT(*)::int FROM sgd_acknowledgements a WHERE a.version_id = v.id AND a.acknowledged_at IS NOT NULL) AS ack_done,
            EXISTS (SELECT 1 FROM sgd_document_versions o WHERE o.document_id = d.id AND o.status IN ('borrador','revision','correccion','aprobacion','firmas')) AS update_in_progress
       FROM sgd_documents d
       JOIN sgd_document_versions v ON v.id = d.current_version_id
       LEFT JOIN users ua ON ua.id = v.author_id LEFT JOIN users ur ON ur.id = v.reviewer_id LEFT JOIN users up ON up.id = v.approver_id
      WHERE ($1::text IS NULL OR ($1 IN ('registro', 'externo') AND d.doc_type = $1) OR ($1 = 'procedimiento' AND d.doc_type NOT IN ('registro', 'externo')))
      ORDER BY d.area_code, d.code`, [docType || null]);
  return rows;
}

const DOC_TYPE_LABEL = { procedimiento: "Procedimiento", protocolo: "Protocolo", instructivo: "Instructivo", manual: "Manual", registro: "Registro / formato", externo: "Documento externo", otro: "Otro" };

async function masterListXlsx({ docType } = {}) {
  const ExcelJS = require("exceljs");
  const rows = await masterList({ docType });
  const wb = new ExcelJS.Workbook();
  const title = docType === "registro" ? "F.CA-07 Lista maestra de registros" : docType === "procedimiento" ? "F.CA-06 Lista maestra de procedimientos"
    : docType === "externo" ? "Lista de documentos externos" : "Lista maestra de documentos";
  const ws = wb.addWorksheet("Lista maestra");
  ws.addRow([title]).font = { bold: true, size: 13 };
  ws.addRow([`Generado por SPI el ${fmtDate(new Date())}. Solo documentos vigentes.`]);
  ws.addRow([]);
  const ARCHIVE = { fisico: "Físico", electronico: "Electrónico", ambos: "Físico y electrónico" };
  const extra = docType === "registro"
    ? { head: ["Modo de archivo", "Lugar de archivo", "Retención (años)", "Disposición"], row: (x) => [ARCHIVE[x.archive_mode] || "", x.archive_location || "", x.retention_years ?? "", x.disposition || ""], widths: [18, 28, 14, 30] }
    : docType === "externo"
      ? { head: ["Emisor", "Edición"], row: (x) => [x.external_issuer || "", x.external_edition || ""], widths: [24, 16] }
      : { head: [], row: () => [], widths: [] };
  const header = ws.addRow(["Código", "Título", "Tipo", "Área", "Versión", "Vigente desde", "Elaboró", "Revisó", "Aprobó", "Último cambio", "Lectura confirmada", "Actualización en curso", "Revisar antes de", ...extra.head]);
  header.font = { bold: true };
  header.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE0F2FE" } }; });
  rows.forEach((x) => ws.addRow([
    x.code, x.title, DOC_TYPE_LABEL[x.doc_type] || x.doc_type, x.area_code, x.version_number,
    x.effective_at ? new Date(x.effective_at) : null, x.author_name, x.reviewer_name, x.approver_name, x.change_summary,
    x.ack_total ? `${x.ack_done} de ${x.ack_total}` : "-", x.update_in_progress ? "Sí" : "No",
    x.review_due_at ? new Date(`${String(x.review_due_at instanceof Date ? x.review_due_at.toISOString() : x.review_due_at).slice(0, 10)}T12:00:00-05:00`) : null,
    ...extra.row(x),
  ]));
  [14, 46, 16, 8, 9, 16, 24, 24, 24, 40, 18, 14, 16, ...extra.widths].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.getColumn(6).numFmt = "dd/mm/yyyy";
  ws.getColumn(13).numFmt = "dd/mm/yyyy";
  return { buffer: await wb.xlsx.writeBuffer(), filename: `${title.replace(/[^A-Za-z0-9.]+/g, "_")}.xlsx` };
}

// PDF firmado de una versión publicada. Vigente: cualquier usuario. Obsoleta: participantes o Calidad.
// Toda descarga lleva "COPIA NO CONTROLADA" con quién y cuándo; las obsoletas, además, "OBSOLETO - NO USAR".
async function stamp(buffer, version, user) {
  try {
    const who = await userSnapshot(user.id);
    return await control().stampPdf(buffer, { obsolete: version.status === "obsoleto", userName: who?.name || user.fullname || user.email });
  } catch (error) {
    logger.warn({ error: error?.message, versionId: version.id }, "[SGD] No se pudo sellar el PDF");
    throw httpError(500, "No se pudo preparar el PDF. Intenta de nuevo.");
  }
}

async function signedPdf(user, versionId) {
  const v = await loadVersion(versionId);
  if (!["vigente", "obsoleto"].includes(v.status)) throw httpError(409, "Esta versión aún no está firmada.");
  if (v.status === "obsoleto" && ![v.author_id, v.reviewer_id, v.approver_id].includes(user.id) && !canSeeAll(user)) {
    throw httpError(403, "Las versiones obsoletas solo las consulta Calidad.");
  }
  const doc = await docOf(v.document_id);
  const filename = `${doc.code}_V${v.version_number}${v.status === "obsoleto" ? "_OBSOLETO" : ""}.pdf`;
  if (v.imported) {
    if (!v.file_drive_id) throw httpError(404, "No se encontró el PDF de esta versión.");
    const { drive } = require("../../config/google");
    const res = await drive.files.get({ fileId: v.file_drive_id, alt: "media", supportsAllDrives: true }, { responseType: "arraybuffer" });
    return { buffer: await stamp(Buffer.from(res.data), v, user), filename };
  }
  const { rows: [d] } = await db.query(
    "SELECT filename, COALESCE(final_pdf_base64, source_pdf_base64) AS pdf FROM signature_workflow_documents WHERE workflow_id = $1 ORDER BY id LIMIT 1",
    [v.signature_workflow_id]);
  if (!d?.pdf) throw httpError(404, "No se encontró el PDF firmado.");
  return { buffer: await stamp(Buffer.from(d.pdf, "base64"), v, user), filename };
}

async function listCandidates(user) {
  const { rows: people } = await db.query(
    `SELECT u.id, u.fullname, u.email,
            COALESCE(op.title_es, op.title, NULLIF(TRIM(cp.profile->'laboral'->>'cargo'), ''), u.role) AS cargo,
            op.area_name
       FROM users u
       LEFT JOIN collaborator_profiles cp ON cp.user_id = u.id
       LEFT JOIN LATERAL (
         SELECT p.title, p.title_es, COALESCE(a.name_es, a.name) AS area_name
           FROM org_position_holders h JOIN org_positions p ON p.id = h.position_id LEFT JOIN org_areas a ON a.id = p.area_id
          WHERE h.user_id = u.id ORDER BY h.sort LIMIT 1
       ) op ON TRUE
      WHERE u.active = true
      ORDER BY u.fullname`,
  );
  const [boss] = await bossesOf(user.id);
  const { rows: [rt] } = await db.query(
    `SELECT h.user_id FROM org_position_holders h JOIN org_positions p ON p.id = h.position_id
      WHERE h.user_id IS NOT NULL AND (p.title_es ~* '^(responsable|directora?) t[eé]cnic' OR p.title ~* '^(technical lead|technical responsible)')
      ORDER BY h.sort LIMIT 1`,
  ).catch(() => ({ rows: [] }));
  return { people, areas: await orgAreas(), defaults: { reviewer_id: boss || null, approver_id: rt?.user_id || null }, area_codes: AREA_CODES };
}

async function nextCode(areaCode) {
  const area = String(areaCode || "").toUpperCase();
  if (!AREA_CODES.includes(area)) throw httpError(400, "Área no válida.");
  const { rows: [r] } = await db.query(
    `SELECT COALESCE(MAX(SUBSTRING(code FROM '^[A-Z]{2}-01-(\\d+)$')::int), 0) + 1 AS next
       FROM sgd_documents WHERE UPPER(code) LIKE $1`, [`${area}-01-%`]);
  return `${area}-01-${String(r.next).padStart(2, "0")}`;
}

async function bossesOf(userId, client = db) {
  const { rows } = await client.query(
    `SELECT DISTINCT b.user_id FROM org_position_holders h
       JOIN org_positions p ON p.id = h.position_id
       JOIN org_position_holders b ON b.position_id = p.parent_id
      WHERE h.user_id = $1 AND b.user_id IS NOT NULL AND b.user_id <> $1`, [userId],
  ).catch(() => ({ rows: [] }));
  return rows.map((r) => r.user_id);
}

// ---------- Avisos ----------
async function notifyPhase({ doc, version, title, message, excludeId = null, extraUserIds = [] }) {
  const responsible = responsibleOf(version);
  const ids = [...new Set([version.author_id, version.reviewer_id, version.approver_id, ...extraUserIds])].filter((id) => id && id !== excludeId);
  const path = DOC_PATH(doc.id);
  const due = version.stage_due_at ? new Date(version.stage_due_at).toLocaleString("es-EC", { timeZone: "America/Guayaquil", dateStyle: "medium", timeStyle: "short" }) : null;
  const detailRows = [
    { label: "Documento", value: `${doc.code} · ${doc.title}` },
    { label: "Versión", value: String(version.version_number) },
    { label: "Fase", value: STATUS_LABEL[version.status] || version.status },
    ...(due ? [{ label: "Plazo", value: due }] : []),
  ];
  const results = await Promise.allSettled(ids.map((userId) => notificationManager.sendNotification({
    userId,
    customTitle: userId === responsible ? `Te toca: ${title}` : title,
    customMessage: message,
    type: userId === responsible ? "task" : "info",
    priority: userId === responsible ? 2 : 1,
    source: "sgd",
    email: true,
    push: true,
    chat: false,
    ignoreEmailSchedule: true,
    meta: { process_key: `sgd:${doc.id}`, target_path: path, cta_label: "Abrir documento", email_subject: `SGD ${doc.code}: ${title}`, detail_rows: detailRows },
    data: { process_key: `sgd:${doc.id}`, target_path: path, cta_label: "Abrir documento", detail_rows: detailRows },
  })));
  results.filter((r) => r.status === "rejected").forEach((r) => logger.error({ error: r.reason?.message }, "[SGD] Aviso no enviado"));
}

// ---------- Transiciones ----------
async function addEvent(client, versionId, { eventType, from = null, to = null, actorId = null, comment = null }) {
  const snap = actorId ? await userSnapshot(actorId, client) : null;
  await client.query(
    `INSERT INTO sgd_version_events (version_id, event_type, from_status, to_status, actor_id, actor_name, actor_cargo, comment)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [versionId, eventType, from, to, actorId, snap?.name || (actorId ? null : "Sistema"), snap?.cargo || null, comment],
  );
}

async function moveTo(client, version, to, { actorId, eventType, comment = null, set = {} }) {
  const now = new Date();
  const due = SLA_HOURS[to] ? addBusinessHours(now, SLA_HOURS[to]) : null;
  const cols = Object.keys(set);
  const { rows: [updated] } = await client.query(
    `UPDATE sgd_document_versions
        SET status = $2, stage_started_at = $3, stage_due_at = $4, stage_reminded_at = NULL, stage_escalated_at = NULL,
            updated_at = NOW()${cols.map((c, i) => `, ${c} = $${i + 5}`).join("")}
      WHERE id = $1 RETURNING *`,
    [version.id, to, now, due, ...cols.map((c) => set[c])],
  );
  await client.query("UPDATE sgd_documents SET updated_at = NOW() WHERE id = $1", [version.document_id]);
  await addEvent(client, version.id, { eventType, from: version.status, to, actorId, comment });
  return { ...version, ...updated };
}

async function withTx(fn) {
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => null);
    throw error;
  } finally {
    client.release();
  }
}

async function docOf(documentId) {
  const { rows: [doc] } = await db.query("SELECT * FROM sgd_documents WHERE id = $1", [documentId]);
  return doc;
}

async function assertActiveUsers(ids) {
  const { rows } = await db.query("SELECT id, email FROM users WHERE id = ANY($1::int[]) AND active = true", [ids]);
  const found = new Map(rows.map((r) => [r.id, r.email]));
  if (ids.some((id) => !found.has(id))) throw httpError(400, "El revisor o el aprobador no es un usuario activo.");
  return found;
}

function cleanText(value, max = 4000) {
  return String(value ?? "").trim().slice(0, max);
}

async function createDocument(user, body = {}) {
  const title = cleanText(body.title, 300);
  const code = cleanText(body.code, 40).toUpperCase();
  const docType = DOC_TYPES.has(body.doc_type) ? body.doc_type : "procedimiento";
  const area = String(body.area_code || "").toUpperCase();
  const reviewerId = Number(body.reviewer_id);
  const approverId = Number(body.approver_id);
  if (!title) throw httpError(400, "Escribe el título del documento.");
  if (!code) throw httpError(400, "Indica el código del documento.");
  if (!AREA_CODES.includes(area)) throw httpError(400, "Elige el área del documento.");
  if (docType === "externo") throw httpError(400, "Los documentos externos se registran con «Subir existente».");
  if (!reviewerId || !approverId) throw httpError(400, "Elige quién revisa y quién aprueba.");
  const { rows: dup } = await db.query("SELECT 1 FROM sgd_documents WHERE UPPER(code) = $1", [code]);
  if (dup.length) throw httpError(409, `Ya existe un documento con el código ${code}.`);
  const emails = await assertActiveUsers([reviewerId, approverId]);
  const audience = await parseAudience(body);

  let gdoc;
  try {
    const folder = await documentFolder({ area_code: area, doc_type: docType, code, title });
    gdoc = await createGoogleDoc({ folderId: folder.id, code, title, versionNumber: 1, writers: [user.email], commenters: [emails.get(reviewerId), emails.get(approverId)] });
  } catch (error) {
    logger.error({ error: error?.message }, "[SGD] No se pudo crear el Google Doc");
    throw httpError(502, "No se pudo crear el documento en Google Docs. Intenta de nuevo en unos minutos.");
  }

  const { doc, version } = await withTx(async (client) => {
    const { rows: [d] } = await client.query(
      `INSERT INTO sgd_documents (code, title, doc_type, area_code, created_by, audience_all, audience_area_ids) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [code, title, docType, area, user.id, audience.audience_all, audience.audience_area_ids],
    );
    const { rows: [v] } = await client.query(
      `INSERT INTO sgd_document_versions (document_id, version_number, change_summary, author_id, reviewer_id, approver_id, google_doc_id, google_doc_url)
       VALUES ($1, 1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [d.id, cleanText(body.change_summary) || "Creación del documento", user.id, reviewerId, approverId, gdoc.id, gdoc.url],
    );
    await addEvent(client, v.id, { eventType: "created", to: "borrador", actorId: user.id, comment: v.change_summary });
    return { doc: d, version: v };
  });
  await notifyPhase({ doc, version, excludeId: user.id, title: `${code} en elaboración`,
    message: `${user.fullname || user.email} empezó a elaborar «${title}». Participas como revisor o aprobador; te avisaremos cuando te toque.` });
  return getDocument(doc.id, user);
}

async function createNewVersion(user, documentId, body = {}) {
  const doc = await docOf(documentId);
  if (!doc) throw httpError(404, "Documento no encontrado.");
  await getDocument(documentId, user); // solo participantes o Calidad/Gerencia
  const { rows: open } = await db.query(`SELECT 1 FROM sgd_document_versions WHERE document_id = $1 AND status = ANY($2::text[])`, [documentId, OPEN_STATUSES]);
  if (open.length) throw httpError(409, "Este documento ya tiene una versión en curso.");
  const { rows: [current] } = await db.query("SELECT * FROM sgd_document_versions WHERE id = $1", [doc.current_version_id]);
  if (!current) throw httpError(409, "El documento no tiene una versión vigente para actualizar.");
  if (doc.doc_type === "externo") throw httpError(409, "Los documentos externos se actualizan subiendo la nueva edición.");
  const summary = cleanText(body.change_summary);
  if (!summary) throw httpError(400, "Describe qué cambia en esta versión.");
  const reviewerId = Number(body.reviewer_id) || current.reviewer_id;
  const approverId = Number(body.approver_id) || current.approver_id;
  if (!reviewerId || !approverId) throw httpError(400, "Elige quién revisa y quién aprueba.");
  const emails = await assertActiveUsers([reviewerId, approverId]);
  const audience = body.audience_all === undefined && body.audience_area_ids === undefined ? null : await parseAudience(body);
  const versionNumber = current.version_number + 1;
  let gdoc;
  try {
    const folder = await documentFolder(doc);
    gdoc = await createGoogleDoc({ folderId: folder.id, code: doc.code, title: doc.title, versionNumber, sourceDocId: current.google_doc_id,
      writers: [user.email], commenters: [emails.get(reviewerId), emails.get(approverId)] });
  } catch (error) {
    logger.error({ error: error?.message }, "[SGD] No se pudo copiar el Google Doc");
    throw httpError(502, "No se pudo copiar el documento en Google Docs. Intenta de nuevo en unos minutos.");
  }
  let requesterId = null;
  const version = await withTx(async (client) => {
    const { rows: [v] } = await client.query(
      `INSERT INTO sgd_document_versions (document_id, version_number, change_summary, author_id, reviewer_id, approver_id, google_doc_id, google_doc_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [documentId, versionNumber, summary, user.id, reviewerId, approverId, gdoc.id, gdoc.url],
    );
    await client.query("UPDATE sgd_documents SET updated_at = NOW() WHERE id = $1", [documentId]);
    if (audience) await client.query("UPDATE sgd_documents SET audience_all = $2, audience_area_ids = $3 WHERE id = $1", [documentId, audience.audience_all, audience.audience_area_ids]);
    await addEvent(client, v.id, { eventType: "created", to: "borrador", actorId: user.id, comment: summary });
    if (body.change_request_id) {
      requesterId = await control().acceptChangeRequest(client, user, documentId, Number(body.change_request_id), v.id);
    }
    return v;
  });
  if (requesterId && requesterId !== user.id) {
    setImmediate(() => notificationManager.sendNotification({
      userId: requesterId, customTitle: `Tu solicitud de cambio en ${doc.code} fue aceptada`,
      customMessage: `${user.fullname || user.email} empezó la versión ${versionNumber} de «${doc.title}» a partir de tu solicitud.`,
      type: "info", priority: 1, source: "sgd", email: true, push: true, chat: false, ignoreEmailSchedule: true,
      meta: { process_key: `sgd:${doc.id}`, target_path: DOC_PATH(doc.id), cta_label: "Abrir documento" },
      data: { process_key: `sgd:${doc.id}`, target_path: DOC_PATH(doc.id), cta_label: "Abrir documento" },
    }).catch(() => null));
  }
  await notifyPhase({ doc, version, excludeId: user.id, title: `${doc.code} V${versionNumber} en elaboración`,
    message: `${user.fullname || user.email} empezó la versión ${versionNumber} de «${doc.title}»: ${summary}` });
  return getDocument(documentId, user);
}

function requireActor(version, user, field, status, message) {
  if (version[field] !== user.id) throw httpError(403, message);
  if (status && version.status !== status) throw httpError(409, `El documento está ${STATUS_LABEL[version.status]?.toLowerCase() || version.status}; esta acción ya no aplica.`);
}

async function submit(user, versionId, body = {}) {
  const comment = cleanText(body.comment) || null;
  const { doc, version } = await withTx(async (client) => {
    const v = await loadVersion(versionId, client, true);
    if (v.author_id !== user.id) throw httpError(403, "Solo quien elabora el documento puede enviarlo.");
    if (v.status === "borrador") {
      return { doc: await docOf(v.document_id), version: await moveTo(client, v, "revision", { actorId: user.id, eventType: "submitted_review", comment }) };
    }
    if (v.status !== "correccion") throw httpError(409, "El documento no está en elaboración ni en corrección.");
    const { rows: pending } = await client.query("SELECT 1 FROM sgd_observations WHERE version_id = $1 AND resolved_at IS NULL", [v.id]);
    if (pending.length) throw httpError(409, "Marca como atendidas todas las observaciones antes de enviar.");
    return { doc: await docOf(v.document_id), version: await moveTo(client, v, "aprobacion", { actorId: user.id, eventType: "submitted_approval", comment }) };
  });
  const toReview = version.status === "revision";
  await notifyPhase({ doc, version, excludeId: user.id,
    title: toReview ? `${doc.code} listo para revisar` : `${doc.code} corregido, listo para aprobar`,
    message: toReview
      ? `«${doc.title}» V${version.version_number} pasó a revisión. El revisor tiene 48 horas laborables para dejar sus observaciones.`
      : `«${doc.title}» V${version.version_number} fue corregido y pasó a aprobación (48 horas laborables).` });
  return getDocument(doc.id, user);
}

function parseObservations(list) {
  return (Array.isArray(list) ? list : []).map((o) => cleanText(o, 2000)).filter(Boolean).slice(0, 50);
}

async function decide(user, versionId, body, stage) {
  const observations = parseObservations(body.observations);
  const field = stage === "revision" ? "reviewer_id" : "approver_id";
  let started = false;
  const { doc, version } = await withTx(async (client) => {
    const v = await loadVersion(versionId, client, true);
    requireActor(v, user, field, stage, stage === "revision" ? "No eres el revisor de este documento." : "No eres el aprobador de este documento.");
    const d = await docOf(v.document_id);
    if (observations.length) {
      const round = v.round + 1;
      for (const text of observations) {
        await client.query("INSERT INTO sgd_observations (version_id, round, stage, body, author_id) VALUES ($1,$2,$3,$4,$5)", [v.id, round, stage, text, user.id]);
      }
      return { doc: d, version: await moveTo(client, v, "correccion", {
        actorId: user.id, eventType: stage === "revision" ? "reviewed_with_observations" : "approval_with_observations",
        comment: `${observations.length} observación(es)`, set: { round, returned_from: stage } }) };
    }
    if (stage === "revision") {
      return { doc: d, version: await moveTo(client, v, "aprobacion", { actorId: user.id, eventType: "reviewed_ok", comment: "Revisado sin observaciones" }) };
    }
    started = true;
    return { doc: d, version: v };
  });

  if (started) return startSignatures(user, doc, version);

  const withObs = version.status === "correccion";
  await notifyPhase({ doc, version, excludeId: user.id,
    title: withObs ? `${doc.code} devuelto con observaciones` : `${doc.code} revisado, pasa a aprobación`,
    message: withObs
      ? `${user.fullname || user.email} dejó ${observations.length} observación(es) en «${doc.title}». Quien elaboró tiene 24 horas laborables para corregir.`
      : `${user.fullname || user.email} revisó «${doc.title}» sin observaciones. Pasa a aprobación (48 horas laborables).` });
  return getDocument(doc.id, user);
}

const review = (user, versionId, body = {}) => decide(user, versionId, body, "revision");
const approve = (user, versionId, body = {}) => decide(user, versionId, body, "aprobacion");

// ---------- Firmas ----------
const ROLE_LABELS = ["Elaborado por", "Revisado por", "Aprobado por"];
const INTENT = {
  "Elaborado por": "declaro que elaboré este documento y que su contenido es correcto.",
  "Revisado por": "declaro que revisé este documento y que está conforme.",
  "Aprobado por": "apruebo este documento para su uso en el sistema de gestión.",
};

function signerPlan(version) {
  // Un firmante por persona: si alguien cumple dos papeles (elabora y aprueba) firma una vez con ambos.
  const plan = [];
  [[version.author_id, ROLE_LABELS[0]], [version.reviewer_id, ROLE_LABELS[1]], [version.approver_id, ROLE_LABELS[2]]].forEach(([userId, label]) => {
    const found = plan.find((p) => p.user_id === userId);
    if (found) found.labels.push(label); else plan.push({ user_id: userId, labels: [label] });
  });
  return plan.map((p, i) => ({ ...p, sequence_order: i + 1, meaning: p.labels.map((l) => `${l}: ${INTENT[l]}`).join(" ") }));
}

const winAnsi = (text) => String(text ?? "").replace(/[“”]/g, "\"").replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");
const fmtDate = (value) => new Date(value).toLocaleString("es-EC", { timeZone: "America/Guayaquil", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

const EVENT_LABEL = {
  created: "Inicio de la elaboración", submitted_review: "Enviado a revisión", reviewed_ok: "Revisado sin observaciones",
  reviewed_with_observations: "Revisión con observaciones", submitted_approval: "Corregido y enviado a aprobación",
  approval_with_observations: "Aprobación con observaciones", approved: "Aprobado", sent_to_signatures: "Enviado a firmas",
  signature_rejected: "Firma rechazada", signed: "Firmado y vigente", cancelled: "Anulado",
};

async function appendTraceabilityPage(pdfBuffer, { doc, version, events, plan, people, history = [] }) {
  const pdf = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [W, H, M] = [595, 842, 48];
  let page = pdf.addPage([W, H]);
  let y = H - M;
  const line = (text, { font = reg, size = 9, color = rgb(0.15, 0.2, 0.3), gap = 4 } = {}) => {
    const words = winAnsi(text).split(/\s+/);
    let current = "";
    const flush = () => {
      if (y < M + 20) { page = pdf.addPage([W, H]); y = H - M; }
      page.drawText(current, { x: M, y, size, font, color });
      y -= size + gap;
      current = "";
    };
    words.forEach((w) => {
      const next = current ? `${current} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) > W - 2 * M) flush();
      current = current ? `${current} ${w}` : w;
    });
    if (current) flush();
  };
  line("REGISTRO DE ELABORACIÓN, REVISIÓN Y APROBACIÓN", { font: bold, size: 13, color: rgb(0.1, 0.25, 0.55), gap: 8 });
  line(`${doc.code} · ${doc.title} · Versión ${version.version_number}`, { font: bold, size: 10 });
  line(`Cambios de esta versión: ${version.change_summary || "-"}`);
  line("Horas tomadas del servidor de SPI (America/Guayaquil).", { size: 8, color: rgb(0.4, 0.45, 0.5), gap: 10 });
  line("TRAZABILIDAD DE FASES", { font: bold, size: 10, gap: 6 });
  events.forEach((e) => {
    line(`${fmtDate(e.created_at)} · ${EVENT_LABEL[e.event_type] || e.event_type} · ${e.actor_name || "Sistema"}${e.actor_cargo ? ` (${e.actor_cargo})` : ""}${e.comment ? ` · ${e.comment}` : ""}`);
  });
  y -= 8;
  line("CONTROL DE CAMBIOS", { font: bold, size: 10, gap: 6 });
  [...history, { version_number: version.version_number, effective_at: null, change_summary: version.change_summary, author_name: people.get(version.author_id)?.name, approver_name: people.get(version.approver_id)?.name }]
    .forEach((h) => line(`Versión ${h.version_number} · ${h.effective_at ? `vigente desde ${fmtDate(h.effective_at).slice(0, 10)}` : "esta versión"} · ${h.change_summary || "-"} · Elaboró: ${h.author_name || "-"} · Aprobó: ${h.approver_name || "-"}`));
  y -= 8;
  line("INTENCIÓN DE FIRMA", { font: bold, size: 10, gap: 6 });
  plan.forEach((p) => {
    const person = people.get(p.user_id);
    line(`${p.labels.join(" y ")}: ${person?.name || "-"} · ${person?.cargo || "-"}`, { font: bold });
    line(`Al firmar electrónicamente, ${p.labels.map((l) => INTENT[l]).join(" Además, ")}`, { gap: 8 });
  });
  line("Las firmas, con nombre, cargo, fecha y hora de cada firmante, constan en la hoja de validación de FamSign que sigue.", { size: 8, color: rgb(0.4, 0.45, 0.5) });
  return Buffer.from(await pdf.save());
}

async function startSignatures(user, doc, version) {
  const signatureWorkflows = require("../signature-workflows/signatureWorkflows.service");
  const plan = signerPlan(version);
  const people = new Map();
  for (const p of plan) people.set(p.user_id, await userSnapshot(p.user_id));
  const approverSnap = people.get(version.approver_id);
  const { rows: events } = await db.query("SELECT * FROM sgd_version_events WHERE version_id = $1 ORDER BY created_at, id", [version.id]);
  events.push({ created_at: new Date(), event_type: "approved", actor_name: approverSnap?.name, actor_cargo: approverSnap?.cargo, comment: "Aprobado sin observaciones" });

  let pdfBuffer;
  try {
    const { rows: history } = await db.query(
      `SELECT v.version_number, v.effective_at, v.change_summary, CASE WHEN v.imported THEN v.historic_author ELSE ua.fullname END AS author_name, CASE WHEN v.imported THEN v.historic_approver ELSE up.fullname END AS approver_name
         FROM sgd_document_versions v LEFT JOIN users ua ON ua.id = v.author_id LEFT JOIN users up ON up.id = v.approver_id
        WHERE v.document_id = $1 AND v.status IN ('vigente', 'obsoleto') ORDER BY v.version_number`, [doc.id]);
    pdfBuffer = await appendTraceabilityPage(await exportGoogleDocPdf(version.google_doc_id), { doc, version, events, plan, people, history });
  } catch (error) {
    logger.error({ error: error?.message }, "[SGD] No se pudo generar el PDF");
    throw httpError(502, "No se pudo generar el PDF desde Google Docs. Intenta aprobar de nuevo en unos minutos.");
  }

  const result = await signatureWorkflows.createWorkflow({
    payload: {
      sourceModule: SOURCE_MODULE,
      sourceEntity: SOURCE_ENTITY,
      sourceEntityId: version.id,
      documentType: "sgd",
      title: `${doc.code} V${version.version_number} - ${doc.title}`,
      description: version.change_summary || doc.title,
      document: { filename: `${doc.code}_V${version.version_number}.pdf`, pdf_base64: pdfBuffer.toString("base64") },
      signers: plan.map((p) => ({ user_id: p.user_id, sequence_order: p.sequence_order, is_required: true })),
      meta: { sgd_document_id: doc.id, signing_meanings: Object.fromEntries(plan.map((p) => [p.sequence_order, p.meaning])) },
    },
    user,
  });
  const workflowId = result.workflow.id;
  let updated;
  try {
    await signatureWorkflows.sendWorkflow(workflowId, user);
    updated = await withTx(async (client) => {
      const v = await loadVersion(version.id, client, true);
      if (v.status !== "aprobacion") throw httpError(409, "El documento cambió mientras se aprobaba. Recarga la página.");
      await addEvent(client, v.id, { eventType: "approved", from: "aprobacion", to: "aprobacion", actorId: user.id, comment: "Aprobado sin observaciones" });
      return moveTo(client, v, "firmas", { actorId: null, eventType: "sent_to_signatures", comment: `FamSign #${workflowId}`, set: { signature_workflow_id: workflowId, approved_at: new Date() } });
    });
  } catch (error) {
    await signatureWorkflows.cancelWorkflow(workflowId, user).catch(() => null);
    throw error;
  }
  await notifyPhase({ doc, version: updated, excludeId: user.id, title: `${doc.code} aprobado, pasa a firmas`,
    message: `«${doc.title}» V${version.version_number} fue aprobado. Cada participante recibe el aviso de FamSign para firmarlo.` });
  return getDocument(doc.id, user);
}

// Llamado desde signatureWorkflows.service.syncSourceRecord dentro de su transacción. FamSign firma en paralelo y un
// rechazo no lo cierra; para el SGD un rechazo devuelve la versión a corrección y el proceso de firma se cancela.
async function onSignatureWorkflowSynced(client, workflow, currentDocument, signers = []) {
  const status = String(workflow.status || "").toLowerCase();
  const rejected = signers.find((s) => String(s.status).toLowerCase() === "rejected");
  if (!rejected && status !== "completed") return;
  const { rows: [v] } = await client.query("SELECT * FROM sgd_document_versions WHERE id = $1 AND status = 'firmas' FOR UPDATE", [Number(workflow.source_entity_id)]);
  if (!v || Number(v.signature_workflow_id) !== Number(workflow.id)) return;
  const { rows: [doc] } = await client.query("SELECT * FROM sgd_documents WHERE id = $1", [v.document_id]);
  let updated;
  if (!rejected) {
    await client.query("UPDATE sgd_document_versions SET status = 'obsoleto', updated_at = NOW() WHERE document_id = $1 AND status = 'vigente'", [v.document_id]);
    updated = await moveTo(client, v, "vigente", { actorId: null, eventType: "signed", comment: "Firmas completas en FamSign", set: { effective_at: new Date() } });
    await client.query(
      "UPDATE sgd_documents SET current_version_id = $2, review_due_at = (CURRENT_DATE + INTERVAL '3 years')::date, review_notice_level = 0, updated_at = NOW() WHERE id = $1",
      [v.document_id, v.id]);
    setTimeout(() => docOf(v.document_id).then((d) => control().notifyCopiesToWithdraw(d)).catch(() => null), 3000);
    // Quienes elaboraron, revisaron y aprobaron ya firmaron: no se les pide confirmar lectura.
    const audienceIds = (await audienceUserIds(doc, client)).filter((id) => ![v.author_id, v.reviewer_id, v.approver_id].includes(id));
    if (audienceIds.length) {
      await client.query(
        "INSERT INTO sgd_acknowledgements (version_id, user_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING", [v.id, audienceIds]);
    }
    // Después del commit de FamSign (si el PDF no viene aquí se lee de la base).
    setTimeout(() => archiveInDrive(doc, v, currentDocument?.final_pdf_base64)
      .catch((error) => logger.warn({ error: error?.message, versionId: v.id }, "[SGD] No se pudo archivar en Drive")), 3000);
    const previous = v.version_number > 1 ? ` Reemplaza a la versión ${v.version_number - 1}, que queda obsoleta y no debe usarse.` : "";
    setImmediate(() => notifyAudience({ doc, userIds: audienceIds,
      title: `Documento vigente: ${doc.code} V${v.version_number}`,
      message: `«${doc.title}» V${v.version_number} ya está vigente.${previous} Léelo en SPI y confirma con «Leí y entendí».` }).catch(() => null));
  } else {
    const round = v.round + 1;
    await client.query("INSERT INTO sgd_observations (version_id, round, stage, body, author_id) VALUES ($1,$2,'firmas',$3,$4)",
      [v.id, round, `Firma rechazada: ${rejected.rejection_reason || "sin motivo"}`, rejected.user_id || null]);
    updated = await moveTo(client, v, "correccion", { actorId: rejected.user_id || null, eventType: "signature_rejected",
      comment: rejected.rejection_reason || null, set: { round, returned_from: "firmas", signature_workflow_id: null, approved_at: null } });
    if (status !== "completed" && status !== "cancelled") {
      // Tras el COMMIT de FamSign (espera el bloqueo de la fila); lo cancela quien lo creó: el aprobador.
      setImmediate(() => require("../signature-workflows/signatureWorkflows.service")
        .cancelWorkflow(workflow.id, { id: workflow.created_by, role: "sgd" })
        .catch((error) => logger.warn({ error: error?.message, workflowId: workflow.id }, "[SGD] No se pudo cancelar el proceso de firma")));
    }
  }
  setImmediate(() => notifyPhase({ doc, version: updated,
    title: rejected ? `${doc.code}: firma rechazada` : `${doc.code} V${v.version_number} vigente`,
    message: rejected
      ? `${rejected.name_snapshot || "Un firmante"} rechazó la firma de «${doc.title}»: ${rejected.rejection_reason || "sin motivo"}. Quien elaboró debe corregir (24 horas laborables) y volver a enviar a aprobación.`
      : `«${doc.title}» V${v.version_number} quedó firmado y vigente. La versión anterior pasó a obsoleta.` })
    .catch(() => null));
}

async function resolveObservation(user, observationId, body = {}) {
  const documentId = await withTx(async (client) => {
    const { rows: [o] } = await client.query("SELECT * FROM sgd_observations WHERE id = $1 FOR UPDATE", [observationId]);
    if (!o) throw httpError(404, "Observación no encontrada.");
    const v = await loadVersion(o.version_id, client, true);
    requireActor(v, user, "author_id", "correccion", "Solo quien elabora el documento puede atender observaciones.");
    const done = body.resolved !== false;
    await client.query(
      "UPDATE sgd_observations SET resolved_at = $2, resolved_by = $3, resolution_note = $4 WHERE id = $1",
      [o.id, done ? new Date() : null, done ? user.id : null, done ? cleanText(body.note, 2000) || null : null]);
    return v.document_id;
  });
  return getDocument(documentId, user);
}

async function cancel(user, versionId, body = {}) {
  const reason = cleanText(body.reason, 1000);
  if (reason.length < 5) throw httpError(400, "Escribe el motivo de la anulación.");
  const { doc, version } = await withTx(async (client) => {
    const v = await loadVersion(versionId, client, true);
    if (v.author_id !== user.id && !canSeeAll(user)) throw httpError(403, "Solo quien elabora o Calidad puede anular.");
    if (!["borrador", "revision", "correccion", "aprobacion"].includes(v.status)) throw httpError(409, "Esta versión ya no se puede anular.");
    return { doc: await docOf(v.document_id), version: await moveTo(client, v, "anulado", { actorId: user.id, eventType: "cancelled", comment: reason }) };
  });
  if (version.google_doc_id) {
    setImmediate(() => documentFolder(doc, "Anulados").then((f) => moveFile(version.google_doc_id, f.id))
      .catch((error) => logger.warn({ error: error?.message, versionId: version.id }, "[SGD] No se pudo mover el Doc anulado")));
  }
  await notifyPhase({ doc, version, excludeId: user.id, title: `${doc.code} V${version.version_number} anulado`, message: `${user.fullname || user.email} anuló la versión: ${reason}` });
  return getDocument(doc.id, user);
}

// ---------- Carga de documentos existentes ----------
// Sube el historial (V1 .. vigente) de un documento que ya existía fuera de SPI. Cada versión trae su PDF oficial;
// la última queda vigente y las demás obsoletas. Con el Word de la vigente se crea su Google Doc, del que parte la
// siguiente versión; sin Word la siguiente versión empieza del formato POE. No se pide lectura: ya estaba difundido.
const PDF_MIME = "application/pdf";
const WORD_MIMES = new Set(["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/msword"]);
const MAX_IMPORT_VERSIONS = 40;

function parseImportVersions(raw, files = []) {
  let list;
  try { list = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { list = null; }
  if (!Array.isArray(list) || !list.length) throw httpError(400, "Agrega al menos una versión con su PDF.");
  if (list.length > MAX_IMPORT_VERSIONS) throw httpError(400, `Máximo ${MAX_IMPORT_VERSIONS} versiones por carga.`);
  const byField = new Map(files.map((f) => [f.fieldname, f]));
  const today = Date.now() + 24 * 3600 * 1000;
  const versions = list.map((x, i) => {
    const number = Number(x?.version_number);
    if (!Number.isInteger(number) || number < 0) throw httpError(400, `Fila ${i + 1}: el número de versión debe ser un entero.`);
    // Fecha sola = mediodía en Ecuador, para que no se corra al día anterior por la zona horaria.
    const raw = String(x?.effective_at || "");
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00-05:00` : raw);
    if (Number.isNaN(date.getTime()) || date.getTime() > today) throw httpError(400, `Versión ${number}: indica una fecha de vigencia válida (no futura).`);
    const pdf = byField.get(`pdf_${i}`);
    if (!pdf || pdf.mimetype !== PDF_MIME) throw httpError(400, `Versión ${number}: adjunta el PDF oficial.`);
    return {
      number, date, pdf,
      summary: cleanText(x?.change_summary, 2000) || (i === 0 ? "Emisión del documento" : "Actualización del documento"),
      author: cleanText(x?.author_name, 200) || null,
      reviewer: cleanText(x?.reviewer_name, 200) || null,
      approver: cleanText(x?.approver_name, 200) || null,
    };
  }).sort((a, b) => a.number - b.number);
  versions.forEach((v, i) => {
    if (i && v.number === versions[i - 1].number) throw httpError(400, `La versión ${v.number} está repetida.`);
    if (i && v.date < versions[i - 1].date) throw httpError(400, `La versión ${v.number} no puede regir antes que la ${versions[i - 1].number}.`);
  });
  const word = byField.get("word") || null;
  if (word && !WORD_MIMES.has(word.mimetype)) throw httpError(400, "El editable de la versión vigente debe ser un Word (.docx).");
  return { versions, word };
}

async function importDocument(user, body = {}, files = []) {
  // Sube documentos ya vigentes sin pasar por revisión/aprobación: lo controla Calidad (POE CA-01-05).
  if (!control().isQuality(user)) throw httpError(403, "Los documentos existentes los sube Calidad.");
  const title = cleanText(body.title, 300);
  const code = cleanText(body.code, 40).toUpperCase();
  const docType = DOC_TYPES.has(body.doc_type) ? body.doc_type : "procedimiento";
  const area = String(body.area_code || "").toUpperCase();
  if (!title) throw httpError(400, "Escribe el título del documento.");
  if (!code) throw httpError(400, "Indica el código del documento.");
  if (!AREA_CODES.includes(area)) throw httpError(400, "Elige el área del documento.");
  const { rows: dup } = await db.query("SELECT 1 FROM sgd_documents WHERE UPPER(code) = $1", [code]);
  if (dup.length) throw httpError(409, `Ya existe un documento con el código ${code}.`);
  // Llega como multipart: audience_area_ids viene como texto "1,3".
  const audience = await parseAudience({ audience_all: body.audience_all, audience_area_ids: String(body.audience_area_ids || "").split(",") });
  const { versions, word } = parseImportVersions(body.versions, files);
  const issuer = cleanText(body.external_issuer, 200) || null;
  const edition = cleanText(body.external_edition, 100) || null;
  if (docType === "externo" && !issuer) throw httpError(400, "Indica quién emite el documento externo (ARCSA, Roche, ISO…).");
  const meta = { area_code: area, doc_type: docType, code, title };
  const last = versions[versions.length - 1];

  let stored;
  try {
    const { uploadBase64File } = require("../../utils/drive");
    const folder = await documentFolder(meta);
    const obsolete = versions.length > 1 ? await documentFolder(meta, "Obsoletos") : null;
    stored = [];
    for (const v of versions) {
      const file = await uploadBase64File(signedPdfName(meta, v.number), v.pdf.buffer.toString("base64"), PDF_MIME,
        v === last ? folder.id : obsolete.id);
      stored.push(file.id);
    }
    if (word) {
      const { drive } = require("../../config/google");
      const { Readable } = require("stream");
      const { data } = await drive.files.create({
        supportsAllDrives: true, fields: "id",
        requestBody: { name: `${code} V${last.number} - ${title}`, mimeType: "application/vnd.google-apps.document", parents: [folder.id] },
        media: { mimeType: word.mimetype, body: Readable.from(word.buffer) },
      });
      last.googleDocId = data.id;
    }
  } catch (error) {
    if (error?.status) throw error;
    logger.error({ error: error?.message }, "[SGD] No se pudo subir el historial a Drive");
    throw httpError(502, "No se pudieron guardar los archivos en Drive. Intenta de nuevo en unos minutos.");
  }

  const doc = await withTx(async (client) => {
    const { rows: [d] } = await client.query(
      `INSERT INTO sgd_documents (code, title, doc_type, area_code, created_by, audience_all, audience_area_ids,
              review_due_at, retention_years, external_issuer, external_edition)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [code, title, docType, area, user.id, audience.audience_all, audience.audience_area_ids,
        control().reviewDueFrom(last.date), docType === "registro" ? 6 : null, issuer, edition]);
    let currentId = null;
    for (const [i, v] of versions.entries()) {
      const isLast = v === last;
      const { rows: [row] } = await client.query(
        `INSERT INTO sgd_document_versions (document_id, version_number, status, change_summary, author_id, imported, file_drive_id,
                historic_author, historic_reviewer, historic_approver, google_doc_id, google_doc_url, approved_at, effective_at, stage_started_at)
         VALUES ($1,$2,$3,$4,$5,TRUE,$6,$7,$8,$9,$10,$11,$12,$12,NOW()) RETURNING id`,
        [d.id, v.number, isLast ? "vigente" : "obsoleto", v.summary, user.id, stored[i], v.author, v.reviewer, v.approver,
          isLast ? v.googleDocId || null : null, isLast && v.googleDocId ? `https://docs.google.com/document/d/${v.googleDocId}/edit` : null, v.date]);
      const who = [v.author && `Elaboró: ${v.author}`, v.reviewer && `Revisó: ${v.reviewer}`, v.approver && `Aprobó: ${v.approver}`].filter(Boolean).join(" · ");
      await addEvent(client, row.id, { eventType: "imported", to: isLast ? "vigente" : "obsoleto", actorId: user.id,
        comment: `Cargada desde el archivo existente (vigente desde ${v.date.toISOString().slice(0, 10)}).${who ? ` ${who}.` : ""}` });
      if (isLast) currentId = row.id;
    }
    await client.query("UPDATE sgd_documents SET current_version_id = $2 WHERE id = $1", [d.id, currentId]);
    return d;
  });
  return getDocument(doc.id, user);
}

// ---------- Plazos (job) ----------
async function qualityUserIds() {
  const { rows } = await db.query(
    "SELECT id FROM users WHERE active = true AND (LOWER(role) = ANY($1::text[]) OR COALESCE(extra_roles, '{}'::text[]) && $1::text[])", [QUALITY_ROLES]);
  return rows.map((r) => r.id);
}

async function runDeadlines(now = new Date()) {
  const { rows } = await db.query(
    `SELECT v.*, d.code, d.title FROM sgd_document_versions v JOIN sgd_documents d ON d.id = v.document_id
      WHERE v.status IN ('revision', 'correccion', 'aprobacion') AND v.stage_due_at IS NOT NULL
        AND (v.stage_escalated_at IS NULL)`);
  const { businessHoursBetween } = require("../support-tickets/supportTicketBusinessHours");
  let reminded = 0;
  let escalated = 0;
  for (const v of rows) {
    const total = businessHoursBetween(v.stage_started_at, v.stage_due_at);
    const used = total > 0 ? businessHoursBetween(v.stage_started_at, now) / total : 1;
    const doc = { id: v.document_id, code: v.code, title: v.title };
    const responsible = responsibleOf(v);
    const phase = (STATUS_LABEL[v.status] || v.status).toLowerCase();
    if (used >= 1) {
      const { rowCount } = await db.query("UPDATE sgd_document_versions SET stage_escalated_at = NOW(), stage_reminded_at = COALESCE(stage_reminded_at, NOW()) WHERE id = $1 AND stage_escalated_at IS NULL", [v.id]);
      if (!rowCount) continue;
      escalated += 1;
      const extra = [...await qualityUserIds(), ...await bossesOf(responsible)];
      const { rows: [r] } = await db.query("SELECT fullname FROM users WHERE id = $1", [responsible]);
      await notifyPhase({ doc, version: v, extraUserIds: extra, title: `Plazo vencido: ${v.code} ${phase}`,
        message: `«${v.title}» V${v.version_number} lleva más del plazo ${phase}. Responsable: ${r?.fullname || "-"}.` });
    } else if (used >= 0.75 && !v.stage_reminded_at) {
      const { rowCount } = await db.query("UPDATE sgd_document_versions SET stage_reminded_at = NOW() WHERE id = $1 AND stage_reminded_at IS NULL", [v.id]);
      if (!rowCount) continue;
      reminded += 1;
      const version = { ...v, author_id: v.status === "correccion" ? v.author_id : null, reviewer_id: v.status === "revision" ? v.reviewer_id : null, approver_id: v.status === "aprobacion" ? v.approver_id : null };
      await notifyPhase({ doc, version, title: `Plazo por vencer: ${v.code} ${phase}`,
        message: `«${v.title}» V${v.version_number} vence pronto. Ya pasó el 75 % del plazo.` });
    }
  }
  let periodic = {};
  try { periodic = await control().runPeriodic(now); } catch (error) { logger.error({ error: error?.message }, "[SGD] Falló el control periódico"); }
  return { checked: rows.length, reminded, escalated, ...periodic };
}

module.exports = {
  _internal: { httpError, canSeeAll, rolesOf, cleanText, withTx, addEvent, docOf, qualityUserIds, winAnsi, documentFolder, signedPdfName },
  SOURCE_MODULE, SOURCE_ENTITY, STATUS_LABEL, SLA_HOURS, AREA_CODES,
  listDocuments, getDocument, listCandidates, nextCode,
  acknowledge, remindAcknowledgements, masterList, masterListXlsx, signedPdf, audienceUserIds,
  createDocument, importDocument, createNewVersion, submit, review, approve, resolveObservation, cancel,
  onSignatureWorkflowSynced, runDeadlines, signerPlan, responsibleOf, appendTraceabilityPage,
};
