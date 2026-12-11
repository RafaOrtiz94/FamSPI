// Bandeja de facturas de viaticos obtenidas sin carga manual por viatico:
//  - Correo de facturas: el colaborador da al proveedor el correo de facturas; un job lee el buzon (solo lectura),
//    toma los XML del SRI adjuntos, identifica al colaborador por la cedula del comprador y asigna la factura.
//  - TXT del mes: el colaborador sube un solo TXT de "comprobantes recibidos" y cada factura se reparte sola.
// Toda factura entra a la bandeja y se asigna a la salida operacional cuya fecha la contiene. Si no hay salida
// que coincida queda pendiente; el colaborador la asigna o la descarta. La carga final reutiliza
// uploadSriXmlInvoice / uploadSriTxtInvoices (mismas validaciones que la carga manual).

const db = require("../../config/db");
const logger = require("../../config/logger");
const viaticos = require("./viaticos.service");

const SOURCES = { MAIL: "correo", TXT: "txt" };
const MAILBOXES = () => String(process.env.VIATICOS_INVOICE_MAILBOXES || "")
  .split(",").map((m) => m.trim().toLowerCase()).filter(Boolean);
const MAIL_LOOKBACK_DAYS = () => Math.max(1, Number(process.env.VIATICOS_INVOICE_MAIL_LOOKBACK_DAYS || 45));
const MAIL_MAX_MESSAGES = () => Math.max(1, Number(process.env.VIATICOS_INVOICE_MAIL_MAX_MESSAGES || 200));

const httpError = (status, message) => Object.assign(new Error(message), { status });

