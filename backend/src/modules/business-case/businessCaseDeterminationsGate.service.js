const db = require("../../config/db");
const logger = require("../../config/logger");
const { resolveExternalDriveIntegrity } = require("../../utils/documentHash");
const { drive } = require("../../utils/drive");
const { BusinessCasePermissions } = require("./businessCasePermissions");

const DETERMINATIONS_DEADLINE_HOURS = 48;
const DETERMINATIONS_DOCUMENT_VIEW_ROLES = new Set([
  "comercial",
  "acp_comercial",
  "jefe_comercial",
  "backoffice_comercial",
]);
const DETERMINATIONS_ALLOWED_UPLOAD_ROLES = new Set(["comercial"]);
const DETERMINATIONS_INSPECTION_REQUEST_ROLES = new Set([
  "comercial",
  "jefe_comercial",
  "acp_comercial",
  "backoffice_comercial",
]);
let determinationsDocsTableEnsured = false;

function normalizePurchaseType(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (["private_comodato", "comodato_privado"].includes(raw)) return "private_comodato";
  if (["public", "comodato_publico"].includes(raw)) return "public";
  if (raw.startsWith("private")) return "private_comodato";
  return "public";
}

// technicalEditors: quien puede editar determinaciones en fase technical_review.
// BUG corregido: la lista tenia "tecnico" (rol legacy, reemplazado por
// ing_servicio, que hoy es de solo visualizacion en BC) y le faltaba
// "jefe_servicio" (reemplazo real de jefe_tecnico) -- jefe_servicio recibia
// 403 al intentar cargar calibradores/controles/materiales por reactivo, su
// tarea principal. ing_servicio/esp_app quedan fuera a proposito (solo ven).
function getRoleConfig(businessCase = {}) {
  const normalizedType = normalizePurchaseType(businessCase?.bc_purchase_type);
  if (normalizedType === "private_comodato") {
    return {
      type: "private_comodato",
      commercialEditors: ["jefe_comercial", "backoffice_comercial"],
      technicalEditors: ["jefe_tecnico", "jefe_servicio"],
      notify: ["jefe_tecnico", "jefe_servicio"],
      label: "Compra privada comodato",
    };
  }
  return {
    type: "public",
    commercialEditors: ["jefe_comercial", "acp_comercial"],
    technicalEditors: ["jefe_tecnico", "jefe_servicio"],
    notify: ["jefe_tecnico", "jefe_servicio"],
    label: "Compra publica",
  };
}

function toDateOrNull(value) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toIsoOrNull(value) {
  return value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString() : null;
}

function phaseIsTechnicalReview(gatePhase, preflowPhase) {
  return String(gatePhase || "").trim().toLowerCase() === "technical_review"
    && String(preflowPhase || "").trim().toLowerCase() === "review";
}

function isUploadRole(role = "") {
  const normalized = BusinessCasePermissions.normalizeRole(String(role || "").toLowerCase());
  return DETERMINATIONS_ALLOWED_UPLOAD_ROLES.has(normalized);
}

