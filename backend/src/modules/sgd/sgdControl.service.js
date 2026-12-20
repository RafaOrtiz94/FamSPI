// SGD - control documental (POE CA-01-05): revisión periódica cada 3 años, datos de registros (F.CA-07),
// copias controladas (F.CA-08), documentos externos, documentos relacionados, solicitudes de cambio,
// lectura del personal nuevo, recordatorio semanal y panel de cumplimiento para Calidad.
const { PDFDocument, StandardFonts, rgb, degrees } = require("pdf-lib");
const db = require("../../config/db");
const logger = require("../../config/logger");
const notificationManager = require("../notifications/notificationManager");
const sgd = require("./sgd.service");

const REVIEW_YEARS = 3;
const ARCHIVE_MODES = new Set(["fisico", "electronico", "ambos"]);
const QUALITY_MANAGERS = new Set(["calidad", "jefe_calidad", "admin", "administrador"]);
const { httpError, canSeeAll, rolesOf, cleanText, withTx, addEvent, docOf, qualityUserIds, winAnsi } = sgd._internal;

const isQuality = (user) => [...rolesOf(user)].some((r) => QUALITY_MANAGERS.has(r));

async function currentVersion(doc, client = db) {
  if (!doc?.current_version_id) return null;
  const { rows: [v] } = await client.query("SELECT * FROM sgd_document_versions WHERE id = $1", [doc.current_version_id]);
  return v || null;
}

// Calidad, o quien elaboró la versión vigente.
async function assertCurator(user, doc) {
  const v = await currentVersion(doc);
  if (!isQuality(user) && v?.author_id !== user.id) throw httpError(403, "Solo Calidad o quien elaboró la versión vigente puede hacerlo.");
  return v;
}

async function notifyUsers({ doc, userIds, title, message, cta = "Abrir documento", type = "info" }) {
  const path = `/dashboard/sgd/${doc.id}`;
  const ids = [...new Set(userIds)].filter(Boolean);
  const results = await Promise.allSettled(ids.map((userId) => notificationManager.sendNotification({
    userId, customTitle: title, customMessage: message, type, priority: type === "task" ? 2 : 1, source: "sgd",
    email: true, push: true, chat: false, ignoreEmailSchedule: true,
    meta: { process_key: `sgd:${doc.id}`, target_path: path, cta_label: cta, email_subject: `SGD ${doc.code}: ${title}` },
    data: { process_key: `sgd:${doc.id}`, target_path: path, cta_label: cta },
  })));
  results.filter((x) => x.status === "rejected").forEach((x) => logger.error({ error: x.reason?.message }, "[SGD] Aviso no enviado"));
}