let schemaReady = null;
function ensureInboxSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await db.query(`
        CREATE TABLE IF NOT EXISTS travel_allowance_invoice_inbox (
          id BIGSERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          access_key TEXT NOT NULL UNIQUE,
          source TEXT NOT NULL,
          kind TEXT NOT NULL,
          payload TEXT NOT NULL,
          buyer_id TEXT,
          supplier_ruc TEXT,
          supplier_name TEXT,
          issue_date DATE,
          total NUMERIC(12,2),
          mailbox TEXT,
          message_id TEXT,
          status TEXT NOT NULL DEFAULT 'pendiente',
          allowance_id BIGINT REFERENCES travel_allowances(id) ON DELETE SET NULL,
          note TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await db.query(`CREATE INDEX IF NOT EXISTS idx_invoice_inbox_user_status ON travel_allowance_invoice_inbox(user_id, status)`);
      await db.query(`
        CREATE TABLE IF NOT EXISTS travel_allowance_mail_messages (
          mailbox TEXT NOT NULL,
          message_id TEXT NOT NULL,
          xml_count INTEGER NOT NULL DEFAULT 0,
          processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (mailbox, message_id)
        )`);
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

// ── Utilidades puras ─────────────────────────────────────────────────────────

// La factura puede salir a la cedula (10) o al RUC de persona natural (cedula + 001).
function normalizeBuyerCedula(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 13 && digits.endsWith("001")) return digits.slice(0, 10);
  return digits;
}

const toIsoDate = (value) => {
  const text = String(value || "").trim();
  const ec = text.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (ec) return `${ec[3]}-${ec[2]}-${ec[1]}`;
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
};

const toEcuadorTimestamp = (value) => {
  const text = String(value || "").trim();
  const local = text.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (local) {
    const [, day, month, year, hour = "00", minute = "00", second = "00"] = local;
    return `${year}-${month}-${day}T${hour}:${minute}:${second}-05:00`;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

function authorizationTimestampFromItem(item) {
  if (item?.authorization_date) return toEcuadorTimestamp(item.authorization_date);
  if (item?.kind === "xml") {
    try {
      const { parsed } = viaticos.parseSriInvoiceXml(item.payload);
      return toEcuadorTimestamp(parsed.authorization_date);
    } catch (_error) {
      return null;
    }
  }
  const [header = "", row = ""] = String(item?.payload || "").split(/\r?\n/);
  if (!header || !row) return null;
  const headerIndex = new Map(header.split("\t").map(viaticos.normalizeSriTxtHeader).map((name, index) => [name, index]));
  const value = viaticos.readSriTxtColumn(row.split("\t"), headerIndex, ["FECHA_AUTORIZACION", "FECHA AUTORIZACION"], 6);
  return toEcuadorTimestamp(value);
}

// Adjuntos .xml de un mensaje de Gmail (recorre las partes anidadas).
function collectXmlAttachments(payload, found = []) {
  if (!payload) return found;
  const name = String(payload.filename || "");
  if (/\.xml$/i.test(name) && (payload.body?.attachmentId || payload.body?.data)) {
    found.push({ filename: name, attachmentId: payload.body.attachmentId || null, data: payload.body.data || null });
  }
  (payload.parts || []).forEach((part) => collectXmlAttachments(part, found));
  return found;
}

const decodeBase64Url = (data) => Buffer.from(String(data || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

// ── Identificacion y asignacion ──────────────────────────────────────────────

async function findUserByBuyer(buyerId) {
  const cedula = normalizeBuyerCedula(buyerId);
  if (cedula.length !== 10) return null;
  const { rows } = await db.query(
    `SELECT u.id, u.email, u.role
       FROM collaborator_profiles cp
       JOIN users u ON u.id = cp.user_id
      WHERE regexp_replace(COALESCE(cp.profile->'personal'->>'cedula', ''), '\\D', '', 'g') = $1
        AND COALESCE(u.active, TRUE)
      LIMIT 2`,
    [cedula]
  );
  return rows.length === 1 ? rows[0] : null; // cedula repetida: no se adivina
}

// Viatico editable de una salida operacional cuya fecha contiene la factura.
async function findAllowanceForInvoice({ userId, issueDate, authorizationDate }) {
  if (!userId || !issueDate) return { allowanceId: null, ambiguous: false };
  const { rows } = await db.query(
    `SELECT ta.id, ae.start_time, ae.return_time
       FROM travel_allowances ta
       JOIN attendance_exceptions ae ON ae.id = ta.source_id
      WHERE ta.source_type = 'operational_exit'
        AND ta.requester_user_id = $1
        AND LOWER(COALESCE(ae.operational_category, '')) <> 'teletrabajo'
        AND ta.classification_completed
        AND COALESCE(ta.status, 'pending') = 'pending'
        AND COALESCE(ta.workflow_status, 'borrador') IN ('borrador', 'observado', 'enviado_por_completar', '')
        AND COALESCE(ta.processing_state, 'sin_procesar') NOT IN ('anulado', 'liquidado_total')
        AND NOT COALESCE(ta.annulled_manually, FALSE)
        AND $2::date BETWEEN (ae.start_time AT TIME ZONE 'America/Guayaquil')::date
                         AND COALESCE((ae.return_time AT TIME ZONE 'America/Guayaquil')::date,
                                      (ae.start_time AT TIME ZONE 'America/Guayaquil')::date)
      ORDER BY ae.start_time
      `,
    [userId, issueDate]
  );
  if (rows.length === 1) return { allowanceId: rows[0].id, ambiguous: false };
  if (!rows.length) return { allowanceId: null, ambiguous: false };

  const authorizationMs = authorizationDate ? new Date(authorizationDate).getTime() : Number.NaN;
  if (Number.isFinite(authorizationMs)) {
    const graceMs = 15 * 60 * 1000;
    const matching = rows.filter((row) => {
      const startMs = new Date(row.start_time).getTime();
      const endMs = new Date(row.return_time || row.start_time).getTime();
      return authorizationMs >= startMs - graceMs && authorizationMs <= endMs + graceMs;
    });
    if (matching.length === 1) return { allowanceId: matching[0].id, ambiguous: false };
  }

  return { allowanceId: null, ambiguous: true };
}

// Hubo salida operacional (no anulada) ese dia, cerrada con viatico o aun en curso (sin regreso: cubre hasta hoy).
async function hasOperationalExitOnDate({ userId, issueDate }) {
  const { rows } = await db.query(
    `SELECT EXISTS (
       SELECT 1
         FROM attendance_exceptions ae
         LEFT JOIN travel_allowances ta ON ta.source_type = 'operational_exit' AND ta.source_id = ae.id
        WHERE ae.user_id = $1
          AND LOWER(COALESCE(ae.operational_category, '')) <> 'teletrabajo'
          AND (ta.id IS NOT NULL OR ae.return_time IS NULL)
          AND NOT COALESCE(ta.annulled_manually, FALSE)
          AND $2::date BETWEEN (ae.start_time AT TIME ZONE 'America/Guayaquil')::date
                           AND COALESCE((ae.return_time AT TIME ZONE 'America/Guayaquil')::date,
                                        (NOW() AT TIME ZONE 'America/Guayaquil')::date)
     ) AS found`,
    [userId, issueDate]
  );
  return Boolean(rows[0]?.found);
}

const AUTO_DISCARD_NOTE = "Descartada automaticamente: sin salida operacional en la fecha de la factura";
const todayEcuador = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

async function setItem(id, fields) {
  const keys = Object.keys(fields);
  await db.query(
    `UPDATE travel_allowance_invoice_inbox SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")}, updated_at = NOW() WHERE id = $1`,
    [id, ...keys.map((k) => fields[k])]
  );
}