async function ensureDeterminationsDocumentsTable() {
  if (determinationsDocsTableEnsured) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.bc_determinations_documents (
      id BIGSERIAL PRIMARY KEY,
      business_case_id UUID NOT NULL REFERENCES public.equipment_purchase_requests(id) ON DELETE CASCADE,
      file_name TEXT,
      mime_type TEXT,
      file_size_bytes BIGINT,
      drive_file_id TEXT,
      drive_link TEXT,
      document_hash_sha256 TEXT,
      uploaded_by_user_id INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
      uploaded_by_email TEXT,
      uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      is_current BOOLEAN NOT NULL DEFAULT true,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_bc_det_docs_case_uploaded
      ON public.bc_determinations_documents (business_case_id, uploaded_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_bc_det_docs_current
      ON public.bc_determinations_documents (business_case_id, is_current);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_bc_det_docs_current_per_case
      ON public.bc_determinations_documents (business_case_id)
      WHERE is_current = true;
    CREATE INDEX IF NOT EXISTS idx_bc_det_docs_hash
      ON public.bc_determinations_documents (document_hash_sha256);
  `);
  determinationsDocsTableEnsured = true;
}

async function getCurrentDocument(businessCaseId) {
  await ensureDeterminationsDocumentsTable();
  try {
    const { rows } = await db.query(
      `
      SELECT id, business_case_id, file_name, mime_type, file_size_bytes,
             drive_file_id, drive_link, document_hash_sha256,
             uploaded_by_user_id, uploaded_by_email, uploaded_at, metadata
      FROM bc_determinations_documents
      WHERE business_case_id = $1
        AND is_current = true
      ORDER BY uploaded_at DESC, id DESC
      LIMIT 1
      `,
      [businessCaseId],
    );
    return rows[0] || null;
  } catch (error) {
    if (error?.code === "42P01") return null;
    throw error;
  }
}

async function saveCurrentDocument({
  businessCaseId,
  fileName,
  mimeType,
  fileSizeBytes,
  driveFileId,
  driveLink,
  documentHashSha256,
  uploadedByUserId,
  uploadedByEmail,
  metadata = {},
}) {
  await ensureDeterminationsDocumentsTable();
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    await client.query(
      `
      UPDATE bc_determinations_documents
      SET is_current = false, updated_at = NOW()
      WHERE business_case_id = $1
        AND is_current = true
      `,
      [businessCaseId],
    );

    const { rows } = await client.query(
      `
      INSERT INTO bc_determinations_documents (
        business_case_id,
        file_name,
        mime_type,
        file_size_bytes,
        drive_file_id,
        drive_link,
        document_hash_sha256,
        uploaded_by_user_id,
        uploaded_by_email,
        uploaded_at,
        is_current,
        metadata,
        created_at,
        updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),true,$10::jsonb,NOW(),NOW()
      )
      RETURNING id, business_case_id, file_name, mime_type, file_size_bytes,
                drive_file_id, drive_link, document_hash_sha256,
                uploaded_by_user_id, uploaded_by_email, uploaded_at, metadata
      `,
      [
        businessCaseId,
        fileName || null,
        mimeType || null,
        Number.isFinite(Number(fileSizeBytes)) ? Number(fileSizeBytes) : null,
        driveFileId || null,
        driveLink || null,
        documentHashSha256 || null,
        uploadedByUserId || null,
        uploadedByEmail || null,
        JSON.stringify(metadata || {}),
      ],
    );
    await client.query("COMMIT");

    const newDoc = rows[0];

    // Si no hay hash pero hay file_id, intentar resolver integridad en segundo plano
    if (!documentHashSha256 && newDoc?.drive_file_id) {
      resolveExternalDriveIntegrity(newDoc.drive_file_id, drive)
        .then(async (result) => {
          if (result) {
            await db.query(
              `UPDATE bc_determinations_documents SET document_hash_sha256 = $1, metadata = jsonb_set(metadata, '{hash_algorithm}', $2) WHERE id = $3`,
              [result.hash, JSON.stringify(result.algorithm), newDoc.id],
            );
            logger.info({ fileId: newDoc.drive_file_id }, "Integridad resuelta para documento estadístico de BC");
          }
        })
        .catch((err) => logger.warn({ err }, "Error asíncrono resolviendo integridad de documento estadístico de BC"));
    }

    return newDoc || null;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function buildGateInfo({
  businessCase,
  role = "unknown",
  now = new Date(),
  currentDocument = null,
}) {
  const config = getRoleConfig(businessCase);
  const metadata = businessCase?.modern_bc_metadata && typeof businessCase.modern_bc_metadata === "object"
    ? businessCase.modern_bc_metadata
    : {};
  const rawGate = metadata?.determinations_gate && typeof metadata.determinations_gate === "object"
    ? metadata.determinations_gate
    : {};
  const metadataDocument = rawGate?.document && typeof rawGate.document === "object" ? rawGate.document : {};
  const document = currentDocument
    ? {
      name: currentDocument?.file_name || metadataDocument?.name || null,
      mime_type: currentDocument?.mime_type || metadataDocument?.mime_type || null,
      drive_file_id: currentDocument?.drive_file_id || metadataDocument?.drive_file_id || null,
      drive_link: currentDocument?.drive_link || metadataDocument?.drive_link || null,
      uploaded_at: currentDocument?.uploaded_at || metadataDocument?.uploaded_at || null,
      uploaded_by_email: currentDocument?.uploaded_by_email || metadataDocument?.uploaded_by_email || null,
      uploaded_by_id: currentDocument?.uploaded_by_user_id || metadataDocument?.uploaded_by_id || null,
      file_size_bytes: currentDocument?.file_size_bytes || null,
      document_hash_sha256: currentDocument?.document_hash_sha256 || null,
    }
    : metadataDocument;

  const uploadedAt = toDateOrNull(rawGate?.enabled_at || document?.uploaded_at || null);
  const phase = String(rawGate?.phase || "commercial_input").trim().toLowerCase();
  const metadataPreflow = businessCase?.modern_bc_metadata && typeof businessCase.modern_bc_metadata === "object"
    ? businessCase.modern_bc_metadata
    : {};
  const preflowPhase = String(metadataPreflow?.preflow_phase || "").trim().toLowerCase();
  const preflowReviewDeadlineAt = toDateOrNull(metadataPreflow?.preflow_review_deadline_at || null);
  const rawDeadlineAt = toDateOrNull(rawGate?.deadline_at || null)
    || (uploadedAt ? new Date(uploadedAt.getTime() + DETERMINATIONS_DEADLINE_HOURS * 60 * 60 * 1000) : null);
  // La ventana visible para Jefe de Servicio pertenece al preflow de revisión.
  // Usar también el deadline interno de determinaciones permitía que ambos SLA
  // quedaran desalineados y mantuvieran activa la sincronización después del vencimiento.
  const usesTechnicalPreflowSla = phaseIsTechnicalReview(rawGate?.phase, preflowPhase);
  const deadlineAt = usesTechnicalPreflowSla && preflowReviewDeadlineAt
    ? preflowReviewDeadlineAt
    : rawDeadlineAt;
  const hasDocument = Boolean(document?.drive_file_id || document?.drive_link);
  const enabled = Boolean(rawGate?.enabled && hasDocument && uploadedAt);
  const rawSectionLocks = rawGate?.section_locks && typeof rawGate.section_locks === "object"
    ? rawGate.section_locks
    : {};
  // Las 4 subsecciones bloqueadas = determinaciones cerrada, aunque la fase no
  // haya pasado a "locked" (BC atascados antes del cierre automatico).
  const quantitiesLocked = Boolean(
    rawGate?.quantities_locked
    || phase === "locked"
    || ["reactivos", "controles", "calibradores", "materiales"].every((key) => rawSectionLocks[key] === true),
  );
  const sectionLocks = {
    reactivos: Boolean(rawSectionLocks.reactivos || phase === "technical_review" || phase === "locked"),
    controles: Boolean(rawSectionLocks.controles || phase === "locked"),
    calibradores: Boolean(rawSectionLocks.calibradores || phase === "locked"),
    materiales: Boolean(rawSectionLocks.materiales || phase === "locked"),
  };
  const unlockRequests = Array.isArray(rawGate?.unlock_requests)
    ? rawGate.unlock_requests
      .filter((entry) => entry && typeof entry === "object")
      .map((entry) => ({
        id: entry.id || null,
        subsection: entry.subsection || null,
        status: entry.status || "pending",
        requestedAt: entry.requested_at || null,
        requestedByEmail: entry.requested_by_email || null,
        requestedByRole: entry.requested_by_role || null,
        reason: entry.reason || "",
        resolvedAt: entry.resolved_at || null,
        resolvedByEmail: entry.resolved_by_email || null,
        resolutionNotes: entry.resolution_notes || "",
      }))
    : [];
  // Con la fase ya cerrada (quantities_locked), el SLA dejo de aplicar -- sin
  // este corte, expiredByTime se recalculaba en vivo contra un deadline_at
  // que ya nadie mueve y "Ventana vencida" quedaba en true para siempre
  // aunque jefe_servicio ya hubiera bloqueado y cerrado determinaciones.
  const expiredByTime = !quantitiesLocked && Boolean(deadlineAt && deadlineAt.getTime() < now.getTime());
  const expiredByFlag = !quantitiesLocked && Boolean(rawGate?.is_expired);
  const expired = expiredByTime || expiredByFlag;
  const technicalSlaExpired = usesTechnicalPreflowSla && expired;
  const normalizedRole = BusinessCasePermissions.normalizeRole(String(role || "").toLowerCase());
  const editorsByPhase = phase === "technical_review"
    ? config.technicalEditors
    : phase === "locked"
      ? []
      : config.commercialEditors;
  const canUpload = isUploadRole(normalizedRole);
  const canViewDocument = hasDocument && (
    canUpload ||
    DETERMINATIONS_DOCUMENT_VIEW_ROLES.has(normalizedRole)
  );
  // El vencimiento de SLA (expired/technicalSlaExpired) ya no desactiva la
  // edicion -- solo se expone como aviso (ver isExpired/extensionRequired
  // mas abajo). Generaba deadlocks reales cuando nadie pedia la prorroga a
  // tiempo (BC 0ae62377-...).
  const canEditDeterminations = enabled && !quantitiesLocked && editorsByPhase.includes(normalizedRole);
  const canRequestInspection = enabled && hasDocument && DETERMINATIONS_INSPECTION_REQUEST_ROLES.has(normalizedRole);

  return {
    enabledForBusinessCase: true,
    workflowType: config.type,
    workflowLabel: config.label,
    requiresDocument: true,
    phase,
    quantitiesLocked,
    sectionLocks,
    unlockRequests,
    documentUploaded: hasDocument,
    enabledAt: toIsoOrNull(uploadedAt),
    deadlineAt: toIsoOrNull(deadlineAt),
    remainingMs: deadlineAt ? Math.max(0, deadlineAt.getTime() - now.getTime()) : null,
    isExpired: expired,
    technicalSlaExpired,
    extensionRequired: technicalSlaExpired,
    extensionHours: technicalSlaExpired ? 24 : null,
    editors: editorsByPhase,
    notificationsTargetRoles: config.notify,
    permissions: {
      canUploadDocument: canUpload,
      canViewDocument,
      canEditDeterminations,
      canRequestInspection,
    },
    document: hasDocument
      ? {
        name: document?.name || null,
        mimeType: document?.mime_type || null,
        driveFileId: document?.drive_file_id || null,
        driveLink: document?.drive_link || null,
        uploadedAt: toIsoOrNull(toDateOrNull(document?.uploaded_at)),
        uploadedByEmail: document?.uploaded_by_email || null,
        uploadedById: document?.uploaded_by_id || null,
        fileSizeBytes: document?.file_size_bytes || null,
        documentHashSha256: document?.document_hash_sha256 || null,
      }
      : null,
  };
}

function assertCanEditDeterminationsOrThrow(gate) {
  if (gate?.quantitiesLocked) {
    const error = new Error("Las cantidades de determinaciones estan bloqueadas. Solicita reapertura a Jefe Comercial.");
    error.status = 409;
    error.code = "DETERMINATIONS_QUANTITIES_LOCKED";
    throw error;
  }
  if (!gate?.documentUploaded) {
    const error = new Error("Debe cargarse el documento estadistico antes de editar determinaciones.");
    error.status = 409;
    error.code = "DETERMINATIONS_STAT_DOC_REQUIRED";
    throw error;
  }
  // El vencimiento de la ventana SLA (48h Jefe de Servicio / prorroga 24h) ya
  // NO bloquea la edicion/sincronizacion -- generaba deadlocks reales cuando
  // nadie solicitaba la prorroga a tiempo (BC 0ae62377-...). gate.isExpired y
  // gate.extensionRequired se siguen calculando y exponiendo para que el
  // frontend muestre un aviso, pero ya no se lanza excepcion aqui.
  if (!gate?.permissions?.canEditDeterminations) {
    const error = new Error("No tienes permisos para editar determinaciones en este flujo.");
    error.status = 403;
    error.code = "DETERMINATIONS_ROLE_NOT_ALLOWED";
    throw error;
  }
}

module.exports = {
  DETERMINATIONS_DEADLINE_HOURS,
  isUploadRole,
  getRoleConfig,
  getCurrentDocument,
  saveCurrentDocument,
  buildGateInfo,
  assertCanEditDeterminationsOrThrow,
};