// ---------- Sello en los PDF (POE 7.3 y 7.8) ----------
async function stampPdf(buffer, { obsolete = false, userName = "", when = new Date() } = {}) {
  const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const date = when.toLocaleString("es-EC", { timeZone: "America/Guayaquil", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const footer = winAnsi(`FAMPROJECT COPIA NO CONTROLADA · Descargada por ${userName || "-"} el ${date} · Verifique la versión vigente en SPI`);
  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    const size = 7;
    const w = font.widthOfTextAtSize(footer, size);
    page.drawText(footer, { x: Math.max(12, (width - w) / 2), y: 10, size, font, color: rgb(0.45, 0.45, 0.45) });
    if (obsolete) {
      const text = "OBSOLETO - NO USAR";
      const s = Math.min(width, height) / 9;
      const tw = bold.widthOfTextAtSize(text, s);
      page.drawText(text, { x: width / 2 - (tw / 2) * 0.7, y: height / 2 - (tw / 2) * 0.7, size: s, font: bold, color: rgb(0.8, 0.1, 0.1), opacity: 0.22, rotate: degrees(45) });
    }
  }
  return Buffer.from(await pdf.save());
}

// ---------- Revisión periódica ----------
const reviewDueFrom = (date) => {
  const d = new Date(date || Date.now());
  d.setFullYear(d.getFullYear() + REVIEW_YEARS);
  return d.toISOString().slice(0, 10);
};

async function markReviewed(user, documentId, body = {}) {
  const doc = await docOf(documentId);
  if (!doc) throw httpError(404, "Documento no encontrado.");
  const v = await assertCurator(user, doc);
  if (!v || v.status !== "vigente") throw httpError(409, "El documento no tiene una versión vigente.");
  const { rows: open } = await db.query(
    "SELECT 1 FROM sgd_document_versions WHERE document_id = $1 AND status IN ('borrador','revision','correccion','aprobacion','firmas')", [doc.id]);
  if (open.length) throw httpError(409, "Ya hay una versión en curso: la revisión se cierra cuando quede vigente.");
  const note = cleanText(body.note, 1000);
  const due = reviewDueFrom();
  await withTx(async (client) => {
    await addEvent(client, v.id, { eventType: "periodic_review", actorId: user.id,
      comment: `Revisión periódica sin cambios.${note ? ` ${note}` : ""} Próxima revisión antes de ${due}.` });
    await client.query("UPDATE sgd_documents SET review_due_at = $2, review_notice_level = 0, updated_at = NOW() WHERE id = $1", [doc.id, due]);
  });
  return sgd.getDocument(doc.id, user);
}

async function runReviewNotices(today = new Date()) {
  const { rows } = await db.query(
    `SELECT d.*, v.author_id, v.version_number, (d.review_due_at - $1::date) AS days_left
       FROM sgd_documents d JOIN sgd_document_versions v ON v.id = d.current_version_id
      WHERE v.status = 'vigente' AND d.review_due_at IS NOT NULL AND d.review_due_at - $1::date <= 60
        AND NOT EXISTS (SELECT 1 FROM sgd_document_versions o WHERE o.document_id = d.id AND o.status IN ('borrador','revision','correccion','aprobacion','firmas'))`,
    [today.toISOString().slice(0, 10)]);
  let sent = 0;
  const quality = rows.length ? await qualityUserIds() : [];
  for (const d of rows) {
    const level = d.days_left < 0 ? 3 : d.days_left <= 15 ? 2 : 1;
    if (level <= d.review_notice_level) continue;
    const { rowCount } = await db.query("UPDATE sgd_documents SET review_notice_level = $2 WHERE id = $1 AND review_notice_level < $2", [d.id, level]);
    if (!rowCount) continue;
    sent += 1;
    const due = new Date(`${String(d.review_due_at instanceof Date ? d.review_due_at.toISOString() : d.review_due_at).slice(0, 10)}T12:00:00-05:00`)
      .toLocaleDateString("es-EC", { timeZone: "America/Guayaquil", dateStyle: "long" });
    await notifyUsers({ doc: d, userIds: [d.author_id, ...quality], type: "task", cta: "Revisar documento",
      title: level === 3 ? `Revisión vencida: ${d.code}` : `Revisión periódica: ${d.code}`,
      message: level === 3
        ? `«${d.title}» V${d.version_number} debía revisarse antes del ${due} (POE CA-01-05: cada ${REVIEW_YEARS} años). Crea una versión nueva o márcalo como revisado sin cambios.`
        : `«${d.title}» V${d.version_number} debe revisarse antes del ${due}. Crea una versión nueva o márcalo como revisado sin cambios.` });
  }
  return sent;
}

// ---------- Lectura del personal nuevo y recordatorio semanal ----------
// Quien entra después de que la versión se registró en SPI y pertenece a la audiencia recibe la lectura.
async function syncNewHireAcks() {
  const { rows } = await db.query(
    `INSERT INTO sgd_acknowledgements (version_id, user_id)
     SELECT v.id, u.id
       FROM sgd_documents d
       JOIN sgd_document_versions v ON v.id = d.current_version_id AND v.status = 'vigente'
       JOIN users u ON u.active = true AND u.created_at > GREATEST(COALESCE(v.effective_at, v.created_at), v.created_at)
      WHERE u.id NOT IN (v.author_id, COALESCE(v.reviewer_id, 0), COALESCE(v.approver_id, 0))
        AND (d.audience_all IS NOT FALSE OR EXISTS (
              SELECT 1 FROM org_position_holders h JOIN org_positions p ON p.id = h.position_id
               WHERE h.user_id = u.id AND p.area_id = ANY(d.audience_area_ids)))
     ON CONFLICT DO NOTHING
     RETURNING user_id`);
  const perUser = rows.reduce((m, r) => m.set(r.user_id, (m.get(r.user_id) || 0) + 1), new Map());
  await Promise.allSettled([...perUser].map(([userId, n]) => notificationManager.sendNotification({
    userId, customTitle: `Tienes ${n} documento${n === 1 ? "" : "s"} del SGD por leer`,
    customMessage: "Son los procedimientos vigentes que aplican a tu área. Léelos en SPI y confirma cada uno con «Leí y entendí».",
    type: "task", priority: 2, source: "sgd", email: true, push: true, chat: false, ignoreEmailSchedule: true,
    meta: { process_key: "sgd:lecturas", target_path: "/dashboard/sgd", cta_label: "Ver documentos" },
    data: { process_key: "sgd:lecturas", target_path: "/dashboard/sgd", cta_label: "Ver documentos" },
  })));
  return rows.length;
}

const isMondayInEcuador = (now) => new Date(now.getTime() - 5 * 3600 * 1000).getUTCDay() === 1;

async function weeklyAckReminder(now = new Date()) {
  if (!isMondayInEcuador(now)) return 0;
  const { rows } = await db.query(
    `UPDATE sgd_acknowledgements a SET reminded_at = NOW()
       FROM sgd_document_versions v
      WHERE v.id = a.version_id AND v.status = 'vigente' AND a.acknowledged_at IS NULL
        AND a.notified_at < NOW() - INTERVAL '3 days' AND (a.reminded_at IS NULL OR a.reminded_at < NOW() - INTERVAL '6 days')
      RETURNING a.user_id`);
  const perUser = rows.reduce((m, r) => m.set(r.user_id, (m.get(r.user_id) || 0) + 1), new Map());
  await Promise.allSettled([...perUser].map(([userId, n]) => notificationManager.sendNotification({
    userId, customTitle: `Recordatorio: ${n} documento${n === 1 ? "" : "s"} del SGD sin confirmar`,
    customMessage: "Tienes documentos vigentes pendientes de lectura. Ábrelos en SPI y confirma con «Leí y entendí».",
    type: "task", priority: 2, source: "sgd", email: true, push: true, chat: false, ignoreEmailSchedule: true,
    meta: { process_key: "sgd:lecturas", target_path: "/dashboard/sgd", cta_label: "Ver documentos" },
    data: { process_key: "sgd:lecturas", target_path: "/dashboard/sgd", cta_label: "Ver documentos" },
  })));
  return perUser.size;
}

async function runPeriodic(now = new Date()) {
  const [reviewNotices, newHireAcks, weeklyReminders] = [await runReviewNotices(now), await syncNewHireAcks(), await weeklyAckReminder(now)];
  return { reviewNotices, newHireAcks, weeklyReminders };
}

// ---------- Datos de registros (F.CA-07) ----------
async function updateRecordInfo(user, documentId, body = {}) {
  const doc = await docOf(documentId);
  if (!doc) throw httpError(404, "Documento no encontrado.");
  if (doc.doc_type !== "registro") throw httpError(409, "Estos datos solo aplican a registros y formatos.");
  await assertCurator(user, doc);
  const mode = body.archive_mode || null;
  if (mode && !ARCHIVE_MODES.has(mode)) throw httpError(400, "Elige si el archivo es físico, electrónico o ambos.");
  const years = body.retention_years === "" || body.retention_years == null ? null : Number(body.retention_years);
  if (years !== null && (!Number.isInteger(years) || years < 0 || years > 100)) throw httpError(400, "El tiempo de retención debe ser un número entero de años.");
  await db.query(
    `UPDATE sgd_documents SET archive_mode = $2, archive_location = $3, retention_years = $4, disposition = $5, updated_at = NOW() WHERE id = $1`,
    [doc.id, mode, cleanText(body.archive_location, 300) || null, years, cleanText(body.disposition, 500) || null]);
  return sgd.getDocument(doc.id, user);
}

// ---------- Documentos relacionados ----------
async function listLinks(documentId) {
  const { rows } = await db.query(
    `SELECT d.id, d.code, d.title, d.doc_type, v.status AS current_status, v.version_number
       FROM sgd_document_links l
       JOIN sgd_documents d ON d.id = CASE WHEN l.document_id = $1 THEN l.related_id ELSE l.document_id END
       LEFT JOIN sgd_document_versions v ON v.id = d.current_version_id
      WHERE $1 IN (l.document_id, l.related_id) ORDER BY d.code`, [documentId]);
  return rows;
}

async function addLink(user, documentId, body = {}) {
  const doc = await sgd.getDocument(documentId, user);
  if (!doc.can_manage) throw httpError(403, "Solo quienes participan en el documento o Calidad pueden relacionarlo.");
  const related = Number(body.related_id);
  if (!related || related === Number(documentId)) throw httpError(400, "Elige otro documento para relacionar.");
  if (!(await docOf(related))) throw httpError(404, "El documento a relacionar no existe.");
  const [a, b] = [Number(documentId), related].sort((x, y) => x - y);
  await db.query("INSERT INTO sgd_document_links (document_id, related_id, created_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [a, b, user.id]);
  return sgd.getDocument(documentId, user);
}

async function removeLink(user, documentId, relatedId) {
  const doc = await sgd.getDocument(documentId, user);
  if (!doc.can_manage) throw httpError(403, "Solo quienes participan en el documento o Calidad pueden quitar la relación.");
  const [a, b] = [Number(documentId), Number(relatedId)].sort((x, y) => x - y);
  await db.query("DELETE FROM sgd_document_links WHERE document_id = $1 AND related_id = $2", [a, b]);
  return sgd.getDocument(documentId, user);
}

// ---------- Copias controladas (F.CA-08) ----------
async function listCopies(documentId) {
  const { rows } = await db.query(
    `SELECT c.*, v.version_number, ud.fullname AS delivered_by_name, uw.fullname AS withdrawn_by_name
       FROM sgd_controlled_copies c JOIN sgd_document_versions v ON v.id = c.version_id
       LEFT JOIN users ud ON ud.id = c.delivered_by LEFT JOIN users uw ON uw.id = c.withdrawn_by
      WHERE c.document_id = $1 ORDER BY c.withdrawn_at NULLS FIRST, c.delivered_at DESC`, [documentId]);
  return rows;
}

async function addCopy(user, documentId, body = {}) {
  if (!isQuality(user)) throw httpError(403, "Las copias controladas las registra Calidad.");
  const doc = await docOf(documentId);
  if (!doc?.current_version_id) throw httpError(409, "El documento no tiene una versión vigente.");
  const recipient = cleanText(body.recipient, 200);
  if (!recipient) throw httpError(400, "Indica a quién se entrega la copia.");
  await db.query("INSERT INTO sgd_controlled_copies (document_id, version_id, recipient, reason, delivered_by) VALUES ($1,$2,$3,$4,$5)",
    [doc.id, doc.current_version_id, recipient, cleanText(body.reason, 500) || null, user.id]);
  return sgd.getDocument(doc.id, user);
}

async function withdrawCopy(user, copyId, body = {}) {
  if (!isQuality(user)) throw httpError(403, "Las copias controladas las retira Calidad.");
  const { rows: [c] } = await db.query(
    "UPDATE sgd_controlled_copies SET withdrawn_at = NOW(), withdrawn_by = $2, withdrawal_note = $3 WHERE id = $1 AND withdrawn_at IS NULL RETURNING document_id",
    [copyId, user.id, cleanText(body.note, 500) || null]);
  if (!c) throw httpError(409, "La copia no existe o ya fue retirada.");
  return sgd.getDocument(c.document_id, user);
}

// Al quedar vigente una versión nueva, Calidad debe retirar las copias físicas de las anteriores.
async function notifyCopiesToWithdraw(doc) {
  const { rows } = await db.query(
    `SELECT c.recipient, v.version_number FROM sgd_controlled_copies c JOIN sgd_document_versions v ON v.id = c.version_id
      WHERE c.document_id = $1 AND c.withdrawn_at IS NULL AND c.version_id <> $2`, [doc.id, doc.current_version_id]);
  if (!rows.length) return 0;
  await notifyUsers({ doc, userIds: await qualityUserIds(), type: "task", cta: "Retirar copias",
    title: `Retirar ${rows.length} copia${rows.length === 1 ? "" : "s"} de ${doc.code}`,
    message: `Hay una versión nueva vigente. Retira las copias controladas anteriores: ${rows.map((r) => `${r.recipient} (V${r.version_number})`).join(", ")}.` });
  return rows.length;
}

// ---------- Solicitudes de cambio ----------
async function listChangeRequests(documentId, user, manager) {
  const { rows } = await db.query(
    `SELECT r.*, u.fullname AS requested_by_name, x.fullname AS resolved_by_name, v.version_number AS version_number
       FROM sgd_change_requests r JOIN users u ON u.id = r.requested_by LEFT JOIN users x ON x.id = r.resolved_by
       LEFT JOIN sgd_document_versions v ON v.id = r.version_id
      WHERE r.document_id = $1 AND ($2 OR r.requested_by = $3)
      ORDER BY (r.status = 'abierta') DESC, r.created_at DESC`, [documentId, manager, user.id]);
  return rows;
}

async function createChangeRequest(user, documentId, body = {}) {
  const doc = await sgd.getDocument(documentId, user); // valida que pueda verlo
  if (!doc.current_version_id) throw httpError(409, "Solo se pide un cambio sobre un documento vigente.");
  if (doc.doc_type === "externo") throw httpError(409, "Los documentos externos se actualizan subiendo la nueva edición.");
  const reason = cleanText(body.reason, 2000);
  if (reason.length < 10) throw httpError(400, "Explica el cambio que propones (al menos 10 caracteres).");
  await db.query("INSERT INTO sgd_change_requests (document_id, requested_by, reason) VALUES ($1,$2,$3)", [doc.id, user.id, reason]);
  const v = await currentVersion(doc);
  await notifyUsers({ doc, userIds: [v?.author_id, ...await qualityUserIds()].filter((id) => id !== user.id), type: "task", cta: "Ver solicitud",
    title: `Solicitud de cambio: ${doc.code}`, message: `${user.fullname || user.email} propone un cambio en «${doc.title}»: ${reason}` });
  return sgd.getDocument(doc.id, user);
}

async function resolveChangeRequest(user, requestId, body = {}) {
  const { rows: [r] } = await db.query("SELECT * FROM sgd_change_requests WHERE id = $1", [requestId]);
  if (!r) throw httpError(404, "Solicitud no encontrada.");
  if (r.status !== "abierta") throw httpError(409, "Esta solicitud ya fue resuelta.");
  const doc = await docOf(r.document_id);
  await assertCurator(user, doc);
  const note = cleanText(body.note, 1000);
  if (body.decision !== "rechazada") throw httpError(400, "Para aceptarla crea la versión nueva desde la solicitud.");
  if (note.length < 5) throw httpError(400, "Explica por qué no se hará el cambio.");
  await db.query("UPDATE sgd_change_requests SET status = 'rechazada', resolved_by = $2, resolved_at = NOW(), resolution_note = $3 WHERE id = $1", [r.id, user.id, note]);
  await notifyUsers({ doc, userIds: [r.requested_by], title: `Solicitud de cambio no aceptada: ${doc.code}`,
    message: `${user.fullname || user.email} no aceptó tu propuesta para «${doc.title}»: ${note}` });
  return sgd.getDocument(doc.id, user);
}

// Llamado por createNewVersion dentro de su transacción cuando la versión nace de una solicitud.
async function acceptChangeRequest(client, user, documentId, requestId, versionId) {
  const { rows: [r] } = await client.query(
    `UPDATE sgd_change_requests SET status = 'aceptada', resolved_by = $3, resolved_at = NOW(), version_id = $4,
            resolution_note = 'Se crea una versión nueva'
      WHERE id = $1 AND document_id = $2 AND status = 'abierta' RETURNING requested_by`, [requestId, documentId, user.id, versionId]);
  return r?.requested_by || null;
}

// ---------- Documentos externos: nueva edición ----------
async function addExternalEdition(user, documentId, body = {}, file = null) {
  if (!isQuality(user)) throw httpError(403, "Los documentos externos los actualiza Calidad.");
  const doc = await docOf(documentId);
  if (!doc) throw httpError(404, "Documento no encontrado.");
  if (doc.doc_type !== "externo") throw httpError(409, "Solo los documentos externos se actualizan subiendo una edición.");
  if (!file || file.mimetype !== "application/pdf") throw httpError(400, "Adjunta el PDF de la nueva edición.");
  const edition = cleanText(body.external_edition, 100);
  if (!edition) throw httpError(400, "Indica la edición o versión del emisor.");
  const raw = String(body.effective_at || "");
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00-05:00` : raw);
  if (Number.isNaN(date.getTime()) || date.getTime() > Date.now() + 86400000) throw httpError(400, "Indica una fecha de vigencia válida (no futura).");
  const current = await currentVersion(doc);
  const number = (current?.version_number || 0) + 1;
  const { uploadBase64File } = require("../../utils/drive");
  let fileId;
  try {
    const folder = await sgd._internal.documentFolder(doc);
    fileId = (await uploadBase64File(sgd._internal.signedPdfName(doc, number), file.buffer.toString("base64"), "application/pdf", folder.id)).id;
  } catch (error) {
    logger.error({ error: error?.message }, "[SGD] No se pudo subir la edición externa");
    throw httpError(502, "No se pudo guardar el archivo en Drive. Intenta de nuevo en unos minutos.");
  }
  await withTx(async (client) => {
    await client.query("UPDATE sgd_document_versions SET status = 'obsoleto', updated_at = NOW() WHERE document_id = $1 AND status = 'vigente'", [doc.id]);
    const { rows: [v] } = await client.query(
      `INSERT INTO sgd_document_versions (document_id, version_number, status, change_summary, author_id, imported, file_drive_id,
              historic_author, approved_at, effective_at)
       VALUES ($1,$2,'vigente',$3,$4,TRUE,$5,$6,$7,$7) RETURNING id`,
      [doc.id, number, cleanText(body.change_summary, 2000) || `Edición ${edition}`, user.id, fileId, doc.external_issuer || null, date]);
    await addEvent(client, v.id, { eventType: "external_edition", to: "vigente", actorId: user.id, comment: `Nueva edición del emisor: ${edition}.` });
    await client.query(
      "UPDATE sgd_documents SET current_version_id = $2, external_edition = $3, review_due_at = $4, review_notice_level = 0, updated_at = NOW() WHERE id = $1",
      [doc.id, v.id, edition, reviewDueFrom()]);
  });
  setImmediate(() => docOf(doc.id).then(notifyCopiesToWithdraw).catch(() => null));
  return sgd.getDocument(doc.id, user);
}

// ---------- Panel de cumplimiento (Calidad) ----------
async function compliance(user) {
  if (!canSeeAll(user)) throw httpError(403, "El panel de cumplimiento es para Calidad y Gerencia.");
  const [byArea, reviews, overdue, oldest, requests, copies] = await Promise.all([
    db.query(
      `SELECT COALESCE(ar.name_es, ar.name, 'Fuera del organigrama') AS area, COUNT(*)::int AS total,
              COUNT(a.acknowledged_at)::int AS done
         FROM sgd_acknowledgements a
         JOIN sgd_document_versions v ON v.id = a.version_id AND v.status = 'vigente'
         LEFT JOIN LATERAL (
           SELECT oa.name, oa.name_es, oa.sort FROM org_position_holders h JOIN org_positions p ON p.id = h.position_id
             JOIN org_areas oa ON oa.id = p.area_id WHERE h.user_id = a.user_id ORDER BY oa.sort LIMIT 1) ar ON TRUE
        GROUP BY 1, ar.sort ORDER BY ar.sort NULLS LAST`),
    db.query(
      `SELECT d.id, d.code, d.title, d.review_due_at, (d.review_due_at - CURRENT_DATE) AS days_left
         FROM sgd_documents d JOIN sgd_document_versions v ON v.id = d.current_version_id AND v.status = 'vigente'
        WHERE d.review_due_at IS NOT NULL AND d.review_due_at <= CURRENT_DATE + 90 ORDER BY d.review_due_at LIMIT 50`),
    db.query(
      `SELECT d.id, d.code, d.title, v.version_number, v.status, v.stage_due_at
         FROM sgd_document_versions v JOIN sgd_documents d ON d.id = v.document_id
        WHERE v.status IN ('revision','correccion','aprobacion') AND v.stage_due_at < NOW() ORDER BY v.stage_due_at LIMIT 50`),
    db.query(
      `SELECT d.id, d.code, d.title, u.fullname, a.notified_at
         FROM sgd_acknowledgements a JOIN sgd_document_versions v ON v.id = a.version_id AND v.status = 'vigente'
         JOIN sgd_documents d ON d.id = v.document_id JOIN users u ON u.id = a.user_id
        WHERE a.acknowledged_at IS NULL ORDER BY a.notified_at LIMIT 15`),
    db.query(
      `SELECT r.id, r.created_at, d.id AS document_id, d.code, d.title, u.fullname AS requested_by_name
         FROM sgd_change_requests r JOIN sgd_documents d ON d.id = r.document_id JOIN users u ON u.id = r.requested_by
        WHERE r.status = 'abierta' ORDER BY r.created_at LIMIT 50`),
    db.query(
      `SELECT c.id, c.recipient, v.version_number, d.id AS document_id, d.code, d.title
         FROM sgd_controlled_copies c JOIN sgd_documents d ON d.id = c.document_id JOIN sgd_document_versions v ON v.id = c.version_id
        WHERE c.withdrawn_at IS NULL AND c.version_id <> d.current_version_id ORDER BY d.code LIMIT 50`),
  ]);
  return { by_area: byArea.rows, reviews: reviews.rows, overdue_stages: overdue.rows, oldest_pending: oldest.rows,
    open_requests: requests.rows, copies_to_withdraw: copies.rows };
}

module.exports = {
  REVIEW_YEARS, isQuality, stampPdf, reviewDueFrom, markReviewed, runReviewNotices, syncNewHireAcks, weeklyAckReminder, runPeriodic,
  updateRecordInfo, listLinks, addLink, removeLink, listCopies, addCopy, withdrawCopy, notifyCopiesToWithdraw,
  listChangeRequests, createChangeRequest, resolveChangeRequest, acceptChangeRequest, addExternalEdition, compliance,
};