// Carga la factura en el viatico. allowanceId opcional (asignacion manual); si no, se busca por fecha.
async function assignItem(item, { allowanceId = null } = {}) {
  if (!item.user_id) return { status: "sin_colaborador" };
  const { rows: [owner] } = await db.query(`SELECT id, email, role FROM users WHERE id = $1`, [item.user_id]);
  if (!owner) return { status: "sin_colaborador" };
  const issueDate = item.issue_date instanceof Date ? viaticos.toIsoDateOnly(item.issue_date) : toIsoDate(item.issue_date);
  const resolution = allowanceId
    ? { allowanceId, ambiguous: false }
    : await findAllowanceForInvoice({ userId: owner.id, issueDate, authorizationDate: authorizationTimestampFromItem(item) });
  const targetId = resolution.allowanceId;
  if (!targetId) {
    if (resolution.ambiguous) {
      const note = "La fecha coincide con varias salidas y la hora de autorizacion no permite elegir una con certeza";
      await setItem(item.id, { status: "pendiente", allowance_id: null, note });
      return { status: "pendiente", error: note };
    }
    // Sin ninguna salida ese dia (y el dia ya paso): no es gasto de viaje, se descarta sola.
    // retryPending la vuelve a revisar por si la salida se registra despues.
    if (issueDate && issueDate < todayEcuador() && !(await hasOperationalExitOnDate({ userId: owner.id, issueDate }))) {
      await setItem(item.id, { status: "descartada", allowance_id: null, note: AUTO_DISCARD_NOTE });
      return { status: "descartada" };
    }
    await setItem(item.id, {
      status: "pendiente",
      note: "Hay salida en esa fecha, pero su viatico no admite facturas (sin valor por km vigente, enviado o pagado)",
    });
    return { status: "pendiente" };
  }

  const { rows: loaded } = await db.query(`SELECT allowance_id FROM travel_allowance_invoices WHERE access_key = $1 LIMIT 1`, [item.access_key]);
  if (loaded[0]) {
    await setItem(item.id, { status: "asignada", allowance_id: loaded[0].allowance_id, note: "Ya estaba cargada" });
    return { status: "asignada", allowanceId: loaded[0].allowance_id, already: true };
  }

  const actorUser = { id: owner.id, email: owner.email, role: owner.role };
  try {
    if (item.kind === "xml") {
      await viaticos.uploadSriXmlInvoice({ allowanceId: targetId, actorUser, xmlText: item.payload });
      await viaticos.recalculateAllowanceTotals(targetId);
    } else {
      const result = await viaticos.uploadSriTxtInvoices({ allowanceId: targetId, actorUser, txtContent: item.payload, viaWizard: true });
      if (!result.loaded) {
        const reason = result.skipped ? "La fecha de la factura no corresponde a esa salida" : (result.errors?.[0]?.reason || "No se pudo cargar");
        await setItem(item.id, { status: "pendiente", note: reason });
        return { status: "pendiente", error: reason };
      }
    }
  } catch (error) {
    await setItem(item.id, { status: "pendiente", note: String(error.message || error).slice(0, 300) });
    return { status: "pendiente", error: error.message };
  }
  await setItem(item.id, { status: "asignada", allowance_id: targetId, note: null });
  return { status: "asignada", allowanceId: targetId };
}

// Guarda en la bandeja (sin duplicar por clave de acceso) e intenta asignarla.
async function ingest(entry) {
  await ensureInboxSchema();
  const { rows } = await db.query(
    `INSERT INTO travel_allowance_invoice_inbox
       (user_id, access_key, source, kind, payload, buyer_id, supplier_ruc, supplier_name, issue_date, total, mailbox, message_id, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10,$11,$12,$13)
     ON CONFLICT (access_key) DO NOTHING
     RETURNING *`,
    [
      entry.userId || null, entry.accessKey, entry.source, entry.kind, entry.payload, entry.buyerId || null,
      entry.supplierRuc || null, entry.supplierName || null, entry.issueDate || null, entry.total || 0,
      entry.mailbox || null, entry.messageId || null, entry.userId ? "pendiente" : "sin_colaborador",
    ]
  );
  if (!rows[0]) return { status: "duplicada" };
  if (!entry.userId) return { status: "sin_colaborador" };
  return assignItem(rows[0]);
}

