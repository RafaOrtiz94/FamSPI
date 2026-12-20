const db = require("../../config/db");
const clientsService = require("../clients/clients.service");
const businessCaseService = require("../business-case/businessCase.service");
const processNotesService = require("../process-notes/processNotes.service");

const ADMIN_ROLES = new Set(["admin", "administrador", "gerencia", "gerencia_general"]);
const MAX_PAGE_SIZE = 50;
const MAX_CLIENT_SUGGESTIONS = 5;

function httpError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeRole(value) {
  return String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function isAdmin(user) {
  return ADMIN_ROLES.has(normalizeRole(user?.role));
}

function assertUser(user) {
  if (!Number.isInteger(Number(user?.id)) || !normalizeEmail(user?.email)) {
    throw httpError("Usuario autenticado invalido.", 401, "GMAIL_CONTEXT_AUTH_INVALID");
  }
}

function canAccessCommunication(row, user) {
  return isAdmin(user) || Number(row?.registered_by_user_id) === Number(user?.id);
}

function formatCommunication(row) {
  if (!row) return null;
  return {
    ...row,
    recipient_emails: Array.isArray(row.recipient_emails) ? row.recipient_emails : [],
  };
}

// Cabecera Message-ID (igual en todos los buzones). Se guarda sin <> ni espacios.
function normalizeRfcMessageId(value) {
  const clean = String(value || "").trim().replace(/^<|>$/g, "").trim();
  return clean ? clean.slice(0, 998) : null;
}

function normalizeMatchText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function extractClientSearchTerms(communication) {
  const source = [
    communication?.subject,
    communication?.body_preview,
    communication?.sender_email,
    ...(communication?.recipient_emails || []),
  ].filter(Boolean).join("\n");
  const terms = new Set();
  const emails = new Set((source.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map(normalizeEmail));
  const identifiers = new Set(source.match(/\b\d{10}(?:\d{3})?\b/g) || []);
  const clientLabelPattern = /(?:cliente|empresa|raz[oó]n\s+social)\s*[:#-]\s*([^\r\n]{2,160})/gi;
  let match;
  while ((match = clientLabelPattern.exec(source))) {
    const value = String(match[1] || "")
      .replace(/\.\s*(?:proceso|referencia|contacto|correo|ruc|c[eé]dula|ciudad)\b.*$/i, "")
      .replace(/[|;,]+$/g, "")
      .trim();
    if (value.length >= 2) terms.add(value);
  }
  identifiers.forEach((value) => terms.add(value));
  emails.forEach((value) => terms.add(value));
  return { source: normalizeMatchText(source), terms: [...terms].slice(0, 12), emails, identifiers };
}

async function suggestClientsForCommunication({ user, communication }) {
  assertUser(user);
  const extracted = extractClientSearchTerms(communication);
  if (!extracted.terms.length) return [];

  const candidates = new Map();
  for (const term of extracted.terms) {
    const result = await clientsService.listAccessibleClients({ user, q: term, page: 1, limit: 25 });
    for (const client of result?.clients || result?.items || []) candidates.set(Number(client.id), client);
  }

  return [...candidates.values()]
    .map((client) => {
      const name = client.commercial_name || client.nombre || client.legal_person_business_name || "";
      const normalizedName = normalizeMatchText(name);
      const email = normalizeEmail(client.client_email);
      const ruc = String(client.ruc_cedula || client.identificador || "").trim();
      const evidence = [];
      let score = 0;
      if (ruc && extracted.identifiers.has(ruc)) { score += 100; evidence.push("RUC/cédula exacto"); }
      if (email && extracted.emails.has(email)) { score += 90; evidence.push("correo exacto"); }
      if (normalizedName.length >= 4 && extracted.source.includes(normalizedName)) { score += 80; evidence.push("nombre comercial exacto"); }
      return {
        id: client.id,
        label: name || `Cliente ${client.id}`,
        client_email: client.client_email || null,
        ruc_cedula: client.ruc_cedula || client.identificador || null,
        score,
        confidence: score >= 100 ? "high" : "medium",
        evidence,
      };
    })
    .filter((candidate) => candidate.evidence.length > 0)
    .sort((left, right) => right.score - left.score || String(left.label).localeCompare(String(right.label)))
    .slice(0, MAX_CLIENT_SUGGESTIONS);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getCommunicationOrThrow(id, user) {
  // Un id que no es UUID hacía fallar la consulta en Postgres y se respondía 500.
  if (!UUID_PATTERN.test(String(id || ""))) throw httpError("Comunicacion no encontrada.", 404, "GMAIL_CONTEXT_NOT_FOUND");
  const { rows } = await db.query(
    `SELECT *
       FROM gmail_context_communications
      WHERE id = $1
      LIMIT 1`,
    [id],
  );
  const row = rows[0];
  if (!row) throw httpError("Comunicacion no encontrada.", 404, "GMAIL_CONTEXT_NOT_FOUND");
  if (!canAccessCommunication(row, user)) {
    throw httpError("No tienes acceso a esta comunicacion.", 403, "GMAIL_CONTEXT_FORBIDDEN");
  }
  return formatCommunication(row);
}

async function registerCommunication({ user, payload }) {
  assertUser(user);
  const mailboxEmail = normalizeEmail(user.email);
  const recipients = [...new Set((payload.recipient_emails || []).map(normalizeEmail).filter(Boolean))];
  const params = [
    mailboxEmail,
    payload.gmail_message_id,
    payload.gmail_thread_id || null,
    normalizeEmail(payload.sender_email) || null,
    JSON.stringify(recipients),
    payload.subject || null,
    payload.received_at || null,
    payload.body_preview || null,
    Number(user.id),
    normalizeRfcMessageId(payload.rfc_message_id),
  ];

  const inserted = await db.query(
    `INSERT INTO gmail_context_communications (
       mailbox_email, gmail_message_id, gmail_thread_id, sender_email,
       recipient_emails, subject, received_at, body_preview, registered_by_user_id, rfc_message_id
     ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10)
     ON CONFLICT (lower(mailbox_email), gmail_message_id) DO NOTHING
     RETURNING *`,
    params,
  );

  if (inserted.rows[0]) {
    return { communication: formatCommunication(inserted.rows[0]), created: true };
  }

  // Ya registrado: se completa el Message-ID si se registró con una versión anterior del add-on.
  const { rows } = await db.query(
    `UPDATE gmail_context_communications
        SET rfc_message_id = COALESCE(rfc_message_id, $3)
      WHERE lower(mailbox_email) = lower($1)
        AND gmail_message_id = $2
      RETURNING *`,
    [mailboxEmail, payload.gmail_message_id, params[9]],
  );
  return { communication: formatCommunication(rows[0]), created: false };
}

async function listCommunications({ user, status, page = 1, pageSize = 25 }) {
  assertUser(user);
  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(pageSize) || 25));
  const params = [];
  const clauses = [];
  if (!isAdmin(user)) {
    params.push(Number(user.id));
    clauses.push(`registered_by_user_id = $${params.length}`);
  }
  if (status) {
    params.push(status);
    clauses.push(`status = $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  params.push(safePageSize, (safePage - 1) * safePageSize);
  const { rows } = await db.query(
    `SELECT *, COUNT(*) OVER() AS total_count
       FROM gmail_context_communications
       ${where}
      ORDER BY created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  // Contadores por estado (mismo alcance de usuario) para las pestañas de la pantalla.
  const ownerParams = isAdmin(user) ? [] : [Number(user.id)];
  const { rows: countRows } = await db.query(
    `SELECT status, COUNT(*)::int AS total
       FROM gmail_context_communications
       ${isAdmin(user) ? "" : "WHERE registered_by_user_id = $1"}
      GROUP BY status`,
    ownerParams,
  );
  const counts = { pending_link: 0, linked: 0, discarded: 0, new_client_requested: 0 };
  countRows.forEach((row) => { counts[row.status] = Number(row.total) || 0; });
  return {
    items: rows.map(formatCommunication),
    page: safePage,
    page_size: safePageSize,
    total: Number(rows[0]?.total_count || 0),
    counts,
  };
}

async function searchClients({ user, q }) {
  assertUser(user);
  const result = await clientsService.listAccessibleClients({ user, q, page: 1, limit: 25 });
  return (result?.clients || result?.items || []).map((client) => ({
    id: client.id,
    label: client.commercial_name || client.nombre || client.legal_person_business_name || `Cliente ${client.id}`,
    client_email: client.client_email || null,
    ruc_cedula: client.ruc_cedula || client.identificador || null,
  }));
}

async function getClientSuggestions({ id, user }) {
  const communication = await getCommunicationOrThrow(id, user);
  return suggestClientsForCommunication({ user, communication });
}

// Procesos de un cliente. Compra pública: client_id o client_request_id. Compra privada: casi
// ninguna guarda client_request_id (0 de 23 en staging), así que también se cruza por el id del
// cliente guardado en client_snapshot o por su RUC/cédula. Business Case: v_business_cases.client_id.
async function findClientProcesses(clientRequestId) {
  const { rows: clientRows } = await db.query(
    `SELECT NULLIF(TRIM(ruc_cedula), '') AS ruc FROM client_requests WHERE id = $1 LIMIT 1`,
    [clientRequestId],
  );
  const ruc = clientRows[0]?.ruc || null;
  const { rows } = await db.query(
    `SELECT * FROM (
       SELECT 'public_purchase'::text AS entity_type, id::text AS entity_id,
              client_name AS label, status::text AS status, created_at
         FROM equipment_purchase_requests
        WHERE purchase_type = 'public' AND COALESCE(request_type, 'purchase') <> 'business_case'
          AND (client_id = $1 OR client_request_id = $1)
       UNION ALL
       SELECT 'private_purchase'::text AS entity_type, id::text AS entity_id,
              COALESCE(client_snapshot->>'commercial_name', client_snapshot->>'name', 'Compra privada') AS label,
              status::text AS status, created_at
         FROM private_purchase_requests
        WHERE client_request_id = $1
           OR client_snapshot->>'id' = $1::text
           OR client_snapshot->>'registered_client_id' = $1::text
           OR ($2::text IS NOT NULL AND (client_snapshot->>'client_identifier' = $2 OR client_snapshot->>'ruc' = $2))
       UNION ALL
       SELECT 'business_case'::text AS entity_type, business_case_id::text AS entity_id,
              COALESCE(client_name, 'Business Case') AS label, status::text AS status, created_at
         FROM v_business_cases
        WHERE client_id = $1
     ) processes
     ORDER BY created_at DESC NULLS LAST
     LIMIT 25`,
    [clientRequestId, ruc],
  );
  return rows;
}

// Deja solo los procesos donde el usuario participa (los demás responden 403 al vincular).
async function filterAccessibleProcesses(rows, user) {
  const accessible = [];
  for (const row of rows) {
    try {
      await processNotesService.assertParticipantAccess(row.entity_type, row.entity_id, user);
      accessible.push({
        entity_type: row.entity_type,
        entity_id: row.entity_id,
        label: row.label || "Proceso sin cliente visible",
        status: row.status || null,
        created_at: row.created_at || null,
      });
    } catch (error) {
      if (![403, 404].includes(error?.status)) throw error;
    }
  }
  return accessible;
}

async function getProcessCandidates({ id, user, clientRequestId }) {
  assertUser(user);
  await getCommunicationOrThrow(id, user);
  const normalizedClientId = Number(clientRequestId);
  if (!Number.isInteger(normalizedClientId) || normalizedClientId <= 0) {
    throw httpError("Cliente invalido para consultar sus procesos.", 400, "GMAIL_CONTEXT_CLIENT_INVALID");
  }

  return filterAccessibleProcesses(await findClientProcesses(normalizedClientId), user);
}

// Estado del correo abierto en Gmail, para que el add-on no ofrezca registrar uno ya registrado.
// Mismo alcance que registerCommunication: el buzón es el del usuario autenticado.
async function findCommunicationByMessage({ user, gmailMessageId }) {
  assertUser(user);
  const messageId = String(gmailMessageId || "").trim();
  if (!messageId) return null;
  const { rows } = await db.query(
    `SELECT *
       FROM gmail_context_communications
      WHERE lower(mailbox_email) = lower($1)
        AND gmail_message_id = $2
      LIMIT 1`,
    [normalizeEmail(user.email), messageId.slice(0, 500)],
  );
  return formatCommunication(rows[0]);
}

// Otro correo del mismo hilo en este buzón ya vinculado (los ids de hilo de Gmail son por buzón).
async function findLinkedThreadSibling(communication) {
  if (!communication?.gmail_thread_id) return null;
  const { rows } = await db.query(
    `SELECT linked_entity_type, linked_entity_id, client_request_id
       FROM gmail_context_communications
      WHERE lower(mailbox_email) = lower($1)
        AND gmail_thread_id = $2
        AND id <> $3
        AND status = 'linked'
        AND linked_entity_type IS NOT NULL
      ORDER BY linked_at DESC NULLS LAST
      LIMIT 1`,
    [communication.mailbox_email, communication.gmail_thread_id, communication.id],
  );
  return rows[0] || null;
}

// Notas de correo de cualquier proceso que ya contienen este mismo correo (mismo Message-ID):
// - registrado desde Gmail por otra persona (otro buzón), o
// - enviado desde SPI (chat del proceso o flujos de compras/BC), que guardan su Message-ID.
// Los Message-ID se comparan sin <> ni mayúsculas. entityType/entityId acotan a un proceso.
async function findEmailNotesByMessageId(communication, { entityType = null, entityId = null } = {}) {
  if (!communication?.rfc_message_id) return [];
  const { rows } = await db.query(
    `SELECT pn.id, pn.entity_type, pn.entity_id
       FROM process_notes pn
      WHERE pn.note_type = 'email'
        AND ($3::text IS NULL OR (pn.entity_type = $3 AND pn.entity_id = $4))
        AND (
          pn.source_communication_id IN (
            SELECT gc.id FROM gmail_context_communications gc
             WHERE lower(gc.rfc_message_id) = lower($1) AND gc.id <> $2
          )
          OR lower(btrim(pn.email_meta->>'rfc822_message_id', '<> ')) = lower($1)
          OR EXISTS (
            SELECT 1
              FROM jsonb_array_elements_text(
                CASE WHEN jsonb_typeof(pn.email_meta->'rfc822_message_ids') = 'array'
                     THEN pn.email_meta->'rfc822_message_ids' ELSE '[]'::jsonb END
              ) AS mid(value)
             WHERE lower(btrim(mid.value, '<> ')) = lower($1)
          )
        )
      ORDER BY pn.id ASC
      LIMIT 10`,
    [communication.rfc_message_id, communication.id, entityType, entityId == null ? null : String(entityId)],
  );
  return rows;
}

async function autoLinkCommunication({ id, user }) {
  const communication = await getCommunicationOrThrow(id, user);
  if (communication.status === "linked" && communication.process_note_id) return communication;

  // 1) El mismo correo ya está en un proceso (otro buzón o enviado desde SPI).
  // 2) Las respuestas de una conversación ya vinculada en este buzón van al mismo proceso.
  const known = (await findEmailNotesByMessageId(communication))
    .map((note) => ({ linked_entity_type: note.entity_type, linked_entity_id: note.entity_id, client_request_id: null }));
  const sibling = await findLinkedThreadSibling(communication);
  if (sibling) known.push(sibling);
  for (const target of known) {
    try {
      return await linkCommunication({
        id,
        user,
        entityType: target.linked_entity_type,
        entityId: target.linked_entity_id,
        clientRequestId: target.client_request_id || null,
      });
    } catch (error) {
      // Sin acceso a ese proceso: se prueba el siguiente y luego la detección por cliente.
      if (![403, 404].includes(error?.status)) throw error;
    }
  }

  const suggestions = await suggestClientsForCommunication({ user, communication });
  if (suggestions.length !== 1) {
    throw httpError("No existe una coincidencia única de cliente para vincular automáticamente.", 409, "GMAIL_CONTEXT_CLIENT_AMBIGUOUS");
  }

  const client = suggestions[0];
  const processes = await filterAccessibleProcesses(await findClientProcesses(client.id), user);
  if (processes.length !== 1) {
    throw httpError("El cliente no tiene un único proceso compatible para vincular automáticamente.", 409, "GMAIL_CONTEXT_PROCESS_AMBIGUOUS");
  }

  return linkCommunication({
    id,
    user,
    entityType: processes[0].entity_type,
    entityId: processes[0].entity_id,
    clientRequestId: client.id,
  });
}

async function searchProcesses({ user, entityType, q }) {
  assertUser(user);
  processNotesService.assertUserHasEntityTypeAccess(entityType, user);
  const query = String(q || "").trim();

  if (entityType === "business_case") {
    const result = await businessCaseService.listBusinessCases({ page: 1, pageSize: 25, q: query || undefined }, user);
    return (result?.items || []).map((item) => ({
      entity_type: entityType,
      entity_id: item.business_case_id,
      label: item.client_name || `Business Case ${item.business_case_id}`,
      status: item.canonical_state || item.status || null,
      created_at: item.bc_created_at || item.created_at || null,
    }));
  }

  const config = entityType === "public_purchase"
    ? { table: "equipment_purchase_requests", typeFilter: "purchase_type = 'public' AND COALESCE(request_type, 'purchase') <> 'business_case'", clientName: "client_name" }
    : { table: "private_purchase_requests", typeFilter: "TRUE", clientName: "COALESCE(client_snapshot->>'commercial_name', client_snapshot->>'name', '')" };
  const { rows } = await db.query(
    `SELECT id::text AS entity_id, ${config.clientName} AS client_name, status::text AS status, created_at
       FROM ${config.table}
      WHERE ${config.typeFilter}
        AND ($1 = '' OR lower(${config.clientName}) LIKE lower($2) OR id::text ILIKE $2)
      ORDER BY created_at DESC
      LIMIT 25`,
    [query, `%${query}%`],
  );
  return filterAccessibleProcesses(rows.map((row) => ({
    entity_type: entityType,
    entity_id: row.entity_id,
    label: row.client_name || "Proceso sin cliente visible",
    status: row.status || null,
    created_at: row.created_at || null,
  })), user);
}

async function linkCommunication({ id, user, entityType, entityId, clientRequestId = null }) {
  assertUser(user);
  const communication = await getCommunicationOrThrow(id, user);
  if (communication.status === "linked" && communication.process_note_id) {
    if (communication.linked_entity_type === entityType && String(communication.linked_entity_id) === String(entityId)) {
      await markAvailabilityRequestedFromLink({ entityType, entityId, user, communication, noteId: communication.process_note_id });
    }
    return communication;
  }

  await processNotesService.assertParticipantAccess(entityType, entityId, user);
  // El mismo correo ya está en el chat del proceso (lo registró otra persona o salió desde SPI): no se repite.
  let note = (await findEmailNotesByMessageId(communication, { entityType, entityId }))[0] || null;
  if (!note) {
    try {
      note = await processNotesService.recordInboundEmail({
        entityType,
        entityId,
        author: user,
        communication,
      });
    } catch (error) {
      if (error?.code !== "23505") throw error;
      const { rows } = await db.query(
        `SELECT id FROM process_notes WHERE source_communication_id = $1 LIMIT 1`,
        [communication.id],
      );
      note = rows[0];
      if (!note) throw error;
    }
  }

  const { rows } = await db.query(
    `UPDATE gmail_context_communications
        SET status = 'linked',
            client_request_id = COALESCE($2, client_request_id),
            linked_entity_type = $3,
            linked_entity_id = $4,
            process_note_id = $5,
            linked_by_user_id = $6,
            linked_at = NOW(),
            updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
    [id, clientRequestId, entityType, String(entityId), note.id, Number(user.id)],
  );
  await markAvailabilityRequestedFromLink({ entityType, entityId, user, communication, noteId: note.id });
  return formatCommunication(rows[0]);
}

// La solicitud de disponibilidad se envió fuera de SPI (Gmail) y se vinculó con el add-on:
// se registra en la compra como si hubiera salido del chat, para poder registrar la respuesta.
// Solo aplica si la compra espera ese correo y quien vincula puede enviarlo (validateNotesEmail).
async function markAvailabilityRequestedFromLink({ entityType, entityId, user, communication, noteId }) {
  const handler = entityType === "private_purchase"
    ? require("../private-purchases/privatePurchases.service")
    : entityType === "public_purchase"
      ? require("../equipment-purchases/equipmentPurchases.service")
      : null;
  if (!handler) return;
  try {
    await handler.validateNotesEmail("availability_request", entityId, user);
  } catch {
    return; // ya enviado, otra etapa o rol sin permiso: el vínculo queda solo en el chat
  }
  const sender = normalizeEmail(communication.sender_email);
  const recipients = (communication.recipient_emails || []).map(normalizeEmail).filter(Boolean);
  // Correo propio (solicitud) → proveedor = destinatarios; respuesta del proveedor → proveedor = remitente.
  const to = sender && sender !== normalizeEmail(user.email) ? [sender] : recipients;
  if (!to.length) return;
  await handler.completeNotesEmail("availability_request", entityId, user, {
    to,
    body: communication.subject || "",
    threadId: communication.gmail_thread_id || null,
    messageId: null,
    noteId: noteId || null,
  });
}

async function discardCommunication({ id, user }) {
  const communication = await getCommunicationOrThrow(id, user);
  if (communication.status === "discarded") return communication;
  if (communication.status !== "pending_link") {
    throw httpError("Solo se pueden descartar comunicaciones pendientes de vinculacion.", 409, "GMAIL_CONTEXT_DISCARD_NOT_ALLOWED");
  }

  const { rows } = await db.query(
    `UPDATE gmail_context_communications
        SET status = 'discarded',
            updated_at = NOW()
      WHERE id = $1
        AND status = 'pending_link'
      RETURNING *`,
    [id],
  );
  if (!rows[0]) {
    throw httpError("La comunicacion ya no esta disponible para descartar.", 409, "GMAIL_CONTEXT_DISCARD_CONFLICT");
  }
  return formatCommunication(rows[0]);
}

module.exports = {
  extractClientSearchTerms,
  suggestClientsForCommunication,
  getCommunicationOrThrow,
  findCommunicationByMessage,
  registerCommunication,
  listCommunications,
  searchClients,
  getClientSuggestions,
  getProcessCandidates,
  findClientProcesses,
  autoLinkCommunication,
  searchProcesses,
  linkCommunication,
  discardCommunication,
};
