const db = require("../../config/db");
const notificationsService = require("../notifications/notifications.service");
const notificationManager = require("../notifications/notificationManager");
const { ensureFolderPath, uploadFileToDrive, downloadFileBuffer } = require("../../utils/drive");
const { ROLE_GROUPS } = require("../../middlewares/roles");
const { addBusinessHours, BUSINESS_HOURS_LABEL, HOURS_PER_DAY } = require("./supportTicketBusinessHours");

const TICKET_TYPES = new Set(["fallo", "implementacion", "requerimiento", "problema"]);
const TICKET_PRIORITIES = new Set(["baja", "media", "alta", "critica"]);
const TICKET_STATUSES = new Set(["abierto", "triage", "en_progreso", "en_espera", "resuelto", "cerrado", "reabierto"]);
// Fuente unica de verdad: backend/src/middlewares/roles.js (ROLE_GROUPS.support_ti).
const TI_ROLES = ROLE_GROUPS.support_ti;
// Roles que reciben notificaciones de tickets — solo personal de TI directo
const TI_NOTIFICATION_ROLES = ["ti", "jefe_ti"];
const STATUS_ALIASES = {
  terminado: "resuelto",
};

const ALLOWED_LVL = new Set(["bajo", "medio", "alto"]);
const COMMENT_VISIBILITY = new Set(["public", "internal"]);
const EVIDENCE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_EVIDENCE_FILE_SIZE = 8 * 1024 * 1024;
const MAX_EVIDENCE_FILES = 5;
let supportSchemaReadyPromise = null;

// Respaldo si falta la tabla de plazos (mig 392/393). Horas LABORABLES (9 h = 1 dia).
const SLA_HOURS_BY_PRIORITY = {
  critica: { resolution: 9 },
  alta: { resolution: 18 },
  media: { resolution: 27 },
  baja: { resolution: 45 },
};
// Implementacion: sin SLA, depende de lo que desarrollo pueda solventar (TI puede fijar fecha comprometida).
const NO_SLA_TYPES = new Set(["implementacion"]);

const ALLOWED_TRANSITIONS = {
  abierto: new Set(["triage", "en_progreso", "en_espera", "resuelto", "cerrado"]),
  triage: new Set(["en_progreso", "en_espera", "resuelto", "cerrado"]),
  en_progreso: new Set(["en_espera", "resuelto", "cerrado"]),
  en_espera: new Set(["triage", "en_progreso", "resuelto", "cerrado"]),
  resuelto: new Set(["cerrado", "reabierto"]),
  cerrado: new Set(["reabierto"]),
  reabierto: new Set(["triage", "en_progreso", "en_espera", "resuelto", "cerrado"]),
};

const normalize = (value) => String(value || "").trim().toLowerCase();
const normalizeStatus = (value) => STATUS_ALIASES[normalize(value)] || normalize(value);

async function ensureSupportSchema() {
  if (supportSchemaReadyPromise) return supportSchemaReadyPromise;

  supportSchemaReadyPromise = (async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS support_tickets (
        id BIGSERIAL PRIMARY KEY,
        code VARCHAR(24) UNIQUE,
        requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        assigned_ti_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        ticket_type VARCHAR(20) NOT NULL CHECK (ticket_type IN ('fallo', 'implementacion', 'requerimiento', 'problema')),
        title VARCHAR(180) NOT NULL,
        description TEXT NOT NULL,
        priority VARCHAR(10) NOT NULL DEFAULT 'media' CHECK (priority IN ('baja', 'media', 'alta', 'critica')),
        status VARCHAR(20) NOT NULL DEFAULT 'abierto',
        impact VARCHAR(10) NOT NULL DEFAULT 'medio',
        urgency VARCHAR(10) NOT NULL DEFAULT 'medio',
        category VARCHAR(100),
        subcategory VARCHAR(100),
        first_response_at TIMESTAMPTZ,
        first_response_due_at TIMESTAMPTZ,
        resolution_due_at TIMESTAMPTZ,
        sla_response_breached BOOLEAN NOT NULL DEFAULT FALSE,
        sla_resolution_breached BOOLEAN NOT NULL DEFAULT FALSE,
        on_hold_reason TEXT,
        reopened_count INTEGER NOT NULL DEFAULT 0,
        last_reopened_at TIMESTAMPTZ,
        closed_by_requester BOOLEAN NOT NULL DEFAULT FALSE,
        satisfaction_score SMALLINT,
        satisfaction_comment TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        resolved_at TIMESTAMPTZ
      );
    `);

    await db.query(`
      ALTER TABLE support_tickets
        ADD COLUMN IF NOT EXISTS impact VARCHAR(10) NOT NULL DEFAULT 'medio',
        ADD COLUMN IF NOT EXISTS urgency VARCHAR(10) NOT NULL DEFAULT 'medio',
        ADD COLUMN IF NOT EXISTS category VARCHAR(100),
        ADD COLUMN IF NOT EXISTS subcategory VARCHAR(100),
        ADD COLUMN IF NOT EXISTS first_response_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS first_response_due_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS resolution_due_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS sla_response_breached BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS sla_resolution_breached BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS on_hold_reason TEXT,
        ADD COLUMN IF NOT EXISTS reopened_count INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS last_reopened_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS closed_by_requester BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS satisfaction_score SMALLINT,
        ADD COLUMN IF NOT EXISTS satisfaction_comment TEXT;
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS support_ticket_events (
        id BIGSERIAL PRIMARY KEY,
        ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        event_type VARCHAR(30) NOT NULL,
        old_status VARCHAR(20),
        new_status VARCHAR(20),
        comment TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS support_ticket_comments (
        id BIGSERIAL PRIMARY KEY,
        ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        author_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        visibility VARCHAR(10) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'internal')),
        message TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS support_ticket_attachments (
        id BIGSERIAL PRIMARY KEY,
        ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        drive_file_id TEXT,
        drive_url TEXT,
        file_name VARCHAR(255) NOT NULL,
        mime_type VARCHAR(120) NOT NULL,
        file_size_bytes INTEGER,
        uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await db.query(`
      DO $$
      BEGIN
        ALTER TABLE support_tickets DROP CONSTRAINT IF EXISTS support_tickets_status_check;
        ALTER TABLE support_tickets
          ADD CONSTRAINT support_tickets_status_check
          CHECK (status IN ('abierto', 'triage', 'en_progreso', 'en_espera', 'resuelto', 'cerrado', 'reabierto'));
      EXCEPTION WHEN duplicate_object THEN
        NULL;
      END $$;
    `);

    await db.query(`
      CREATE INDEX IF NOT EXISTS idx_support_tickets_requester_id ON support_tickets(requester_id);
      CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned_ti ON support_tickets(assigned_ti_user_id);
      CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status);
      CREATE INDEX IF NOT EXISTS idx_support_tickets_ticket_type ON support_tickets(ticket_type);
      CREATE INDEX IF NOT EXISTS idx_support_tickets_created_at ON support_tickets(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_support_tickets_response_due ON support_tickets(first_response_due_at);
      CREATE INDEX IF NOT EXISTS idx_support_tickets_resolution_due ON support_tickets(resolution_due_at);
      CREATE INDEX IF NOT EXISTS idx_support_ticket_events_ticket_id ON support_ticket_events(ticket_id);
      CREATE INDEX IF NOT EXISTS idx_support_ticket_comments_ticket ON support_ticket_comments(ticket_id, created_at DESC);
      DROP INDEX IF EXISTS idx_support_ticket_attachments_ticket_unique;
      CREATE INDEX IF NOT EXISTS idx_support_ticket_attachments_ticket ON support_ticket_attachments(ticket_id, created_at, id);
      CREATE INDEX IF NOT EXISTS idx_support_ticket_attachments_uploaded_by ON support_ticket_attachments(uploaded_by);
    `);
  })().catch((error) => {
    supportSchemaReadyPromise = null;
    throw error;
  });

  return supportSchemaReadyPromise;
}