// ── Fuente: XML (correo) ─────────────────────────────────────────────────────

async function ingestXml({ xmlText, source = SOURCES.MAIL, mailbox = null, messageId = null }) {
  const { parsed } = viaticos.parseSriInvoiceXml(xmlText);
  const accessKey = String(parsed.access_key || "").trim();
  if (!/^\d{49}$/.test(accessKey)) return { status: "ignorada", reason: "sin clave de acceso valida" };
  if (String(parsed.receipt_type || "") !== "01") return { status: "ignorada", reason: "no es factura" };
  const owner = await findUserByBuyer(parsed.buyer_id);
  return ingest({
    userId: owner?.id || null,
    accessKey,
    source,
    kind: "xml",
    payload: String(xmlText),
    buyerId: parsed.buyer_id,
    supplierRuc: parsed.supplier_ruc,
    supplierName: parsed.supplier_name,
    issueDate: toIsoDate(parsed.issue_date),
    total: Number(parsed.total) || 0,
    mailbox,
    messageId,
  });
}

// ── Fuente: TXT del mes ──────────────────────────────────────────────────────

async function ingestMonthTxt({ txtContent, actorUser }) {
  await ensureInboxSchema();
  const lines = String(txtContent || "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw httpError(400, "El archivo TXT no contiene facturas");
  const header = lines[0];
  const headerIndex = new Map(header.split("\t").map(viaticos.normalizeSriTxtHeader).map((h, i) => [h, i]));
  const col = (cols, aliases, fallback) => viaticos.readSriTxtColumn(cols, headerIndex, aliases, fallback);
  const summary = { total: 0, asignadas: 0, pendientes: 0, descartadas: 0, duplicadas: 0, ignoradas: 0, por_viatico: {} };

  for (const line of lines.slice(1)) {
    const cols = line.split("\t");
    if (cols.length < 11) continue;
    const accessKey = col(cols, ["CLAVE_ACCESO", "CLAVE ACCESO"], 4);
    const receiptType = col(cols, ["TIPO_COMPROBANTE", "TIPO COMPROBANTE"], 2);
    summary.total += 1;
    // El TXT trae el tipo como texto ("Factura") o codigo ("01").
    if (!/^\d{49}$/.test(accessKey) || (receiptType && !/^(01|factura)/i.test(receiptType.trim()))) { summary.ignoradas += 1; continue; }
    const result = await ingest({
      userId: actorUser.id, // el TXT lo descarga el colaborador desde su propio SRI en linea
      accessKey,
      source: SOURCES.TXT,
      kind: "txt",
      payload: `${header}\n${line}`,
      buyerId: col(cols, ["IDENTIFICACION_RECEPTOR", "IDENTIFICACION RECEPTOR"], 8),
      supplierRuc: col(cols, ["RUC_EMISOR", "RUC EMISOR"], 0),
      supplierName: col(cols, ["RAZON_SOCIAL_EMISOR", "RAZON SOCIAL EMISOR"], 1),
      issueDate: toIsoDate(col(cols, ["FECHA_EMISION", "FECHA EMISION"], 7)),
      total: parseFloat(String(col(cols, ["IMPORTE_TOTAL", "TOTAL", "IMPORTE TOTAL"], 11)).replace(",", ".")) || 0,
    });
    if (result.status === "asignada") {
      summary.asignadas += 1;
      summary.por_viatico[result.allowanceId] = (summary.por_viatico[result.allowanceId] || 0) + 1;
    } else if (result.status === "duplicada") summary.duplicadas += 1;
    else if (result.status === "descartada") summary.descartadas += 1;
    else summary.pendientes += 1;
  }
  return summary;
}

// ── Consulta y acciones del colaborador ──────────────────────────────────────

// Reintenta las pendientes: una salida pudo cerrarse o valorarse despues de que llego la factura.
async function retryPending({ userId = null } = {}) {
  await ensureInboxSchema();
  // Sin colaborador: la cedula pudo registrarse (o corregirse) en el perfil despues de que llego la factura.
  if (userId === null) {
    const { rows: orphans } = await db.query(
      `SELECT id, buyer_id FROM travel_allowance_invoice_inbox WHERE status = 'sin_colaborador' ORDER BY id LIMIT 500`
    );
    for (const orphan of orphans) {
      const owner = await findUserByBuyer(orphan.buyer_id);
      if (owner) await setItem(orphan.id, { user_id: owner.id, status: "pendiente" });
    }
  }
  const { rows } = await db.query(
    `SELECT * FROM travel_allowance_invoice_inbox
      WHERE ($1::int IS NULL OR user_id = $1)
        AND (status = 'pendiente'
             OR (status = 'descartada' AND note = $2 AND issue_date >= CURRENT_DATE - 60))
      ORDER BY id LIMIT 500`,
    [userId, AUTO_DISCARD_NOTE]
  );
  let assigned = 0;
  for (const item of rows) {
    if ((await assignItem(item)).status === "asignada") assigned += 1;
  }
  return assigned;
}

async function listInbox({ actorUser, status = null }) {
  await ensureInboxSchema();
  await retryPending({ userId: actorUser.id });
  const { rows } = await db.query(
    `SELECT i.id, i.access_key, i.source, i.supplier_name, i.supplier_ruc, i.issue_date, i.total, i.status, i.allowance_id, i.note, i.created_at
       FROM travel_allowance_invoice_inbox i
      WHERE i.user_id = $1 AND ($2::text IS NULL OR i.status = $2)
      ORDER BY i.issue_date DESC NULLS LAST, i.id DESC
      LIMIT 300`,
    [actorUser.id, status]
  );
  return { items: rows, mailboxes: MAILBOXES() };
}

async function getOwnItem(id, actorUser) {
  await ensureInboxSchema();
  const { rows } = await db.query(`SELECT * FROM travel_allowance_invoice_inbox WHERE id = $1`, [Number(id)]);
  const item = rows[0];
  if (!item) throw httpError(404, "Factura no encontrada en la bandeja");
  if (Number(item.user_id) !== Number(actorUser.id)) throw httpError(403, "La factura no es tuya");
  return item;
}

async function assignManually({ id, allowanceId, actorUser }) {
  const item = await getOwnItem(id, actorUser);
  if (item.status === "asignada") throw httpError(409, "La factura ya esta asignada");
  const allowance = await viaticos.getAllowanceById(Number(allowanceId));
  if (!allowance || Number(allowance.requester_user_id) !== Number(actorUser.id)) throw httpError(404, "Viatico no encontrado");
  const result = await assignItem(item, { allowanceId: allowance.id });
  if (result.status !== "asignada") throw httpError(400, result.error || "No se pudo asignar la factura");
  return result;
}

async function discard({ id, actorUser }) {
  const item = await getOwnItem(id, actorUser);
  if (item.status === "asignada") throw httpError(409, "La factura ya esta cargada en un viatico");
  await setItem(item.id, { status: "descartada", note: "Descartada por el colaborador" });
  return { status: "descartada" };
}

// ── Lectura de los buzones de facturas (job y boton manual) ──────────────────

// Ultima lectura correcta por buzon (en memoria): las siguientes solo piden a Gmail lo nuevo. Tras un reinicio
// se vuelve a mirar la ventana completa y la tabla de mensajes leidos evita reprocesar.
const lastMailboxSync = new Map();
const OVERLAP_SECONDS = 3600;

async function listNewMessageIds(gmail, mailbox) {
  const since = lastMailboxSync.get(mailbox);
  const window = since ? `after:${Math.floor(since / 1000) - OVERLAP_SECONDS}` : `newer_than:${MAIL_LOOKBACK_DAYS()}d`;
  const ids = [];
  let pageToken;
  do {
    const { data } = await gmail.users.messages.list({ userId: "me", q: `has:attachment filename:xml ${window}`, maxResults: 100, pageToken });
    (data.messages || []).forEach((m) => ids.push(m.id));
    pageToken = data.nextPageToken;
  } while (pageToken && ids.length < MAIL_MAX_MESSAGES());
  return ids.slice(0, MAIL_MAX_MESSAGES());
}

async function syncInvoiceMailboxes({ gmailFactory = null } = {}) {
  const mailboxes = MAILBOXES();
  const summary = { mailboxes: mailboxes.length, mensajes: 0, xml: 0, asignadas: 0, pendientes: 0, descartadas: 0, sin_colaborador: 0, duplicadas: 0, ignoradas: 0, errores: [] };
  if (!mailboxes.length) return { ...summary, message: "No hay buzon de facturas configurado (VIATICOS_INVOICE_MAILBOXES)" };

  const makeGmail = gmailFactory || ((mailbox) => {
    const { google } = require("googleapis");
    const { createDelegatedGmailReadClient } = require("../../config/google");
    return google.gmail({ version: "v1", auth: createDelegatedGmailReadClient(mailbox) });
  });

  // 1. Solo Gmail: si ningun buzon trae mensajes, termina sin tocar la base de datos.
  const pending = [];
  for (const mailbox of mailboxes) {
    try {
      const gmail = makeGmail(mailbox);
      const startedAt = Date.now();
      const ids = await listNewMessageIds(gmail, mailbox);
      pending.push({ mailbox, gmail, ids, startedAt });
    } catch (error) {
      logger.error({ mailbox, error: error?.message }, "[VIATICOS_INVOICE_MAIL] Error leyendo buzon");
      summary.errores.push(`${mailbox}: ${error?.message || error}`);
    }
  }
  if (!pending.some((p) => p.ids.length)) {
    pending.forEach((p) => lastMailboxSync.set(p.mailbox, p.startedAt));
    return { ...summary, message: "Sin correos nuevos con facturas" };
  }

  // 2. Hay mensajes: se procesan los que no se leyeron antes.
  await ensureInboxSchema();
  for (const { mailbox, gmail, ids, startedAt } of pending) {
    if (!ids.length) { lastMailboxSync.set(mailbox, startedAt); continue; }
    try {
      const { rows: done } = await db.query(
        `SELECT message_id FROM travel_allowance_mail_messages WHERE mailbox = $1 AND message_id = ANY($2::text[])`,
        [mailbox, ids]
      );
      const processed = new Set(done.map((r) => r.message_id));
      for (const messageId of ids.slice(0, MAIL_MAX_MESSAGES())) {
        if (processed.has(messageId)) continue;
        const { data: message } = await gmail.users.messages.get({ userId: "me", id: messageId, format: "full" });
        const attachments = collectXmlAttachments(message.payload);
        summary.mensajes += 1;
        for (const att of attachments) {
          const raw = att.data
            ? att.data
            : (await gmail.users.messages.attachments.get({ userId: "me", messageId, id: att.attachmentId })).data.data;
          summary.xml += 1;
          try {
            const result = await ingestXml({ xmlText: decodeBase64Url(raw), source: SOURCES.MAIL, mailbox, messageId });
            const key = { asignada: "asignadas", pendiente: "pendientes", descartada: "descartadas", sin_colaborador: "sin_colaborador", duplicada: "duplicadas" }[result.status] || "ignoradas";
            summary[key] += 1;
          } catch (error) {
            summary.errores.push(`${att.filename}: ${error.message}`);
          }
        }
        await db.query(
          `INSERT INTO travel_allowance_mail_messages (mailbox, message_id, xml_count) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [mailbox, messageId, attachments.length]
        );
      }
      lastMailboxSync.set(mailbox, startedAt);
    } catch (error) {
      logger.error({ mailbox, error: error?.message }, "[VIATICOS_INVOICE_MAIL] Error leyendo buzon");
      summary.errores.push(`${mailbox}: ${error?.message || error}`);
    }
  }
  // Cada lectura reordena lo pendiente: una salida pudo cerrarse o valorarse despues de que llego la factura.
  summary.asignadas += await retryPending();
  return summary;
}

// "Buscar ahora" del colaborador: el buzon es compartido, asi que una lectura reciente sirve para todos.
const MANUAL_SYNC_COOLDOWN_MS = 2 * 60 * 1000;
let lastManualSync = { at: 0, summary: null };

async function syncNow() {
  if (Date.now() - lastManualSync.at < MANUAL_SYNC_COOLDOWN_MS && lastManualSync.summary) {
    return { ...lastManualSync.summary, reused: true };
  }
  const summary = await syncInvoiceMailboxes();
  lastManualSync = { at: Date.now(), summary };
  return summary;
}

module.exports = {
  syncNow,
  ensureInboxSchema,
  normalizeBuyerCedula,
  collectXmlAttachments,
  decodeBase64Url,
  ingestXml,
  ingestMonthTxt,
  listInbox,
  assignManually,
  discard,
  retryPending,
  syncInvoiceMailboxes,
  MAILBOXES,
};