const normalizeRoleList = (value) => {
  if (Array.isArray(value)) {
    return value.map(normalize).filter(Boolean);
  }
  return String(value || "")
    .split(",")
    .map(normalize)
    .filter(Boolean);
};

const isTIUser = (user = {}) => {
  const merged = new Set([
    ...normalizeRoleList(user.role),
    ...normalizeRoleList(user.scope),
    ...normalizeRoleList(user.role_name),
  ]);
  return Array.from(merged).some((role) => TI_ROLES.includes(role));
};

const toNumber = (value) => {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const mapAttachment = (attachment) => attachment?.id ? ({
  id: Number(attachment.id),
  drive_file_id: attachment.drive_file_id || null,
  drive_url: attachment.drive_url || null,
  file_name: attachment.file_name || null,
  mime_type: attachment.mime_type || null,
  file_size_bytes: toNumber(attachment.file_size_bytes),
  created_at: attachment.created_at || null,
}) : null;

const mapRow = (row) => {
  const evidencePhotos = (Array.isArray(row.evidence_photos) ? row.evidence_photos : [])
    .map(mapAttachment)
    .filter(Boolean);
  const legacyEvidence = mapAttachment(row.evidence_id ? {
    id: row.evidence_id,
    drive_file_id: row.evidence_drive_file_id,
    drive_url: row.evidence_drive_url,
    file_name: row.evidence_file_name,
    mime_type: row.evidence_mime_type,
    file_size_bytes: row.evidence_file_size_bytes,
    created_at: row.evidence_created_at,
  } : null);
  const normalizedEvidencePhotos = evidencePhotos.length ? evidencePhotos : (legacyEvidence ? [legacyEvidence] : []);

  return ({
  id: Number(row.id),
  code: row.code,
  ticket_type: row.ticket_type,
  title: row.title,
  description: row.description,
  priority: row.priority,
  impact: row.impact,
  urgency: row.urgency,
  category: row.category,
  subcategory: row.subcategory,
  status: row.status,
  requester_id: row.requester_id,
  requester_name: row.requester_name,
  requester_email: row.requester_email,
  assigned_ti_user_id: row.assigned_ti_user_id,
  assigned_ti_name: row.assigned_ti_name,
  assigned_ti_email: row.assigned_ti_email,
  created_at: row.created_at,
  updated_at: row.updated_at,
  resolved_at: row.resolved_at,
  first_response_at: row.first_response_at || null,
  first_response_due_at: row.first_response_due_at || null,
  resolution_due_at: row.resolution_due_at || null,
  sla_response_breached: Boolean(row.sla_response_breached),
  sla_resolution_breached: Boolean(row.sla_resolution_breached),
  on_hold_reason: row.on_hold_reason || null,
  reopened_count: Number(row.reopened_count || 0),
  last_reopened_at: row.last_reopened_at || null,
  closed_by_requester: Boolean(row.closed_by_requester),
  satisfaction_score: toNumber(row.satisfaction_score),
  satisfaction_comment: row.satisfaction_comment || null,
  first_assigned_at: row.first_assigned_at || null,
  first_in_progress_at: row.first_in_progress_at || null,
  first_resolved_at: row.first_resolved_at || null,
  response_minutes: toNumber(row.response_minutes),
  cycle_minutes: toNumber(row.cycle_minutes),
  delivery_minutes: toNumber(row.delivery_minutes),
  sla_response_overdue: Boolean(row.sla_response_overdue),
  sla_resolution_overdue: Boolean(row.sla_resolution_overdue),
  progress_pct: row.progress_pct === null || row.progress_pct === undefined ? null : Number(row.progress_pct),
  last_progress_at: row.last_progress_at || null,
  last_progress_note: row.last_progress_note || null,
  comments_count: toNumber(row.comments_count) || 0,
  evidence_photos: normalizedEvidencePhotos,
  evidence_photo: normalizedEvidencePhotos[0] || null,
  });
};

const mapEventRow = (row) => ({
  id: Number(row.id),
  ticket_id: Number(row.ticket_id),
  actor_user_id: row.actor_user_id,
  actor_name: row.actor_name,
  event_type: row.event_type,
  old_status: row.old_status,
  new_status: row.new_status,
  comment: row.comment,
  progress_pct: row.progress_pct === null || row.progress_pct === undefined ? null : Number(row.progress_pct),
  created_at: row.created_at,
});

const mapCommentRow = (row) => ({
  id: Number(row.id),
  ticket_id: Number(row.ticket_id),
  author_user_id: row.author_user_id,
  author_name: row.author_name,
  author_email: row.author_email,
  visibility: row.visibility,
  message: row.message,
  created_at: row.created_at,
});

function derivePriority(impact, urgency) {
  const i = normalize(impact || "medio");
  const u = normalize(urgency || "medio");
  if (i === "alto" && u === "alto") return "critica";
  if (i === "alto" || u === "alto") return "alta";
  if (i === "medio" || u === "medio") return "media";
  return "baja";
}

function validateCreatePayload(payload = {}) {
  const ticketType = normalize(payload.ticket_type);
  if (!TICKET_TYPES.has(ticketType)) {
    const err = new Error("ticket_type invalido");
    err.status = 400;
    throw err;
  }

  const title = String(payload.title || "").trim();
  if (title.length < 5) {
    const err = new Error("El titulo debe tener al menos 5 caracteres");
    err.status = 400;
    throw err;
  }

  const description = String(payload.description || "").trim();
  if (description.length < 10) {
    const err = new Error("La descripcion debe tener al menos 10 caracteres");
    err.status = 400;
    throw err;
  }

  const impact = normalize(payload.impact || "medio");
  const urgency = normalize(payload.urgency || "medio");
  if (!ALLOWED_LVL.has(impact) || !ALLOWED_LVL.has(urgency)) {
    const err = new Error("impact/urgency invalidos");
    err.status = 400;
    throw err;
  }

  const explicitPriority = normalize(payload.priority || "");
  const priority = explicitPriority && TICKET_PRIORITIES.has(explicitPriority)
    ? explicitPriority
    : derivePriority(impact, urgency);

  if (!TICKET_PRIORITIES.has(priority)) {
    const err = new Error("priority invalida");
    err.status = 400;
    throw err;
  }

  return {
    ticket_type: ticketType,
    title,
    description,
    priority,
    impact,
    urgency,
    category: payload.category ? String(payload.category).trim().slice(0, 100) : null,
    subcategory: payload.subcategory ? String(payload.subcategory).trim().slice(0, 100) : null,
  };
}

function sanitizeFileToken(value, fallback = "archivo") {
  const normalized = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return normalized || fallback;
}

function validateEvidencePhoto(file) {
  if (!file) return null;

  if (!EVIDENCE_MIME_TYPES.has(String(file.mimetype || "").toLowerCase())) {
    const err = new Error("La evidencia debe ser una imagen JPG, PNG o WEBP");
    err.status = 400;
    throw err;
  }

  if (Number(file.size || 0) > MAX_EVIDENCE_FILE_SIZE) {
    const err = new Error("La evidencia no puede superar 8 MB");
    err.status = 400;
    throw err;
  }

  return file;
}

function validateEvidencePhotos(files = []) {
  const normalizedFiles = Array.isArray(files) ? files.filter(Boolean) : [];
  if (normalizedFiles.length > MAX_EVIDENCE_FILES) {
    const err = new Error(`Puedes adjuntar hasta ${MAX_EVIDENCE_FILES} evidencias`);
    err.status = 400;
    throw err;
  }
  return normalizedFiles.map(validateEvidencePhoto);
}

async function resolveSupportTicketEvidenceFolder(ticketCode) {
  const rootFolderId = process.env.DRIVE_ROOT_FOLDER_ID || process.env.DRIVE_FOLDER_ID || null;
  if (!rootFolderId) return null;

  const folder = await ensureFolderPath(["Soporte TI", "Tickets", ticketCode], rootFolderId);
  return folder?.id || null;
}

async function storeTicketEvidencePhoto({ client, ticketId, ticketCode, requester, file, sequence = 1 }) {
  if (!file) return null;

  const folderId = await resolveSupportTicketEvidenceFolder(ticketCode);
  const extension = String(file.originalname || "").split(".").pop()?.toLowerCase();
  const safeExtension = extension && extension.length <= 6 ? extension : (
    file.mimetype === "image/png" ? "png" : file.mimetype === "image/webp" ? "webp" : "jpg"
  );
  const fileName = `${ticketCode}_${sanitizeFileToken(requester?.email || requester?.fullname || "solicitante", "solicitante")}_evidencia-${sequence}.${safeExtension}`;
  const uploaded = await uploadFileToDrive(file, fileName, folderId || undefined);
  const driveUrl = uploaded?.webContentLink || uploaded?.webViewLink || null;
  const driveFileId = uploaded?.id || null;

  const { rows } = await client.query(
    `
      INSERT INTO support_ticket_attachments (
        ticket_id, drive_file_id, drive_url, file_name, mime_type, file_size_bytes, uploaded_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `,
    [
      ticketId,
      driveFileId,
      driveUrl,
      String(file.originalname || fileName).slice(0, 255),
      String(file.mimetype || "image/jpeg").slice(0, 120),
      Number(file.size || 0) || null,
      requester?.id || null,
    ]
  );

  return rows[0] || null;
}

function assertTransition(fromStatus, toStatus) {
  const from = normalizeStatus(fromStatus);
  const to = normalizeStatus(toStatus);
  const allowed = ALLOWED_TRANSITIONS[from];
  if (!allowed || !allowed.has(to)) {
    const err = new Error(`Transicion invalida: ${from} -> ${to}`);
    err.status = 400;
    throw err;
  }
}

async function createEvent(client, { ticketId, actorUserId, eventType, oldStatus, newStatus, comment }) {
  await client.query(
    `
      INSERT INTO support_ticket_events (
        ticket_id, actor_user_id, event_type, old_status, new_status, comment
      )
      VALUES ($1, $2, $3, $4, $5, $6)
    `,
    [ticketId, actorUserId || null, eventType, oldStatus || null, newStatus || null, comment || null]
  );
}

async function getTIUsers(client) {
  const { rows } = await client.query(
    `
      SELECT id, email, fullname
      FROM users
      WHERE LOWER(COALESCE(role, '')) = ANY($1)
        AND active = true
      ORDER BY id ASC
    `,
    [TI_NOTIFICATION_ROLES]
  );
  return rows;
}

async function notifyUsers({ userIds, title, message, source, priority = 1, meta = {} }) {
  const uniqueIds = Array.from(new Set((userIds || []).filter(Boolean)));
  if (!uniqueIds.length) return;
  await Promise.all(uniqueIds.map(async (userId) => {
    try {
      await notificationManager.sendNotification({
        userId,
        customTitle: title,
        customMessage: message,
        type: "task",
        source,
        priority,
        meta,
        email: true,
        chat: false,
      });
    } catch (error) {
      // Fallback conservador: si el manager falla, al menos guardar notificación interna.
      await notificationsService.createNotification({
        user_id: userId,
        title,
        message,
        type: "task",
        source,
        priority,
        meta,
      });
    }
  }));
}

// SLA directo a resolucion por tipo x prioridad, en horas LABORABLES, editable por jefe_ti (mig 392/393).
// Devuelve null si el tipo no tiene SLA (implementacion). Si falta la fila, usa el respaldo por prioridad.
async function buildSla(ticketType, priority) {
  if (NO_SLA_TYPES.has(ticketType)) return null;
  const cfg = SLA_HOURS_BY_PRIORITY[priority] || SLA_HOURS_BY_PRIORITY.media;
  const { rows: [row] } = await db
    .query(
      "SELECT resolution_hours FROM public.support_ticket_sla_policies WHERE ticket_type = $1 AND priority = $2",
      [ticketType, priority]
    )
    .catch(() => ({ rows: [] }));
  return { resolutionHours: row ? Number(row.resolution_hours) : cfg.resolution };
}

// Para quien crea el ticket: plazos y horario de atencion.
async function getSlaInfo() {
  const policies = await listSlaPolicies().catch(() => []);
  return {
    business_hours: BUSINESS_HOURS_LABEL,
    hours_per_day: HOURS_PER_DAY,
    no_sla_types: Array.from(NO_SLA_TYPES),
    policies: policies.map(({ ticket_type, priority, resolution_hours }) => ({ ticket_type, priority, resolution_hours })),
  };
}

function describeDueForRequester(dueAt) {
  const horario = `TI atiende ${BUSINESS_HOURS_LABEL}.`;
  if (!dueAt) return `Las implementaciones no tienen plazo fijo: TI te confirmará la fecha según la disponibilidad del equipo de desarrollo. ${horario}`;
  const fecha = new Date(dueAt).toLocaleString("es-EC", { timeZone: "America/Guayaquil", dateStyle: "full", timeStyle: "short" });
  return `Plazo de atención: hasta el ${fecha} · ${horario}`;
}

async function listSlaPolicies() {
  const { rows } = await db.query(
    `SELECT ticket_type, priority, resolution_hours::float AS resolution_hours, updated_at
       FROM public.support_ticket_sla_policies
      WHERE ticket_type <> 'implementacion'
      ORDER BY array_position(ARRAY['fallo','problema','requerimiento'], ticket_type::text),
               array_position(ARRAY['critica','alta','media','baja'], priority::text)`
  );
  return rows;
}

// Solo aplica a tickets nuevos: los abiertos conservan su plazo (o la fecha comprometida que fije TI).
async function updateSlaPolicies({ policies, actorUserId }) {
  if (!Array.isArray(policies) || !policies.length) {
    const err = new Error("policies requerido");
    err.status = 400;
    throw err;
  }
  for (const p of policies) {
    const hours = Number(p?.resolution_hours);
    if (!TICKET_TYPES.has(p?.ticket_type) || NO_SLA_TYPES.has(p?.ticket_type) || !TICKET_PRIORITIES.has(p?.priority) || !(hours > 0) || hours > 99999) {
      const err = new Error(`Plazo invalido para ${p?.ticket_type || "?"} / ${p?.priority || "?"}`);
      err.status = 400;
      throw err;
    }
  }
  for (const p of policies) {
    await db.query(
      `INSERT INTO public.support_ticket_sla_policies (ticket_type, priority, resolution_hours, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (ticket_type, priority) DO UPDATE SET resolution_hours = EXCLUDED.resolution_hours,
         updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [p.ticket_type, p.priority, Number(p.resolution_hours), actorUserId || null]
    );
  }
  return listSlaPolicies();
}

// Fecha comprometida de un ticket (alcance real, p. ej. una implementacion grande). Motivo obligatorio,
// queda en el historial y reinicia los avisos de SLA del ticket. Si no la fija jefe_ti, se le avisa.
async function setTicketDueDate({ ticketId, dueAt, reason, actorUser }) {
  await ensureSupportSchema();
  if (!isTIUser(actorUser)) {
    const err = new Error("Solo TI puede cambiar la fecha comprometida");
    err.status = 403;
    throw err;
  }
  const due = new Date(dueAt);
  const motivo = String(reason || "").trim();
  if (Number.isNaN(due.getTime()) || due.getTime() <= Date.now()) {
    const err = new Error("La fecha comprometida debe ser posterior a ahora");
    err.status = 400;
    throw err;
  }
  if (motivo.length < 10) {
    const err = new Error("Explica el motivo (minimo 10 caracteres)");
    err.status = 400;
    throw err;
  }

  const client = await db.getClient();
  let ticket;
  try {
    await client.query("BEGIN");
    const previous = await getTicketBase(client, ticketId);
    if (["resuelto", "cerrado"].includes(previous.status)) {
      const err = new Error("El ticket ya esta resuelto o cerrado");
      err.status = 409;
      throw err;
    }
    const { rows } = await client.query(
      `UPDATE support_tickets
          SET resolution_due_at = $2,
              first_response_due_at = CASE WHEN first_response_at IS NULL THEN $2 ELSE first_response_due_at END,
              sla_resolution_breached = FALSE,
              sla_response_breached = CASE WHEN first_response_at IS NULL THEN FALSE ELSE sla_response_breached END,
              updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [ticketId, due.toISOString()]
    );
    ticket = rows[0];
    await client.query("DELETE FROM public.support_ticket_sla_alerts WHERE ticket_id = $1", [ticketId]).catch(() => null);
    const fmt = (d) => (d ? new Date(d).toLocaleString("es-EC", { timeZone: "America/Guayaquil", dateStyle: "short", timeStyle: "short" }) : "sin fecha");
    await createEvent(client, {
      ticketId,
      actorUserId: actorUser.id,
      eventType: "due_date_changed",
      oldStatus: null,
      newStatus: null,
      comment: `Fecha comprometida: ${fmt(previous.resolution_due_at)} → ${fmt(due)} · Motivo: ${motivo}`,
    });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  if (String(actorUser.role || "").toLowerCase() !== "jefe_ti") {
    const { rows: jefes } = await db.query(
      "SELECT id FROM users WHERE active = true AND (LOWER(role) = 'jefe_ti' OR 'jefe_ti' = ANY(COALESCE(extra_roles, '{}'::text[])))"
    );
    await notifyUsers({
      userIds: jefes.map((j) => j.id).filter((id) => Number(id) !== Number(actorUser.id)),
      title: `Nueva fecha comprometida en ${ticket.code}`,
      message: `${actorUser.fullname || actorUser.email || "TI"} cambió el plazo. Motivo: ${motivo}`,
      source: "support_tickets.due_date",
      priority: 1,
      meta: { ticket_id: ticket.id, ticket_code: ticket.code, target_path: `/dashboard/ti/workspace?ticketId=${ticket.id}` },
    });
  }
  return ticket;
}

async function getTicketBase(client, ticketId) {
  const { rows } = await client.query("SELECT * FROM support_tickets WHERE id = $1 LIMIT 1", [ticketId]);
  if (!rows.length) {
    const err = new Error("Ticket no encontrado");
    err.status = 404;
    throw err;
  }
  return rows[0];
}

async function getTicketForActor(ticketId, actorUser) {
  const { rows } = await db.query("SELECT * FROM support_tickets WHERE id = $1 LIMIT 1", [ticketId]);
  if (!rows.length) {
    const err = new Error("Ticket no encontrado");
    err.status = 404;
    throw err;
  }

  const ticket = rows[0];
  const isOwner = Number(ticket.requester_id) === Number(actorUser.id);
  const isTi = isTIUser(actorUser);
  if (!isOwner && !isTi) {
    const err = new Error("No autorizado");
    err.status = 403;
    throw err;
  }

  return { ticket, isOwner, isTi };
}

async function getTicketEvidenceFile({ attachmentId, actorUser }) {
  await ensureSupportSchema();
  const numericAttachmentId = Number(attachmentId);
  if (!Number.isInteger(numericAttachmentId) || numericAttachmentId <= 0) {
    const err = new Error("Evidencia invalida");
    err.status = 400;
    throw err;
  }

  const { rows } = await db.query(
    `SELECT id, ticket_id, drive_file_id, file_name, mime_type
       FROM support_ticket_attachments
      WHERE id = $1
      LIMIT 1`,
    [numericAttachmentId]
  );
  const attachment = rows[0];
  if (!attachment) {
    const err = new Error("Evidencia no encontrada");
    err.status = 404;
    throw err;
  }

  await getTicketForActor(attachment.ticket_id, actorUser);
  if (!attachment.drive_file_id) {
    const err = new Error("La evidencia no tiene archivo asociado");
    err.status = 404;
    throw err;
  }

  return {
    buffer: await downloadFileBuffer(attachment.drive_file_id),
    filename: attachment.file_name || `evidencia-ticket-${attachment.ticket_id}.jpg`,
    mimeType: attachment.mime_type || "image/jpeg",
  };
}

async function recalcSlaFlags(client, ticketId) {
  await client.query(
    `
      UPDATE support_tickets
      SET
        sla_response_breached = CASE
          WHEN first_response_due_at IS NULL THEN FALSE
          WHEN first_response_at IS NOT NULL AND first_response_at > first_response_due_at THEN TRUE
          WHEN first_response_at IS NULL AND NOW() > first_response_due_at THEN TRUE
          ELSE sla_response_breached
        END,
        sla_resolution_breached = CASE
          WHEN resolution_due_at IS NULL THEN FALSE
          WHEN resolved_at IS NOT NULL AND resolved_at > resolution_due_at THEN TRUE
          WHEN resolved_at IS NULL AND NOW() > resolution_due_at THEN TRUE
          ELSE sla_resolution_breached
        END,
        updated_at = NOW()
      WHERE id = $1
    `,
    [ticketId]
  );
}

function workspaceBaseSelect(whereClause = "", extraOrder = "") {
  return `
    SELECT
      t.*,
      rq.fullname AS requester_name,
      rq.email AS requester_email,
      ati.fullname AS assigned_ti_name,
      ati.email AS assigned_ti_email,
      ev.first_assigned_at,
      ev.first_in_progress_at,
      ev.first_resolved_at,
      CASE
        WHEN ev.first_assigned_at IS NULL THEN NULL
        ELSE ROUND(EXTRACT(EPOCH FROM (ev.first_assigned_at - t.created_at)) / 60.0, 2)
      END AS response_minutes,
      CASE
        WHEN COALESCE(t.resolved_at, ev.first_resolved_at) IS NULL THEN NULL
        ELSE ROUND(EXTRACT(EPOCH FROM (COALESCE(t.resolved_at, ev.first_resolved_at) - t.created_at)) / 60.0, 2)
      END AS cycle_minutes,
      CASE
        WHEN COALESCE(t.resolved_at, ev.first_resolved_at) IS NULL THEN NULL
        ELSE ROUND(
          EXTRACT(EPOCH FROM (
            COALESCE(t.resolved_at, ev.first_resolved_at) -
            COALESCE(ev.first_in_progress_at, ev.first_assigned_at, t.created_at)
          )) / 60.0,
          2
        )
      END AS delivery_minutes,
      (t.first_response_at IS NULL AND t.first_response_due_at IS NOT NULL AND NOW() > t.first_response_due_at) AS sla_response_overdue,
      (t.resolved_at IS NULL AND t.resolution_due_at IS NOT NULL AND NOW() > t.resolution_due_at) AS sla_resolution_overdue,
      COALESCE(cm.comments_count, 0)::int AS comments_count,
      att.id AS evidence_id,
      att.drive_file_id AS evidence_drive_file_id,
      att.drive_url AS evidence_drive_url,
      att.file_name AS evidence_file_name,
      att.mime_type AS evidence_mime_type,
      att.file_size_bytes AS evidence_file_size_bytes,
      att.created_at AS evidence_created_at,
      att_list.evidence_photos
    FROM support_tickets t
    JOIN users rq ON rq.id = t.requester_id
    LEFT JOIN users ati ON ati.id = t.assigned_ti_user_id
    LEFT JOIN LATERAL (
      SELECT
        MIN(e.created_at) FILTER (WHERE e.event_type = 'assigned') AS first_assigned_at,
        MIN(e.created_at) FILTER (WHERE e.new_status = 'en_progreso') AS first_in_progress_at,
        MIN(e.created_at) FILTER (WHERE e.new_status IN ('resuelto', 'cerrado')) AS first_resolved_at
      FROM support_ticket_events e
      WHERE e.ticket_id = t.id
    ) ev ON TRUE
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS comments_count
      FROM support_ticket_comments c
      WHERE c.ticket_id = t.id
    ) cm ON TRUE
    LEFT JOIN LATERAL (
      SELECT a.id, a.drive_file_id, a.drive_url, a.file_name, a.mime_type, a.file_size_bytes, a.created_at
      FROM support_ticket_attachments a
      WHERE a.ticket_id = t.id
      ORDER BY a.created_at DESC
      LIMIT 1
    ) att ON TRUE
    LEFT JOIN LATERAL (
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', a.id,
            'drive_file_id', a.drive_file_id,
            'drive_url', a.drive_url,
            'file_name', a.file_name,
            'mime_type', a.mime_type,
            'file_size_bytes', a.file_size_bytes,
            'created_at', a.created_at
          ) ORDER BY a.created_at, a.id
        ),
        '[]'::jsonb
      ) AS evidence_photos
      FROM support_ticket_attachments a
      WHERE a.ticket_id = t.id
    ) att_list ON TRUE
    ${whereClause}
    ORDER BY
      CASE t.priority
        WHEN 'critica' THEN 0
        WHEN 'alta' THEN 1
        WHEN 'media' THEN 2
        ELSE 3
      END,
      t.created_at DESC
    ${extraOrder}
  `;
}

function buildWorkspaceFilters({ status, ticket_type, q, priority, assigned_ti_user_id }) {
  const filters = [];
  const values = [];

  const normalizedStatus = normalizeStatus(status);
  if (normalizedStatus && TICKET_STATUSES.has(normalizedStatus)) {
    values.push(normalizedStatus);
    filters.push(`t.status = $${values.length}`);
  }

  if (ticket_type && TICKET_TYPES.has(normalize(ticket_type))) {
    values.push(normalize(ticket_type));
    filters.push(`t.ticket_type = $${values.length}`);
  }

  if (priority && TICKET_PRIORITIES.has(normalize(priority))) {
    values.push(normalize(priority));
    filters.push(`t.priority = $${values.length}`);
  }

  const normalizedAssignedId = Number(assigned_ti_user_id);
  if (Number.isInteger(normalizedAssignedId) && normalizedAssignedId > 0) {
    values.push(normalizedAssignedId);
    filters.push(`t.assigned_ti_user_id = $${values.length}`);
  }

  if (q && String(q).trim()) {
    values.push(`%${String(q).trim()}%`);
    filters.push(`(t.code ILIKE $${values.length} OR t.title ILIKE $${values.length} OR rq.fullname ILIKE $${values.length})`);
  }

  return {
    whereClause: filters.length ? `WHERE ${filters.join(" AND ")}` : "",
    values,
  };
}

async function createTicket({ requester, payload, evidencePhotos = [] }) {
  await ensureSupportSchema();
  const validated = validateCreatePayload(payload);
  const validEvidencePhotos = validateEvidencePhotos(evidencePhotos);
  const sla = await buildSla(validated.ticket_type, validated.priority);
  // Plazo en horario laboral: no corre de noche, fines de semana ni feriados.
  const dueAt = sla ? addBusinessHours(new Date(), sla.resolutionHours) : null;
  const client = await db.getClient();

  try {
    await client.query("BEGIN");

    const { rows } = await client.query(
      `
        INSERT INTO support_tickets (
          requester_id, ticket_type, title, description, priority,
          impact, urgency, category, subcategory,
          first_response_due_at, resolution_due_at, status
        )
        VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9,
          $10::timestamptz,
          $10::timestamptz,
          'abierto'
        )
        RETURNING *
      `,
      [
        requester.id,
        validated.ticket_type,
        validated.title,
        validated.description,
        validated.priority,
        validated.impact,
        validated.urgency,
        validated.category,
        validated.subcategory,
        dueAt ? dueAt.toISOString() : null,
      ]
    );

    const created = rows[0];
    const ticketCode = `TK-${String(created.id).padStart(6, "0")}`;

    const updateCode = await client.query(
      `UPDATE support_tickets SET code = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [created.id, ticketCode]
    );

    for (const [index, evidencePhoto] of validEvidencePhotos.entries()) {
      await storeTicketEvidencePhoto({
        client,
        ticketId: created.id,
        ticketCode,
        requester,
        file: evidencePhoto,
        sequence: index + 1,
      });
    }

    await createEvent(client, {
      ticketId: created.id,
      actorUserId: requester.id,
      eventType: "created",
      newStatus: "abierto",
      comment: "Ticket creado por solicitante",
    });

    const tiUsers = await getTIUsers(client);
    await client.query("COMMIT");

    const ticket = updateCode.rows[0];
    const tiUserIds = tiUsers.map((u) => u.id).filter((id) => Number(id) !== Number(requester.id));

    await notifyUsers({
      userIds: [requester.id],
      title: `Ticket ${ticket.code} creado`,
      message: `Tu ticket fue registrado y enviado a TI. ${describeDueForRequester(ticket.resolution_due_at)}`,
      source: "support_tickets.created",
      priority: 1,
      meta: { ticket_id: ticket.id, ticket_code: ticket.code },
    });

    await notifyUsers({
      userIds: tiUserIds,
      title: `Nuevo ticket ${ticket.code}`,
      message: `${requester.fullname || requester.email} registro un ${ticket.ticket_type}.`,
      source: "support_tickets.incoming",
      priority: validated.priority === "critica" ? 3 : validated.priority === "alta" ? 2 : 1,
      meta: {
        ticket_id: ticket.id,
        ticket_code: ticket.code,
        requester_id: requester.id,
        target_path: `/dashboard/ti/workspace?ticketId=${ticket.id}`,
      },
    });

    const { rows: hydratedRows } = await db.query(
      workspaceBaseSelect("WHERE t.id = $1", "LIMIT 1"),
      [ticket.id]
    );

    return hydratedRows[0] ? mapRow(hydratedRows[0]) : ticket;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function listMyTickets(userId) {
  await ensureSupportSchema();
  const { rows } = await db.query(
    workspaceBaseSelect("WHERE t.requester_id = $1", "LIMIT 200"),
    [userId]
  );
  return rows.map(mapRow);
}

async function listWorkspaceTickets(filters) {
  await ensureSupportSchema();
  const { whereClause, values } = buildWorkspaceFilters(filters || {});
  const { rows } = await db.query(
    workspaceBaseSelect(whereClause, "LIMIT 500"),
    values
  );
  return rows.map(mapRow);
}

async function getWorkspaceKpis(filters) {
  await ensureSupportSchema();
  const { whereClause, values } = buildWorkspaceFilters(filters || {});
  const { rows } = await db.query(
    `
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE t.status IN ('abierto', 'reabierto'))::int AS abiertos,
        COUNT(*) FILTER (WHERE t.status = 'triage')::int AS triage,
        COUNT(*) FILTER (WHERE t.status = 'en_progreso')::int AS en_progreso,
        COUNT(*) FILTER (WHERE t.status = 'en_espera')::int AS en_espera,
        COUNT(*) FILTER (WHERE t.status IN ('resuelto', 'cerrado'))::int AS terminados,
        COUNT(*) FILTER (
          WHERE t.first_response_at IS NULL
            AND t.first_response_due_at IS NOT NULL
            AND NOW() > t.first_response_due_at
        )::int AS response_overdue,
        COUNT(*) FILTER (
          WHERE t.resolved_at IS NULL
            AND t.resolution_due_at IS NOT NULL
            AND NOW() > t.resolution_due_at
        )::int AS resolution_overdue,
        ROUND(
          AVG(EXTRACT(EPOCH FROM (t.first_response_at - t.created_at)) / 60.0)
          FILTER (WHERE t.first_response_at IS NOT NULL),
          2
        ) AS avg_response_minutes,
        ROUND(
          AVG(EXTRACT(EPOCH FROM (COALESCE(t.resolved_at, NOW()) - t.created_at)) / 60.0)
          FILTER (WHERE t.status IN ('resuelto', 'cerrado')),
          2
        ) AS avg_cycle_minutes,
        ROUND(
          AVG(EXTRACT(EPOCH FROM (COALESCE(t.resolved_at, NOW()) - COALESCE(ev.first_in_progress_at, t.first_response_at, t.created_at))) / 60.0)
          FILTER (WHERE t.status IN ('resuelto', 'cerrado')),
          2
        ) AS avg_delivery_minutes
      FROM support_tickets t
      JOIN users rq ON rq.id = t.requester_id
      LEFT JOIN LATERAL (
        SELECT MIN(e.created_at) FILTER (WHERE e.new_status = 'en_progreso') AS first_in_progress_at
        FROM support_ticket_events e
        WHERE e.ticket_id = t.id
      ) ev ON TRUE
      ${whereClause}
    `,
    values
  );

  const row = rows[0] || {};
  return {
    total: Number(row.total || 0),
    abiertos: Number(row.abiertos || 0),
    triage: Number(row.triage || 0),
    en_progreso: Number(row.en_progreso || 0),
    en_espera: Number(row.en_espera || 0),
    terminados: Number(row.terminados || 0),
    response_overdue: Number(row.response_overdue || 0),
    resolution_overdue: Number(row.resolution_overdue || 0),
    avg_response_minutes: toNumber(row.avg_response_minutes),
    avg_cycle_minutes: toNumber(row.avg_cycle_minutes),
    avg_delivery_minutes: toNumber(row.avg_delivery_minutes),
  };
}

// Avance visible para el solicitante (mensaje + % opcional). Solo TI; queda como evento 'progress' del historial,
// cuenta como respuesta de TI y avisa al solicitante.
async function postTicketProgress({ ticketId, message, progressPct, actorUser }) {
  await ensureSupportSchema();
  if (!isTIUser(actorUser)) {
    const err = new Error("Solo TI puede publicar avances");
    err.status = 403;
    throw err;
  }
  const text = String(message || "").trim();
  if (text.length < 5) {
    const err = new Error("Describe el avance (minimo 5 caracteres)");
    err.status = 400;
    throw err;
  }
  const hasPct = progressPct !== undefined && progressPct !== null && progressPct !== "";
  const pct = hasPct ? Number(progressPct) : null;
  if (hasPct && (!Number.isInteger(pct) || pct < 0 || pct > 100)) {
    const err = new Error("El porcentaje debe ser un entero entre 0 y 100");
    err.status = 400;
    throw err;
  }

  const client = await db.getClient();
  let ticket;
  try {
    await client.query("BEGIN");
    const previous = await getTicketBase(client, ticketId);
    if (previous.status === "cerrado") {
      const err = new Error("El ticket ya esta cerrado");
      err.status = 409;
      throw err;
    }
    const { rows } = await client.query(
      `UPDATE support_tickets
          SET progress_pct = COALESCE($2, progress_pct),
              last_progress_at = NOW(),
              last_progress_note = $3,
              first_response_at = COALESCE(first_response_at, NOW()),
              updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [ticketId, pct, text]
    );
    ticket = rows[0];
    await client.query(
      `INSERT INTO support_ticket_events (ticket_id, actor_user_id, event_type, comment, progress_pct)
       VALUES ($1, $2, 'progress', $3, $4)`,
      [ticketId, actorUser.id, text, pct]
    );
    await recalcSlaFlags(client, ticketId);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  await notifyUsers({
    userIds: [ticket.requester_id],
    title: `Avance en tu ticket ${ticket.code}${pct !== null ? ` (${pct} %)` : ""}`,
    message: text.slice(0, 160),
    source: "support_tickets.progress",
    priority: 1,
    meta: { ticket_id: ticket.id, ticket_code: ticket.code, progress_pct: pct },
  });
  return ticket;
}

async function listTicketEvents(ticketId, actorUser) {
  await ensureSupportSchema();
  const { isTi } = await getTicketForActor(ticketId, actorUser);
  // El solicitante no ve los movimientos de comentarios internos.
  const { rows } = await db.query(
    `
      SELECT e.*, u.fullname AS actor_name
      FROM support_ticket_events e
      LEFT JOIN users u ON u.id = e.actor_user_id
      WHERE e.ticket_id = $1
        ${isTi ? "" : "AND NOT (e.event_type = 'commented' AND e.comment = 'Comentario interno agregado')"}
      ORDER BY e.created_at DESC
      LIMIT 200
    `,
    [ticketId]
  );
  return rows.map(mapEventRow);
}

async function listTicketComments(ticketId, actorUser) {
  await ensureSupportSchema();
  const { isTi } = await getTicketForActor(ticketId, actorUser);
  const params = [ticketId];
  let visibilityFilter = "";
  if (!isTi) {
    params.push("public");
    visibilityFilter = `AND c.visibility = $${params.length}`;
  }

  const { rows } = await db.query(
    `
      SELECT
        c.*,
        u.fullname AS author_name,
        u.email AS author_email
      FROM support_ticket_comments c
      LEFT JOIN users u ON u.id = c.author_user_id
      WHERE c.ticket_id = $1
      ${visibilityFilter}
      ORDER BY c.created_at ASC
      LIMIT 500
    `,
    params
  );

  return rows.map(mapCommentRow);
}

async function addTicketComment({ ticketId, actorUser, message, visibility = "public" }) {
  await ensureSupportSchema();
  const { ticket, isTi } = await getTicketForActor(ticketId, actorUser);
  const text = String(message || "").trim();
  if (text.length < 2) {
    const err = new Error("Comentario demasiado corto");
    err.status = 400;
    throw err;
  }

  const normalizedVisibility = normalize(visibility || "public");
  if (!COMMENT_VISIBILITY.has(normalizedVisibility)) {
    const err = new Error("visibility invalida");
    err.status = 400;
    throw err;
  }

  if (!isTi && normalizedVisibility === "internal") {
    const err = new Error("No autorizado para comentarios internos");
    err.status = 403;
    throw err;
  }

  const client = await db.getClient();
  try {
    await client.query("BEGIN");

    const { rows } = await client.query(
      `
        INSERT INTO support_ticket_comments (ticket_id, author_user_id, visibility, message)
        VALUES ($1, $2, $3, $4)
        RETURNING *
      `,
      [ticketId, actorUser.id, normalizedVisibility, text]
    );

    if (isTi && !ticket.first_response_at) {
      await client.query(
        `
          UPDATE support_tickets
          SET first_response_at = NOW(), updated_at = NOW()
          WHERE id = $1
        `,
        [ticketId]
      );
    }

    await createEvent(client, {
      ticketId,
      actorUserId: actorUser.id,
      eventType: "commented",
      comment: normalizedVisibility === "internal" ? "Comentario interno agregado" : "Comentario agregado",
    });

    await recalcSlaFlags(client, ticketId);
    await client.query("COMMIT");

    const receivers = normalizedVisibility === "internal"
      ? [ticket.assigned_ti_user_id].filter(Boolean)
      : [ticket.requester_id, ticket.assigned_ti_user_id].filter(Boolean);

    await notifyUsers({
      userIds: receivers,
      title: `Nuevo comentario en ${ticket.code}`,
      message: text.slice(0, 120),
      source: "support_tickets.comment",
      priority: 1,
      meta: { ticket_id: ticket.id, ticket_code: ticket.code },
    });

    return rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function assignTicketToSelf({ ticketId, tiUser }) {
  await ensureSupportSchema();
  if (!isTIUser(tiUser)) {
    const err = new Error("Solo TI puede asignar tickets");
    err.status = 403;
    throw err;
  }

  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const before = await getTicketBase(client, ticketId);

    const updated = await client.query(
      `
        UPDATE support_tickets
        SET
          assigned_ti_user_id = $2,
          first_response_at = COALESCE(first_response_at, NOW()),
          status = CASE WHEN status IN ('abierto', 'reabierto') THEN 'triage' ELSE status END,
          updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `,
      [ticketId, tiUser.id]
    );

    await createEvent(client, {
      ticketId,
      actorUserId: tiUser.id,
      eventType: "assigned",
      oldStatus: before.status,
      newStatus: updated.rows[0].status,
      comment: `${tiUser.fullname || tiUser.email} tomo el ticket`,
    });

    await recalcSlaFlags(client, ticketId);
    await client.query("COMMIT");

    const ticket = updated.rows[0];
    await notifyUsers({
      userIds: [ticket.requester_id, tiUser.id],
      title: `Ticket ${ticket.code} asignado`,
      message: `${tiUser.fullname || tiUser.email} tomo el ticket para gestionarlo.`,
      source: "support_tickets.assigned",
      priority: 1,
      meta: { ticket_id: ticket.id, ticket_code: ticket.code },
    });

    return ticket;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function updateTicketStatus({ ticketId, status, comment, actorUser }) {
  await ensureSupportSchema();
  if (!isTIUser(actorUser)) {
    const err = new Error("Solo TI puede actualizar estados");
    err.status = 403;
    throw err;
  }

  const nextStatus = normalizeStatus(status);
  if (!TICKET_STATUSES.has(nextStatus)) {
    const err = new Error("Estado invalido");
    err.status = 400;
    throw err;
  }

  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const previous = await getTicketBase(client, ticketId);

    assertTransition(previous.status, nextStatus);
    if (nextStatus === "en_espera" && !String(comment || "").trim()) {
      const err = new Error("Debes ingresar el motivo de espera");
      err.status = 400;
      throw err;
    }

    const resolvedAtSQL = nextStatus === "reabierto"
      ? "NULL"
      : (nextStatus === "resuelto" || nextStatus === "cerrado" ? "COALESCE(resolved_at, NOW())" : "resolved_at");

    const { rows } = await client.query(
      `
        UPDATE support_tickets
        SET
          status = $2::varchar,
          assigned_ti_user_id = COALESCE(assigned_ti_user_id, $3::integer),
          first_response_at = CASE
            WHEN first_response_at IS NULL AND $2::varchar <> 'abierto' THEN NOW()
            ELSE first_response_at
          END,
          on_hold_reason = CASE
            WHEN $2::varchar = 'en_espera' THEN $4::text
            ELSE NULL
          END,
          resolved_at = ${resolvedAtSQL},
          closed_by_requester = CASE WHEN $2::varchar = 'reabierto' THEN FALSE ELSE closed_by_requester END,
          updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `,
      [ticketId, nextStatus, actorUser.id, comment ? String(comment).trim() : null]
    );

    await createEvent(client, {
      ticketId,
      actorUserId: actorUser.id,
      eventType: "status_changed",
      oldStatus: previous.status,
      newStatus: nextStatus,
      comment: comment || null,
    });

    if (nextStatus === "reabierto") {
      await client.query(
        `
          UPDATE support_tickets
          SET
            reopened_count = COALESCE(reopened_count, 0) + 1,
            last_reopened_at = NOW(),
            satisfaction_score = NULL,
            satisfaction_comment = NULL,
            updated_at = NOW()
          WHERE id = $1
        `,
        [ticketId]
      );
    }

    await recalcSlaFlags(client, ticketId);
    await client.query("COMMIT");

    const ticket = rows[0];
    await notifyUsers({
      userIds: [ticket.requester_id, ticket.assigned_ti_user_id].filter(Boolean),
      title: `Ticket ${ticket.code} actualizado`,
      message: `Estado actual: ${ticket.status.replace("_", " ")}.`,
      source: "support_tickets.status",
      priority: 1,
      meta: { ticket_id: ticket.id, ticket_code: ticket.code, new_status: ticket.status },
    });

    return ticket;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function closeTicketByRequester({ ticketId, requesterUser, comment }) {
  await ensureSupportSchema();
  const { ticket, isOwner } = await getTicketForActor(ticketId, requesterUser);
  if (!isOwner) {
    const err = new Error("Solo el solicitante puede cerrar");
    err.status = 403;
    throw err;
  }

  if (!["resuelto", "cerrado"].includes(ticket.status)) {
    const err = new Error("Solo se puede cerrar tickets resueltos o cerrados");
    err.status = 400;
    throw err;
  }

  const client = await db.getClient();
  try {
    await client.query("BEGIN");

    const { rows } = await client.query(
      `
        UPDATE support_tickets
        SET
          status = 'cerrado',
          closed_by_requester = TRUE,
          resolved_at = COALESCE(resolved_at, NOW()),
          updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `,
      [ticketId]
    );

    await createEvent(client, {
      ticketId,
      actorUserId: requesterUser.id,
      eventType: "closed_by_requester",
      oldStatus: ticket.status,
      newStatus: "cerrado",
      comment: comment || "Cerrado por solicitante",
    });

    await recalcSlaFlags(client, ticketId);
    await client.query("COMMIT");

    const closed = rows[0];
    await notifyUsers({
      userIds: [closed.assigned_ti_user_id].filter(Boolean),
      title: `Ticket ${closed.code} cerrado por solicitante`,
      message: comment || "El solicitante confirmo la solucion.",
      source: "support_tickets.closed_by_requester",
      priority: 1,
      meta: { ticket_id: closed.id, ticket_code: closed.code },
    });

    return closed;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function reopenTicket({ ticketId, actorUser, reason }) {
  await ensureSupportSchema();
  const { ticket, isOwner, isTi } = await getTicketForActor(ticketId, actorUser);
  if (!isOwner && !isTi) {
    const err = new Error("No autorizado");
    err.status = 403;
    throw err;
  }

  if (!["resuelto", "cerrado"].includes(ticket.status)) {
    const err = new Error("Solo tickets resueltos o cerrados pueden reabrirse");
    err.status = 400;
    throw err;
  }

  const client = await db.getClient();
  try {
    await client.query("BEGIN");

    const { rows } = await client.query(
      `
        UPDATE support_tickets
        SET
          status = 'reabierto',
          reopened_count = COALESCE(reopened_count, 0) + 1,
          last_reopened_at = NOW(),
          resolved_at = NULL,
          closed_by_requester = FALSE,
          satisfaction_score = NULL,
          satisfaction_comment = NULL,
          updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `,
      [ticketId]
    );

    await createEvent(client, {
      ticketId,
      actorUserId: actorUser.id,
      eventType: "reopened",
      oldStatus: ticket.status,
      newStatus: "reabierto",
      comment: reason || "Ticket reabierto",
    });

    await client.query("COMMIT");

    const reopened = rows[0];
    const tiUsers = await getTIUsers(db);
    const tiIds = tiUsers.map((u) => u.id);

    await notifyUsers({
      userIds: Array.from(new Set([reopened.requester_id, reopened.assigned_ti_user_id, ...tiIds].filter(Boolean))),
      title: `Ticket ${reopened.code} reabierto`,
      message: reason || "Se requiere una nueva revision.",
      source: "support_tickets.reopened",
      priority: reopened.priority === "critica" ? 3 : reopened.priority === "alta" ? 2 : 1,
      meta: { ticket_id: reopened.id, ticket_code: reopened.code, target_path: `/dashboard/ti/workspace?ticketId=${reopened.id}` },
    });

    return reopened;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function rateTicketSatisfaction({ ticketId, requesterUser, score, comment }) {
  await ensureSupportSchema();
  const { ticket, isOwner } = await getTicketForActor(ticketId, requesterUser);
  if (!isOwner) {
    const err = new Error("Solo el solicitante puede calificar");
    err.status = 403;
    throw err;
  }

  if (!["resuelto", "cerrado"].includes(ticket.status)) {
    const err = new Error("Solo tickets terminados pueden calificarse");
    err.status = 400;
    throw err;
  }

  const numericScore = Number(score);
  if (!Number.isInteger(numericScore) || numericScore < 1 || numericScore > 5) {
    const err = new Error("score debe ser entero entre 1 y 5");
    err.status = 400;
    throw err;
  }

  const { rows } = await db.query(
    `
      UPDATE support_tickets
      SET
        satisfaction_score = $2,
        satisfaction_comment = $3,
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `,
    [ticketId, numericScore, comment ? String(comment).trim() : null]
  );

  await notifyUsers({
    userIds: [ticket.assigned_ti_user_id].filter(Boolean),
    title: `CSAT ticket ${ticket.code}`,
    message: `Calificacion: ${numericScore}/5`,
    source: "support_tickets.csat",
    priority: 1,
    meta: { ticket_id: ticket.id, ticket_code: ticket.code, score: numericScore },
  });

  return rows[0];
}

module.exports = {
  TICKET_TYPES: Array.from(TICKET_TYPES),
  TICKET_PRIORITIES: Array.from(TICKET_PRIORITIES),
  TICKET_STATUSES: Array.from(TICKET_STATUSES),
  ALLOWED_LVL: Array.from(ALLOWED_LVL),
  TI_ROLES,
  isTIUser,
  derivePriority,
  createTicket,
  getTicketEvidenceFile,
  listMyTickets,
  listWorkspaceTickets,
  getWorkspaceKpis,
  listTicketEvents,
  listTicketComments,
  addTicketComment,
  assignTicketToSelf,
  updateTicketStatus,
  closeTicketByRequester,
  reopenTicket,
  rateTicketSatisfaction,
  listSlaPolicies,
  updateSlaPolicies,
  setTicketDueDate,
  postTicketProgress,
  getSlaInfo,
};
