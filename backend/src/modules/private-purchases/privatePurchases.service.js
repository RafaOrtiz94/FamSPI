/**
 * Private Purchases Service
 *
 * Servicio principal para gestion de compras privadas.
 * Maneja creacion, transiciones de estado y operaciones del workflow.
 */

const db = require("../../config/db");
const logger = require("../../config/logger");
const { PrivatePurchaseStateMachine, PRIVATE_PURCHASE_STATES, FLOW_TYPES } = require('./privatePurchaseStateMachine');
const notificationManager = require('../notifications/notificationManager');
const { createDeliveryEvents } = require('../calendar/calendar.service');
const { createAllDayEvent } = require("../../utils/calendar");
const { uploadBase64File, ensureFolder, drive } = require("../../utils/drive");
const { resolveExternalDriveIntegrity } = require("../../utils/documentHash");
const { sendAndArchive: sendAndArchiveEmail } = require("../../utils/emailArchive");
const processNotesService = require("../process-notes/processNotes.service");

// Todo correo del expediente queda tambien como nota del proceso (best-effort, nunca lanza).
const sendAndArchive = async (args) => {
  const result = await sendAndArchiveEmail(args);
  await processNotesService.recordOutboundEmail({
    entityType: "private_purchase",
    entityId: args.request?.id,
    author: args.user,
    to: args.to,
    cc: args.cc,
    subject: args.subject,
    html: args.html,
    rfc822MessageIds: [result?.messageId],
  });
  return result;
};
const { renderProviderEmail } = require("../../utils/emailTemplate");
const businessCaseService = require('../business-case/businessCase.service');
const { getPurchaseBusinessCaseGate } = require('../business-case/businessCasePurchaseGate.service');
const {
  SITE_INSPECTION_RESULT,
  SITE_INSPECTION_STATUS,
  normalizeDateOnlyInput,
  normalizeInspectionResult,
  getSiteInspectionState,
  createSiteInspectionError,
  assertFollowUpDateConsistency,
  buildFst07Visit,
  fst07DocumentArgs,
} = require("../servicio/siteInspectionRules.service");
const { generateFst07PdfBuffer, buildFst07FileName, resolveSignedFst07Upload } = require("../servicio/fst07Pdf.service");
const { trackFst07WorkflowDocument } = require("../servicio/fst07.service");
const { generateFst14PdfBuffer, buildFst14FileName, uploadFst14Photos } = require("../servicio/fst14Pdf.service");
const { trackFst14WorkflowDocument, trackFst10WorkflowDocument } = require("../servicio/fst14.service");
const {
  normalizeInstallationWorkflowState,
  buildDispatchRequestPatch,
  buildLogisticsValidationPatch,
  buildVisualReceptionPatch,
  buildInstallationCompletionPatch,
  buildVerificationDecisionPatch,
  buildVerificationRemediationPatch,
  appendVerificationAttempt,
  buildCuProviderReportPatch,
  computeInstallationClosureGate,
  enrichInstallationWorkflowWithGate,
  createInstallationWorkflowError,
} = require("../servicio/installationWorkflow.service");
const {
  createRequest: createServiceRequest,
  addDriveAttachment,
  markRequestCompleted,
} = require("../requests/requests.service");
const crmPurchaseSyncService = require("../crm-fam/crmPurchaseSync.service");
const { renderFst10Draft } = require("../servicio/fst10Document.service");

const driveLink = (fileId) => (fileId ? `https://drive.google.com/file/d/${fileId}/view` : null);

const RESERVATION_VALIDITY_DAYS        = 15;
const RESERVATION_REMINDER_DAYS_BEFORE = 3;
const RESERVATION_REMINDER_OFFSET_DAYS = RESERVATION_VALIDITY_DAYS - RESERVATION_REMINDER_DAYS_BEFORE; // = 12
const PRIVATE_OFFER_KIND_CANONICAL_MAP = Object.freeze({
  venta: "venta",
  comodato: "comodato",
  alquiler: "alquiler",
  prestamo: "alquiler",
  alquiler_transferencia_dominio: "alquiler_transferencia_dominio",
  alquiler_con_transferencia_de_dominio: "alquiler_transferencia_dominio"
});
const PRIVATE_OFFER_KIND_ALLOWED = Object.freeze([
  "venta",
  "comodato",
  "alquiler",
  "alquiler_transferencia_dominio",
]);
const PRIVATE_CHECKLIST_ITEM_LABELS = {
  client_data_complete: "Datos del cliente completos",
  equipment_defined: "Equipos definidos",
  availability_email_sent: "Correo de disponibilidad enviado al proveedor",
  provider_response_registered: "Respuesta del proveedor registrada",
  business_case_created: "Business Case creado",
  offer_uploaded: "Oferta cargada",
  signed_offer_uploaded: "Oferta firmada del cliente cargada",
  client_registered: "Cliente registrado",
  inspection_requested: "Inspección de ambiente solicitada",
  inspection_act_uploaded: "Acta de inspección cargada",
  inspection_window_defined: "Ventana de inspección definida",
  inspection_date_coordinated: "Fecha de inspección coordinada",
  lopdp_approved: "Aprobación LOPDP confirmada",
  client_id_uploaded: "Documento de identificación del cliente cargado",
  contract_draft_uploaded: "Contrato borrador cargado",
  contract_client_signed_uploaded: "Contrato firmado por cliente cargado",
  inspection_site_compliant: "Sitio conforme para instalación (F.ST-07)",
  equipment_arrived: "Equipo marcado como arribado",
  delivery_dates_submitted: "Fechas de entrega registradas",
};

const formatEquipmentList = (equipment = []) => {
  return equipment
    .map((item) => {
      const typeLabel = item.type === "cu" ? " (CU)" : item.type === "new_import" ? " (Nuevo para importación)" : item.type === "installed_client" ? " (Instalado en cliente)" : " (Nuevo)";
      const name = item.name || item.sku || "Equipo";
      return `- ${name}${typeLabel}`;
    })
    .join("<br>");
};

const toIsoDate = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
};

const addDaysIso = (days = 0) => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + Number(days || 0));
  return toIsoDate(date);
};
const TECHNICAL_DAILY_CAPACITY = Number.parseInt(process.env.TECHNICAL_DAILY_CAPACITY || "3", 10);
let privateSiteInspectionColumnsReady = false;
let privateInstallationWorkflowColumnsReady = false;
// BC-17: paused_reason column
let privatePausedReasonColumnReady = false;
// extra JSONB column (metadata auxiliar)
let privateExtraColumnReady = false;
// provider contract columns (188)
let privateProviderContractColumnsReady = false;

const ensurePrivatePausedReasonColumn = async () => {
  if (privatePausedReasonColumnReady) return;
  await db.query(`
    ALTER TABLE private_purchase_requests
      ADD COLUMN IF NOT EXISTS paused_reason TEXT DEFAULT NULL
  `);
  await db.query(
    `CREATE INDEX IF NOT EXISTS idx_private_purchase_paused_reason
      ON private_purchase_requests (paused_reason)
      WHERE paused_reason IS NOT NULL`,
  );
  privatePausedReasonColumnReady = true;
};

const ensurePrivateSiteInspectionColumns = async () => {
  if (privateSiteInspectionColumnsReady) return;
  await db.query(`
    ALTER TABLE private_purchase_requests
      ADD COLUMN IF NOT EXISTS site_inspection JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS site_inspection_status TEXT,
      ADD COLUMN IF NOT EXISTS site_inspection_result TEXT,
      ADD COLUMN IF NOT EXISTS site_inspection_follow_up_date DATE,
      ADD COLUMN IF NOT EXISTS site_inspection_report_document_id TEXT,
      ADD COLUMN IF NOT EXISTS site_inspection_report_link TEXT,
      ADD COLUMN IF NOT EXISTS site_inspection_report_generated_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS site_inspection_ready_for_installation BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS site_inspection_requires_reinspection BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS site_inspection_updated_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS site_inspection_updated_by INTEGER,
      ADD COLUMN IF NOT EXISTS site_inspection_updated_by_email TEXT;
  `);
  await db.query(
    `CREATE INDEX IF NOT EXISTS idx_private_purchase_site_inspection_status
      ON private_purchase_requests (site_inspection_status, site_inspection_ready_for_installation)`,
  );
  privateSiteInspectionColumnsReady = true;
};

const ensurePrivateInstallationWorkflowColumns = async () => {
  if (privateInstallationWorkflowColumnsReady) return;
  await db.query(`
    ALTER TABLE private_purchase_requests
      ADD COLUMN IF NOT EXISTS installation_workflow JSONB NOT NULL DEFAULT '{}'::jsonb
  `);
  await db.query(
    `CREATE INDEX IF NOT EXISTS idx_private_purchase_installation_workflow
      ON private_purchase_requests USING GIN (installation_workflow)`,
  );
  privateInstallationWorkflowColumnsReady = true;
};

const ensurePrivateExtraColumn = async () => {
  if (privateExtraColumnReady) return;
  await db.query(`
    ALTER TABLE private_purchase_requests
      ADD COLUMN IF NOT EXISTS extra JSONB NOT NULL DEFAULT '{}'::jsonb
  `);
  privateExtraColumnReady = true;
};

const ensurePrivateProviderContractColumns = async () => {
  if (privateProviderContractColumnsReady) return;
  await db.query(`
    ALTER TABLE private_purchase_requests
      ADD COLUMN IF NOT EXISTS provider_contract_received_at  TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS provider_contract_received_by  INTEGER,
      ADD COLUMN IF NOT EXISTS provider_contract_document_id  TEXT,
      ADD COLUMN IF NOT EXISTS provider_contract_uploaded_at  TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS provider_contract_uploaded_by  INTEGER
  `);
  privateProviderContractColumnsReady = true;
};

class PrivatePurchasesService {
  _normalizeAvailabilityType(value) {
    const raw = String(value || '').trim().toLowerCase();
    if (!raw) return null;
    if (['new', 'new_available', 'nuevo', 'disponible_nuevo'].includes(raw)) return 'new_available';
    if (['cu', 'cu_available', 'condicion_uso', 'used'].includes(raw)) return 'cu_available';
    if (['import_new', 'new_import', 'import_available', 'importacion'].includes(raw)) return 'import_available';
    if (['none', 'not_available', 'unavailable', 'reject'].includes(raw)) return 'not_available';
    return raw;
  }

  _isRequestedTypeEquivalent(requestedType, availableType) {
    const requested = this._normalizeAvailabilityType(requestedType);
    const available = this._normalizeAvailabilityType(availableType);
    if (!available || available === 'not_available') return false;
    if (!requested) return true;
    return requested === available;
  }

  async _ensureReservationForPurchase(purchaseId, user, purchase, acceptedItems = []) {
    if (!purchase?.provider_email) return;
    if (purchase?.reservation_email_sent_at) return;
    if (!Array.isArray(acceptedItems) || acceptedItems.length === 0) return;

    const folderId = await this._ensureDriveFolder(purchaseId, purchase.client_snapshot, purchase.drive_folder_id);
    const reservationClientName = purchase.client_snapshot?.commercial_name || purchase.client_snapshot?.name || "Cliente pendiente";
    const reservationHtml = renderProviderEmail({
      title: "Confirmación de reserva de equipos",
      bodyHtml: `
        <p>Solicitamos reservar los equipos cotizados para ${reservationClientName}.</p>
        <p>Confirmamos reserva para:</p>
        ${formatEquipmentList(acceptedItems)}
      `,
      user,
    });
    const { fileId: reservationFileId, threadId, lastMessageId } = await sendAndArchive({
      user,
      to: purchase.provider_email,
      subject: `${purchase.provider_email_thread_id ? "Re: " : ""}Solicitud de disponibilidad - ${reservationClientName}`,
      html: reservationHtml,
      folderId,
      prefix: 'reserva',
      request: {
        id: purchaseId,
        client_name: purchase.client_snapshot?.commercial_name || purchase.client_snapshot?.name || 'Cliente',
        provider_email: purchase.provider_email,
        equipment: acceptedItems,
      },
      actionLabel: 'Confirmacion de reserva',
      threadContext: {
        threadId: purchase.provider_email_thread_id,
        lastMessageId: purchase.provider_email_last_message_id,
      },
    });

    const reservationExpiresAt = new Date();
    reservationExpiresAt.setDate(reservationExpiresAt.getDate() + RESERVATION_VALIDITY_DAYS);
    const reminderDate = new Date();
    reminderDate.setDate(reminderDate.getDate() + RESERVATION_REMINDER_OFFSET_DAYS); // dia 12

    const acpEmail = purchase?.provider_response?.actor?.email || user?.email || null;
    let calendarEvent = {};
    try {
      calendarEvent = await createAllDayEvent({
        summary: `⚠️ Reserva por vencer — ${purchase.client_snapshot?.commercial_name || purchase.client_snapshot?.name || 'Cliente'}`,
        description: `La reserva vence el ${reservationExpiresAt.toLocaleDateString('es-EC')}. Confirma proforma firmada o renueva la reserva.`,
        date: reminderDate,
        attendees: [acpEmail].filter(Boolean),
      });
    } catch (calendarError) {
      logger.warn('[FLOW_PRIVADA][BE][ACP][RESERVATION][CALENDAR_WARN]', calendarError.message);
    }

    await db.query(
      `UPDATE private_purchase_requests
          SET reservation_email_sent_at     = NOW(),
              reservation_expires_at        = $2,
              reservation_email_file_id     = $3,
              reservation_calendar_event_id = $4,
              reservation_calendar_event_link = $5,
              provider_email_thread_id = $6,
              provider_email_last_message_id = $7,
              updated_at = NOW()
        WHERE id = $1`,
      [
        purchaseId,
        reservationExpiresAt,
        reservationFileId,
        calendarEvent?.id || null,
        calendarEvent?.htmlLink || null,
        threadId,
        lastMessageId,
      ],
    );
  }

  _normalizeStatusFilter(rawStatus) {
    const normalized = String(rawStatus || "").trim().toLowerCase();
    if (!normalized) return null;
    if (!Object.values(PRIVATE_PURCHASE_STATES).includes(normalized)) {
      const error = new Error(`Estado inválido para filtro: ${rawStatus}`);
      error.status = 400;
      error.code = 'INVALID_STATUS_FILTER';
      throw error;
    }
    return normalized;
  }

  _normalizeOfferKind(rawOfferKind, { allowLegacyAlias = true } = {}) {
    const normalized = String(rawOfferKind || "")
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");
    if (!normalized) return "venta";
    if (allowLegacyAlias && PRIVATE_OFFER_KIND_CANONICAL_MAP[normalized]) {
      return PRIVATE_OFFER_KIND_CANONICAL_MAP[normalized];
    }
    return PRIVATE_OFFER_KIND_ALLOWED.includes(normalized) ? normalized : null;
  }

  _normalizeOfferKindsInRows(rows = []) {
    const list = Array.isArray(rows) ? rows : [rows];
    list.forEach((row) => {
      if (!row || typeof row !== "object") return;
      row.offer_kind = this._normalizeOfferKind(row.offer_kind, { allowLegacyAlias: true }) || row.offer_kind;
    });
  }

  _inspectionHandledByBusinessCase(_row = {}) {
    return false;
  }

  _getUserRoles(user) {
    const candidates = [];
    if (Array.isArray(user?.role)) {
      candidates.push(...user.role);
    } else if (user?.role) {
      candidates.push(user.role);
    }
    if (Array.isArray(user?.roles)) {
      candidates.push(...user.roles);
    }
    if (user?.scope) {
      candidates.push(user.scope);
    }
    return Array.from(
      new Set(
        candidates
          .flatMap((value) => String(value || "").split(/[,\s]+/))
          .map((role) => role.trim().toLowerCase())
          .filter(Boolean)
      )
    );
  }

  _hasRoleToken(user, token) {
    if (!token) return false;
    const tokenText = String(token).toLowerCase();
    return this._getUserRoles(user).some((role) => role.includes(tokenText));
  }

  _hasAnyRoleToken(user, tokens = []) {
    return tokens.some((token) => this._hasRoleToken(user, token));
  }

  // BC-17: lanza 423 si el expediente está pausado por apelación de factibilidad
  async _assertNotPaused(purchaseId) {
    await ensurePrivatePausedReasonColumn();
    const { rows } = await db.query(
      `SELECT paused_reason FROM private_purchase_requests WHERE id = $1`,
      [purchaseId],
    );
    const reason = rows[0]?.paused_reason;
    if (reason) {
      const err = new Error(
        reason === 'feasibility_appeal_pending'
          ? 'El expediente está pausado mientras se resuelve la apelación de factibilidad del Business Case vinculado.'
          : `El expediente está pausado: ${reason}`,
      );
      err.status = 423; // Locked
      err.code = 'EXPEDIENT_PAUSED';
      err.pausedReason = reason;
      throw err;
    }
  }

  // PR-01: auto-dispara solicitud de inspección al subir oferta firmada (fire-and-forget)
  async _autoTriggerInspectionOnSignedOffer(purchaseId, user) {
    try {
      const { rows } = await db.query(
        `SELECT inspection_request_id FROM private_purchase_requests WHERE id = $1`,
        [purchaseId],
      );
      if (rows[0]?.inspection_request_id) {
        logger.debug(`[PR-01][AUTO_INSPECTION] Ya existe inspection_request_id para ${purchaseId}, saltando`);
        return;
      }
      const purchase = rows[0];
      // Crear solicitud en el sistema externo (createServiceRequest ya importado en top-level)
      const inspectionRequest = await createServiceRequest({
        requester_id: user?.id,
        requester_email: user?.email || null,
        requester_name: user?.fullname || user?.name || null,
        request_type_id: 'F.ST-20',
        payload: { purchase_id: purchaseId, auto_triggered: true, trigger: 'signed_offer_uploaded' },
      });
      const resolvedRequestId =
        inspectionRequest?.request?.id ||
        inspectionRequest?.request_id ||
        inspectionRequest?.id ||
        null;
      if (!resolvedRequestId) {
        logger.warn({ purchaseId }, '[PR-01][AUTO_INSPECTION] No se pudo obtener inspection_request_id del servicio externo');
        return;
      }
      await db.query(
        `UPDATE private_purchase_requests
            SET inspection_request_id = $1,
                inspection_requested_at = NOW(),
                updated_at = NOW()
          WHERE id = $2 AND inspection_request_id IS NULL`,
        [resolvedRequestId, purchaseId],
      );
      // Notificar a jefes de servicio
      const { rows: jefesTecnico } = await db.query(
        `SELECT id FROM users WHERE active = true AND lower(role) = ANY($1::text[])`,
        [['jefe_tecnico', 'jefe_servicio', 'jefe_servicio_tecnico']],
      );
      for (const jefe of jefesTecnico) {
        notificationManager.sendNotification({
          userId: jefe.id,
          customTitle: 'Nueva solicitud de inspección',
          customMessage: `Se generó automáticamente una solicitud de inspección de ambiente al subir la oferta firmada del expediente ${purchaseId}.`,
          type: 'task',
          source: 'private_purchase.inspection.auto_triggered',
          priority: 2,
          email: true,
          chat: true,
          meta: { purchaseId, inspectionRequestId: resolvedRequestId },
        });
      }
      logger.info({ purchaseId, resolvedRequestId }, '[PR-01][AUTO_INSPECTION] Inspección auto-disparada al subir oferta firmada');
    } catch (autoErr) {
      // No fallamos el upload por error en auto-trigger
      logger.warn({ autoErr, purchaseId }, '[PR-01][AUTO_INSPECTION] Error al auto-disparar inspección — el comercial puede solicitarla manualmente');
    }
  }

  _getInspectionResponsibleName(user) {
    const fullName = String(user?.fullname || user?.name || "").trim();
    if (fullName) return fullName;
    return String(user?.email || "").trim() || "N/D";
  }

  _parseSiteInspectionState(row = {}) {
    const source = row?.site_inspection && typeof row.site_inspection === "object"
      ? row.site_inspection
      : {};
    const mergedSource = {
      ...source,
      status: row.site_inspection_status || source.status || null,
      result: row.site_inspection_result || source.result || null,
      follow_up_date: row.site_inspection_follow_up_date || source.follow_up_date || null,
      report_file_id: row.site_inspection_report_document_id || source.report_file_id || null,
      report_link: row.site_inspection_report_link || source.report_link || null,
      report_generated_at:
        row.site_inspection_report_generated_at || source.report_generated_at || null,
      ready_for_installation:
        row.site_inspection_ready_for_installation ?? source.ready_for_installation,
      requires_reinspection:
        row.site_inspection_requires_reinspection ?? source.requires_reinspection,
      updated_at: row.site_inspection_updated_at || source.updated_at || null,
      updated_by: row.site_inspection_updated_by || source.updated_by || null,
      updated_by_email: row.site_inspection_updated_by_email || source.updated_by_email || null,
    };
    return getSiteInspectionState(mergedSource);
  }

  _applySiteInspectionState(row) {
    if (!row || typeof row !== "object") return row;
    const state = this._parseSiteInspectionState(row);
    row.site_inspection = state;
    row.site_inspection_status = state.status;
    row.site_inspection_result = state.result;
    row.site_inspection_follow_up_date = state.follow_up_date || null;
    row.site_inspection_report_document_id = state.report_file_id;
    row.site_inspection_report_link = state.report_link;
    row.site_inspection_client_signed_report_link = state.client_signed_report_link || null;
    row.site_inspection_report_generated_at = state.report_generated_at || null;
    row.site_inspection_ready_for_installation = Boolean(state.ready_for_installation);
    row.site_inspection_requires_reinspection = Boolean(state.requires_reinspection);
    row.site_inspection_updated_at = state.updated_at || null;
    row.site_inspection_updated_by = state.updated_by || null;
    row.site_inspection_updated_by_email = state.updated_by_email || null;

    // Aliases compat para workspace técnico existente.
    row.inspection_site_status = state.status;
    row.inspection_site_result = state.result;
    row.inspection_site_follow_up_date = state.follow_up_date || null;
    row.inspection_site_report_file_id = state.report_file_id || null;
    row.inspection_site_report_link = state.report_link || null;
    row.inspection_site_report_generated_at = state.report_generated_at || null;
    row.inspection_site_ready_for_installation = Boolean(state.ready_for_installation);
    row.inspection_site_requires_reinspection = Boolean(state.requires_reinspection);
    row.inspection_site_checklist = state.checklist || {};
    row.inspection_site_observations = state.observations || null;
    row.inspection_site_recommendations = state.recommendations || null;
    row.inspection_site_responsible_name = state.responsible_name || null;
    row.inspection_site_client_signer_name = state.client_signer_name || null;
    row.inspection_site_inspected_at = state.inspected_at || null;
    row.inspection_site_history = Array.isArray(state.history) ? state.history : [];
    return row;
  }

  _attachSiteInspectionState(rows = []) {
    const list = Array.isArray(rows) ? rows : [rows];
    list.forEach((row) => this._applySiteInspectionState(row));
    return list;
  }

  _parseInstallationWorkflowState(row = {}) {
    const normalized = normalizeInstallationWorkflowState(row?.installation_workflow || {}, {
      equipment: Array.isArray(row?.equipment) ? row.equipment : [],
    });
    const gate = computeInstallationClosureGate({
      workflow: normalized,
      siteReady: Boolean(this._parseSiteInspectionState(row).ready_for_installation),
      requiresSiteInspection: Boolean(row?.inspection_request_id || row?.inspection_scheduled_date),
    });
    return {
      ...normalized,
      closure_gate: gate,
    };
  }

  _applyInstallationWorkflowState(row) {
    if (!row || typeof row !== "object") return row;
    const state = this._parseInstallationWorkflowState(row);
    row.installation_workflow = state;
    row.installation_can_close = Boolean(state?.closure_gate?.can_close);
    row.installation_blocked_reasons = Array.isArray(state?.closure_gate?.blocked_reasons)
      ? state.closure_gate.blocked_reasons
      : [];
    row.installation_dispatch_request = state.dispatch_request;
    row.installation_logistics_validation = state.logistics_validation;
    row.installation_visual_reception = state.visual_reception;
    row.installation_verification_decision = state.verification_decision;
    row.installation_verification_cycle = state.verification_cycle;
    row.installation_cu_flow = state.cu_flow;
    row.installation_delivery_act = state.delivery_act;

    // Aliases para frontend técnico.
    row.fst14_report_file_id = state.visual_reception?.report_file_id || null;
    row.fst14_report_link = state.visual_reception?.report_link || null;
    row.fst14_result = state.visual_reception?.result || null;
    row.verification_decision_applies = state.verification_decision?.applies;
    row.verification_cycle_status = state.verification_cycle?.status || null;
    row.verification_attempts = Array.isArray(state.verification_cycle?.attempts)
      ? state.verification_cycle.attempts
      : [];
    row.delivery_act_internal_copy_file_id = state.delivery_act?.legal_internal_copy_file_id || null;
    row.delivery_act_internal_copy_link = state.delivery_act?.legal_internal_copy_link || null;
    row.delivery_act_client_copy_file_id = state.delivery_act?.legal_client_copy_file_id || null;
    row.delivery_act_client_copy_link = state.delivery_act?.legal_client_copy_link || null;
    return row;
  }

  _attachInstallationWorkflowState(rows = []) {
    const list = Array.isArray(rows) ? rows : [rows];
    list.forEach((row) => this._applyInstallationWorkflowState(row));
    return list;
  }

  _assertInstallationClosureReady(row = {}, { ignoreReasons = [] } = {}) {
    const state = this._parseInstallationWorkflowState(row);
    const gate = state?.closure_gate || {};
    const ignored = new Set(ignoreReasons);
    const blockedReasons = (Array.isArray(gate.blocked_reasons) ? gate.blocked_reasons : [])
      .filter((reason) => !ignored.has(reason));
    if (blockedReasons.length === 0) return state;
    const error = createInstallationWorkflowError(
      "No se puede cerrar la instalacion: existen prerequisitos pendientes",
      {
        status: 409,
        code: "INSTALLATION_CLOSURE_BLOCKED",
        details: {
          blocked_reasons: blockedReasons,
        },
      },
    );
    throw error;
  }

  _assertSiteReadyForInstallation(row = {}) {
    const state = this._parseSiteInspectionState(row);
    if (state.ready_for_installation) return;
    const error = new Error("El sitio inspeccionado no está conforme para instalación");
    error.status = 409;
    error.code = "SITE_NOT_READY_FOR_INSTALLATION";
    error.details = {
      inspection_site_status: state.status,
      follow_up_date: state.follow_up_date || null,
    };
    throw error;
  }

  async _upsertPrivateReinspectionTechnicalActivity({ purchase, followUpDate, user }) {
    if (!purchase?.id || !followUpDate) return;
    const sourceType = "private_purchase_reinspection";
    const sourceId = String(purchase.id);
    const title = `Reinspección de ambiente - ${purchase?.client_snapshot?.commercial_name || purchase?.client_snapshot?.name || "cliente"}`;
    const notes = `Reinspección F.ST-07 para compra privada #${purchase.id}`;

    const { rows } = await db.query(
      `SELECT id
         FROM servicio.cronograma_actividades_tecnicas
        WHERE source_type = $1
          AND source_id = $2
        ORDER BY id DESC
        LIMIT 1`,
      [sourceType, sourceId],
    );

    if (rows[0]?.id) {
      await db.query(
        `UPDATE servicio.cronograma_actividades_tecnicas
            SET activity_date = $1,
                title = $2,
                notes = $3,
                status = 'programado',
                updated_at = now()
          WHERE id = $4`,
        [followUpDate, title, notes, rows[0].id],
      );
      return;
    }

    await db.query(
      `INSERT INTO servicio.cronograma_actividades_tecnicas (
          user_id, activity_date, title, notes, status, source_type, source_id, created_by, created_by_email, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, 'programado', $5, $6, $7, $8, now(), now())`,
      [
        Number.isFinite(Number(purchase?.inspection_coordinated_by))
          ? Number(purchase.inspection_coordinated_by)
          : null,
        followUpDate,
        title,
        notes,
        sourceType,
        sourceId,
        Number.isFinite(Number(user?.id)) ? Number(user.id) : null,
        user?.email || null,
      ],
    );
  }

  async _closePrivateReinspectionTechnicalActivity(purchaseId) {
    if (!purchaseId) return;
    await db.query(
      `UPDATE servicio.cronograma_actividades_tecnicas
          SET status = 'completado',
              updated_at = now()
        WHERE source_type = 'private_purchase_reinspection'
          AND source_id = $1
          AND COALESCE(lower(status), 'programado') IN ('programado', 'confirmado', 'en_proceso')`,
      [String(purchaseId)],
    );
  }

  async _getUserById(userId) {
    const parsed = Number.parseInt(String(userId || ""), 10);
    if (!Number.isFinite(parsed) || parsed < 1) return null;
    const { rows } = await db.query(
      `SELECT id, email, fullname, name, role
         FROM users
        WHERE id = $1
          AND active = true
        LIMIT 1`,
      [parsed],
    );
    return rows[0] || null;
  }

  async _upsertPrivateInspectionTechnicalActivity({ purchase, inspectionDate, assignedTechnician, chiefUser }) {
    if (!purchase?.id || !inspectionDate) return;
    const sourceType = "private_purchase_inspection";
    const sourceId = String(purchase.id);
    const clientName =
      purchase?.client_snapshot?.commercial_name ||
      purchase?.client_snapshot?.name ||
      purchase?.client_snapshot?.client_name ||
      "cliente";
    const techLabel =
      assignedTechnician?.fullname ||
      assignedTechnician?.name ||
      assignedTechnician?.email ||
      "Tecnico por definir";
    const title = `Inspeccion de ambiente - ${clientName}`;
    const notes = `Compra privada #${purchase.id} - Tecnico: ${techLabel}`;

    const { rows } = await db.query(
      `SELECT id
         FROM servicio.cronograma_actividades_tecnicas
        WHERE source_type = $1
          AND source_id = $2
        ORDER BY id DESC
        LIMIT 1`,
      [sourceType, sourceId],
    );

    if (rows[0]?.id) {
      await db.query(
        `UPDATE servicio.cronograma_actividades_tecnicas
            SET user_id = $1,
                activity_date = $2,
                title = $3,
                notes = $4,
                status = 'programado',
                updated_at = now()
          WHERE id = $5`,
        [assignedTechnician?.id || null, inspectionDate, title, notes, rows[0].id],
      );
      return;
    }

    await db.query(
      `INSERT INTO servicio.cronograma_actividades_tecnicas (
          user_id, activity_date, title, notes, status, source_type, source_id, created_by, created_by_email, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, 'programado', $5, $6, $7, $8, now(), now())`,
      [
        assignedTechnician?.id || null,
        inspectionDate,
        title,
        notes,
        sourceType,
        sourceId,
        Number.isFinite(Number(chiefUser?.id)) ? Number(chiefUser.id) : null,
        chiefUser?.email || null,
      ],
    );
  }

  async _listTechnicalScheduleByDate({ date, excludePrivatePurchaseId = null, excludeInspectionRequestId = null }) {
    const dateKey = String(date || "").slice(0, 10);
    if (!dateKey) return [];
    const { rows } = await db.query(
      `
        SELECT activity_date, source_type, summary
        FROM (
          SELECT
            a.activity_date::date AS activity_date,
            'actividad_tecnica'::text AS source_type,
            COALESCE(a.title, 'Actividad técnica') AS summary
          FROM servicio.cronograma_actividades_tecnicas a
          WHERE a.activity_date = $1::date
            AND COALESCE(lower(a.status), 'programado') IN ('programado', 'confirmado', 'en_proceso')

          UNION ALL

          SELECT
            m.fecha_programada::date AS activity_date,
            'mantenimiento'::text AS source_type,
            COALESCE(m.descripcion, 'Mantenimiento programado') AS summary
          FROM servicio.cronograma_mantenimientos m
          WHERE m.fecha_programada = $1::date
            AND COALESCE(lower(m.estado), 'pendiente') IN ('pendiente', 'en proceso')

          UNION ALL

          SELECT
            c.fecha::date AS activity_date,
            'capacitacion'::text AS source_type,
            COALESCE(c.titulo, 'Capacitación técnica') AS summary
          FROM servicio.cronograma_capacitacion c
          WHERE c.fecha = $1::date
            AND COALESCE(lower(c.estado), 'programado') NOT IN ('cancelada', 'cancelado')

          UNION ALL

          SELECT
            epr.inspection_scheduled_date::date AS activity_date,
            'inspeccion_compra_publica'::text AS source_type,
            COALESCE(epr.client_name, 'Inspección compra pública') AS summary
          FROM equipment_purchase_requests epr
          WHERE epr.inspection_scheduled_date = $1::date
            AND (epr.status IS NULL OR epr.status::text NOT IN ('completed'))

          UNION ALL

          SELECT
            ppr.inspection_scheduled_date::date AS activity_date,
            'inspeccion_compra_privada'::text AS source_type,
            COALESCE(
              ppr.client_snapshot->>'commercial_name',
              ppr.client_snapshot->>'name',
              'Inspección compra privada'
            ) AS summary
          FROM private_purchase_requests ppr
          WHERE ppr.inspection_scheduled_date = $1::date
            AND ($2::uuid IS NULL OR ppr.id <> $2::uuid)
            AND (ppr.status IS NULL OR ppr.status::text NOT IN ('delivered_signed', 'rejected'))

          UNION ALL

          SELECT
            (r.payload->>'fecha_instalacion')::date AS activity_date,
            'solicitud_inspeccion'::text AS source_type,
            COALESCE(r.payload->>'nombre_cliente', 'Solicitud de inspección') AS summary
          FROM requests r
          JOIN request_types rt ON rt.id = r.request_type_id
          WHERE rt.code = 'F.ST-20'
            AND (r.payload->>'fecha_instalacion') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            AND (r.payload->>'fecha_instalacion')::date = $1::date
            AND ($3::int IS NULL OR r.id <> $3::int)
            AND COALESCE(r.status, '') NOT IN ('rechazado', 'cancelado')
        ) timeline
      `,
      [dateKey, excludePrivatePurchaseId, excludeInspectionRequestId],
    );
    return rows;
  }

  _isRoleAllowedForList(user, requestedRole) {
    const role = String(requestedRole || "").toLowerCase();
    const userRoles = this._getUserRoles(user);
    if (userRoles.includes(role)) return true;
    if (role === "comercial" && userRoles.includes("jefe_comercial")) return true;
    if (role === "backoffice_comercial" && userRoles.includes("jefe_comercial")) return true;
    if (role === "gerencia_general" && userRoles.includes("gerente_general")) return true;
    // ing_servicio reemplaza a tecnico: la bandeja de servicio pide la vista "tecnico".
    if (role === "tecnico" && userRoles.includes("ing_servicio")) return true;
    return false;
  }

  async ensureBusinessCaseForComodato(purchaseId, user, purchaseRow = null) {
    const row =
      purchaseRow ||
      (await db.query(
        `SELECT
            id,
            business_case_id,
            offer_kind,
            client_snapshot,
            drive_folder_id,
            status
         FROM private_purchase_requests
        WHERE id = $1
        LIMIT 1`,
        [purchaseId]
      )).rows[0];

    if (!row) {
      return null;
    }

    if (row.offer_kind !== 'comodato') {
      return null;
    }

    if (row.business_case_id) {
      return row.business_case_id;
    }

    logger.info({
      purchaseId,
      status: row.status,
      message: 'Comodato sin BC, creando automáticamente'
    }, '[FLOW_PRIVADA][BE][BC_AUTO][START]');

    const clientSnapshot = row.client_snapshot || {};
    const rawClientId =
      clientSnapshot.client_identifier ||
      clientSnapshot.ruc_cedula ||
      clientSnapshot.nit ||
      null;
    const safeClientId = this._toSafeInt(rawClientId);

    const bcPayload = {
      client_name:
        clientSnapshot.commercial_name ||
        clientSnapshot.name ||
        clientSnapshot.legal_person_business_name ||
        'Cliente',
      client_id:
        clientSnapshot.client_identifier ||
        clientSnapshot.ruc_cedula ||
        clientSnapshot.nit ||
        null,
      bc_purchase_type: 'private_comodato',
      bc_stage: 'pending_backoffice',
      bc_progress: { source: 'private_purchase', purchaseId },
      extra: { private_purchase_id: purchaseId },
      modern_bc_metadata: { private_purchase_id: purchaseId, offer_kind: row.offer_kind },
      assigned_to_email: user?.email,
      assigned_to_name: user?.fullname || user?.name || null
    };

    try {
      const bcRecord = await businessCaseService.createBusinessCase(
        { ...bcPayload, client_id: safeClientId },
        user
      );
      const bcId = bcRecord?.business_case_id || bcRecord?.id || null;
      if (!bcId) {
        logger.warn({ purchaseId }, 'Business Case automático creado sin ID');
        return null;
      }

      await db.query(
        'UPDATE private_purchase_requests SET business_case_id = $1, updated_at = NOW() WHERE id = $2',
        [bcId, purchaseId]
      );

      // Notificar al creador que se ha generado el Business Case
      setImmediate(async () => {
        try {
          await notificationManager.sendNotification({
            userId: row.created_by,
            template: 'bc_created',
            data: {
              business_case_id: bcId,
              client_name: row.client_snapshot?.commercial_name || row.client_snapshot?.name || 'Cliente no especificado'
            },
            email: false,
            chat: false,
            priority: 1,
            source: 'business_case.created',
            meta: {
              businessCaseId: bcId,
              createdBy: row.created_by,
              clientName: row.client_snapshot?.commercial_name || row.client_snapshot?.name
            }
          });
        } catch (notificationError) {
          logger.warn({ notificationError, businessCaseId: bcId }, 'Error enviando notificación de creación BC');
        }
      });

      try {
        if (row.status !== PRIVATE_PURCHASE_STATES.BUSINESS_CASE_IN_PROGRESS) {
          await this.transitionState(
            purchaseId,
            PRIVATE_PURCHASE_STATES.BUSINESS_CASE_IN_PROGRESS,
            user,
            'Business Case creado automáticamente'
          );
        }
      } catch (transitionError) {
        logger.warn({ transitionError, purchaseId }, 'No se pudo transicionar tras crear BC automático');
      }

      logger.info({
        purchaseId,
        bcId,
        status: row.status
      }, '[FLOW_PRIVADA][BE][BC_AUTO][CREATED]');

      return bcId;
    } catch (bcError) {
      logger.error({ bcError, purchaseId }, 'Error creando Business Case automático para comodato');
      return null;
    }
  }

  async startBusinessCaseForComodato(purchaseId, user) {
    const { rows } = await db.query(
      `SELECT id, offer_kind, business_case_id, status
         FROM private_purchase_requests
        WHERE id = $1
        LIMIT 1`,
      [purchaseId],
    );

    const row = rows[0];
    if (!row) {
      const error = new Error("Solicitud no encontrada");
      error.status = 404;
      throw error;
    }

    if (row.offer_kind !== "comodato") {
      const error = new Error("El Business Case manual solo aplica para solicitudes de comodato");
      error.status = 409;
      error.code = "BUSINESS_CASE_ONLY_FOR_COMODATO";
      throw error;
    }

    const existingBcId = row.business_case_id || null;
    const bcId = await this.ensureBusinessCaseForComodato(purchaseId, user, row);

    const { rows: refreshedRows } = await db.query(
      `SELECT id, status, business_case_id
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId],
    );
    const refreshed = refreshedRows[0] || row;

    return {
      purchase_id: purchaseId,
      business_case_id: refreshed.business_case_id || bcId || null,
      status: refreshed.status,
      created: !existingBcId && Boolean(refreshed.business_case_id || bcId),
      already_linked: Boolean(existingBcId),
    };
  }

  /**
   * Crear nueva solicitud de compra privada
   */
  async createPurchaseRequest({
    user,
    clientData,
    equipment,
    offerKind = 'venta',
    notes = '',
    businessCaseId = null,
  }) {
    logger.debug('[FLOW_PRIVADA][BE][CREATE][INPUT]', {
      userId: user?.id,
      offerKind,
      equipmentCount: Array.isArray(equipment) ? equipment.length : 0
    });
    // ===== VALIDACIONES DE ENTRADA =====
    if (!user || !user.id) {
      throw new Error('Usuario requerido para crear solicitud');
    }

    if (!clientData || typeof clientData !== 'object') {
      throw Object.assign(new Error('Datos del cliente requeridos'), { status: 400 });
    }

    if (!clientData.name || clientData.name.trim().length === 0) {
      throw Object.assign(new Error('Nombre del cliente es requerido'), { status: 400 });
    }

    if (!equipment || !Array.isArray(equipment) || equipment.length === 0) {
      throw Object.assign(new Error('Al menos un equipo es requerido'), { status: 400 });
    }

    const invalidEquipment = equipment.find((eq) => {
      const name = String(eq?.name || eq?.label || eq?.sku || "").trim();
      return !name;
    });
    if (invalidEquipment) {
      throw Object.assign(new Error('Todos los equipos deben tener al menos nombre o SKU'), { status: 400 });
    }

    const normalizedOfferKind = this._normalizeOfferKind(offerKind, { allowLegacyAlias: true });
    if (!normalizedOfferKind) {
      throw Object.assign(new Error(`Tipo de oferta inválido. Valores permitidos: ${PRIVATE_OFFER_KIND_ALLOWED.join(', ')}`), { status: 400 });
    }

    const client = await db.getClient();

    try {
      await client.query('BEGIN');

      // Verificar permisos del usuario (debe ser asesor comercial)
      const userCheck = await client.query(
        'SELECT role FROM users WHERE id = $1 AND active = true',
        [user.id]
      );

      if (!userCheck.rows.length) {
        throw new Error('Usuario no encontrado o inactivo');
      }

      const userRole = userCheck.rows[0].role;
      if (!userRole || !userRole.includes('comercial')) {
        throw new Error('Solo asesores comerciales pueden crear solicitudes privadas');
      }

      // Verificar que no exista una solicitud similar reciente (evitar duplicados)
      const recentCheck = await client.query(`
        SELECT id FROM private_purchase_requests
        WHERE created_by = $1
        AND client_snapshot->>'name' = $2
        AND status NOT IN ('${PRIVATE_PURCHASE_STATES.DELIVERED}', '${PRIVATE_PURCHASE_STATES.REJECTED}')
        AND created_at > NOW() - INTERVAL '24 hours'
      `, [user.id, clientData.name]);

      // Se permite hasta 3 solicitudes similares por día (antes era 1)
      if (recentCheck.rows.length >= 3) {
        throw new Error('Has alcanzado el límite de 3 solicitudes similares creadas en las últimas 24 horas');
      }

      // Crear registro en private_purchase_requests
      const insertQuery = `
        INSERT INTO private_purchase_requests (
          created_by, created_by_email, client_snapshot,
          equipment, status, offer_kind, notes, business_case_id, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
        RETURNING id, status
      `;

      const normalizedEquipment = equipment.map((eq) => {
        const { id, ...rest } = eq || {};
        return {
          ...rest,
          name: rest?.name || rest?.label || rest?.sku || "Equipo",
          type: rest?.type || "new_available"
        };
      });

      const values = [
        user.id,
        user.email,
        JSON.stringify(clientData),
        JSON.stringify(normalizedEquipment),
        PRIVATE_PURCHASE_STATES.PENDING_BACKOFFICE,
        normalizedOfferKind,
        notes,
        businessCaseId
      ];

      const result = await client.query(insertQuery, values);
      const purchaseId = result.rows[0].id;

      await client.query('COMMIT');

      logger.debug('[FLOW_PRIVADA][BE][CREATE][COMMIT]', {
        requestId: purchaseId,
        userId: user.id,
        role: userRole
      });

      const isComodato = normalizedOfferKind === 'comodato';
      const clientDisplayName = clientData.name || clientData.commercial_name || 'Cliente sin nombre';
      const queueStartEvent = isComodato ? 'business_case_general_saved' : 'request_created';
      const creatorSubject = `Compra privada - ${clientDisplayName} - Solicitud ${purchaseId}`;
      const backofficeSubject = `Nueva solicitud privada - ${clientDisplayName} - ${normalizedOfferKind}`;

      // Enviar notificacion de creacion (síncrono para Cloud Run)
      try {
        await notificationManager.sendNotification({
          userId: user.id,
          template: 'private_purchase_created',
          customTitle: creatorSubject,
          data: {
            creator_name: user.fullname || user.name || 'Usuario',
            client_name: clientDisplayName,
            purchase_id: purchaseId,
            email_subject: creatorSubject,
          },
          source: 'private_purchase.creation',
          email: !isComodato,
          chat: false,
          meta: {
            purchase_id: purchaseId,
            offer_kind: normalizedOfferKind,
            queue_start_event: queueStartEvent,
          },
        });
      } catch (error) {
        logger.error('[PRIVATE_PURCHASE] Error enviando notificacion de creacion:', error);
      }

      // Notificar a Jefe de Operaciones y jefe_comercial: la disponibilidad la gestiona Operaciones
      try {
        const recipientGroups = await Promise.all(
          ['jefe_operaciones', 'jefe_comercial'].map((role) =>
            PrivatePurchaseStateMachine._getUsersByRole(role)),
        );
        const recipients = Array.from(
          new Map(recipientGroups.flat().map((recipient) => [recipient.id, recipient])).values(),
        );
        if (!recipients.length) {
          logger.info({ purchaseId }, '[PRIVATE_PURCHASE] Sin destinatarios backoffice/jefe_comercial para notificación inicial');
        }
        const payload = {
          purchase_id: purchaseId,
          client_name: clientDisplayName,
          offer_kind: normalizedOfferKind,
          email_subject: backofficeSubject,
        };
        if (recipients.length) {
          await Promise.all(recipients.map((recipient) => notificationManager.sendNotification({
            userId: recipient.id,
            template: 'private_purchase_request_submitted',
            customTitle: backofficeSubject,
            data: payload,
            // Comodato tambien: la disponibilidad arranca al crear (proveedor hasta 90 dias).
            email: true,
            chat: true,
            source: 'private_purchase.request',
            meta: {
              purchase_id: purchaseId,
              offer_kind: normalizedOfferKind,
              queue_start_event: queueStartEvent,
            },
          })));
        }
      } catch (error) {
        logger.warn({ error, purchaseId }, 'No se pudo notificar a backoffice de nueva solicitud');
      }

      // La solicitud va directo a ACP (backoffice ya no interviene en disponibilidad).
      // Con businessCaseId el handoff del BC maneja el estado, asi que no se reenvia.
      if (!businessCaseId) {
        if (normalizedOfferKind === 'comodato') {
          await this.ensureBusinessCaseForComodato(purchaseId, user, {
            business_case_id: null,
            offer_kind: normalizedOfferKind,
            client_snapshot: clientData,
            drive_folder_id: null,
            status: PRIVATE_PURCHASE_STATES.PENDING_BACKOFFICE
          });
        }

        try {
          // Comodato: primero el stock interno. Solo se envia solo al ACP si no hay unidades
          // internas que coincidan; si las hay, el comercial reserva una o pide al proveedor.
          const internalCandidates = normalizedOfferKind === 'comodato'
            ? await this.findInternalStockCandidates({ equipment: normalizedEquipment }).catch(() => [])
            : [];
          if (internalCandidates.length) {
            logger.info({ purchaseId, candidates: internalCandidates.length }, '[FLOW_PRIVADA][STOCK_INTERNO] Hay stock interno: no se envia automaticamente al ACP');
          } else {
            await this.forwardToAcp(purchaseId, user);
          }
        } catch (forwardError) {
          logger.warn({ forwardError, purchaseId }, 'No se pudo enviar automáticamente a ACP');
        }
      }

      try {
        await crmPurchaseSyncService.syncPrivatePurchaseCreated(purchaseId, user);
      } catch (crmSyncError) {
        logger.warn({ crmSyncError, purchaseId }, 'No se pudo sincronizar creacion de compra privada con CRM');
      }

      // F.ST-19: venta/alquiler al crear; comodato espera a que el comercial suba el documento estadistico
      // del BC (si ya estaba subido, se genera ahora).
      if (!isComodato) {
        await this.generateFst19(purchaseId, { reason: 'created' });
      } else if (businessCaseId) {
        try {
          await require('../servicio/fst19Document.service').generateForBusinessCaseDeterminations(businessCaseId, { requireStatistics: true });
        } catch (fst19Error) {
          logger.warn({ error: fst19Error.message, purchaseId, businessCaseId }, '[F.ST-19] No se pudo generar para comodato con documento estadistico ya subido');
        }
      }

      return {
        id: purchaseId,
        status: result.rows[0].status,
        created: true
      };

    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('[PRIVATE_PURCHASE] Error creando solicitud:', error);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Obtener solicitud por ID con permisos
   */

  // Nunca tumba el flujo que lo llama: si Drive falla queda un warning.
  async generateFst19(purchaseId, { reason = 'created', businessCase = null } = {}) {
    try {
      const { generateForPrivatePurchase } = require('../servicio/fst19Document.service');
      return await generateForPrivatePurchase(purchaseId, {
        ensureFolder: (id, snapshot, folderId) => this._ensureDriveFolder(id, snapshot, folderId),
        businessCase,
        reason,
      });
    } catch (error) {
      logger.warn({ error: error.message, purchaseId, reason }, '[F.ST-19] No se pudo generar el requerimiento de proceso de compra');
      return null;
    }
  }

  async _getPurchaseRow(purchaseId) {
    const { rows } = await db.query(
      `SELECT id, status, client_snapshot, drive_folder_id
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    return rows[0];
  }

  async _ensureDriveFolder(purchaseId, clientSnapshot, existingFolderId) {
    if (existingFolderId) return existingFolderId;

    // Priorizar DRIVE_ROOT_FOLDER_ID sobre DRIVE_FOLDER_ID
    const baseFolderId = process.env.DRIVE_ROOT_FOLDER_ID || process.env.DRIVE_FOLDER_ID || process.env.DRIVE_DOCS_FOLDER_ID || null;

    // Intentar usar la carpeta padre configurada, pero fallback a null si no existe
    let root;
    try {
      root = await ensureFolder('Compras Privadas', baseFolderId);
      logger.debug('[FLOW_PRIVADA][BE][DRIVE][SUCCESS] Carpeta padre encontrada:', baseFolderId);
    } catch (error) {
      if (error.message?.includes('File not found') && baseFolderId) {
        logger.debug('[FLOW_PRIVADA][BE][DRIVE][FALLBACK] Carpeta padre no existe, creando en raíz:', baseFolderId);
        // Si la carpeta padre no existe, crear en la raíz de Drive
        root = await ensureFolder('Compras Privadas', null);
      } else {
        throw error;
      }
    }

    const safeClient = String(clientSnapshot?.commercial_name || clientSnapshot?.name || 'Cliente')
      .trim()
      .replace(/[\/:*?"<>|]/g, '-');
    const purchaseFolderName = `PP-${purchaseId}-${safeClient || 'Cliente'}`;
    const purchaseFolder = await ensureFolder(purchaseFolderName, root?.id || null);

    await db.query(
      'UPDATE private_purchase_requests SET drive_folder_id = $1, updated_at = NOW() WHERE id = $2',
      [purchaseFolder.id, purchaseId]
    );

    return purchaseFolder.id;
  }

  async getById(id, user) {
    await ensurePrivateSiteInspectionColumns();
    await ensurePrivateInstallationWorkflowColumns();
    await ensurePrivateExtraColumn();
    const query = `
      SELECT * FROM private_purchase_requests
      WHERE id = $1
    `;

    const { rows } = await db.query(query, [id]);

    if (!rows.length) {
      throw new Error('Solicitud de compra privada no encontrada');
    }

    const purchase = rows[0];
    this._normalizeOfferKindsInRows([purchase]);
    this._attachSiteInspectionState([purchase]);
    this._attachInstallationWorkflowState([purchase]);
    await this._attachClientRequestSnapshot(purchase);
    // Auto-resolver registro de cliente: si el cliente fue aprobado en client_requests
    // desde la ultima vez que se cargo esta compra, actualiza client_registered_at.
    await this._autoResolveClientRegistration([purchase], user);
    await this._ensureArrivalStates([purchase], user);
    await this._attachChecklistState([purchase]);
    purchase.business_case_gate = await getPurchaseBusinessCaseGate({ purchaseId: id, type: 'private' });
    // Etapa efectiva de disponibilidad (status o pista paralela del comodato con BC) para la UI.
    purchase.availability_stage = this._effectiveAvailabilityStage(purchase);
    purchase.availability_parallel = this._usesParallelAvailability(purchase);
    // Inspeccion de ambiente hecha en el BC (F.ST-07 conforme): sirve para continuar el flujo.
    purchase.business_case_inspection = await this._getBusinessCaseInspection(purchase.business_case_id);
    purchase.inspection_covered_by_bc = purchase.business_case_inspection?.status === 'completed';
    // Lo que gerencia exige y aun falta (misma regla que la transicion), para avisar antes de subir el contrato.
    try {
      const docsCheck = await PrivatePurchaseStateMachine._checkRequiredDocumentsForGerencia(id);
      purchase.gerencia_missing_docs = docsCheck.missingDocs || [];
    } catch (error) {
      logger.warn({ err: error, purchaseId: id }, '[FLOW_PRIVADA] No se pudo calcular documentos faltantes para gerencia');
      purchase.gerencia_missing_docs = [];
    }

    // Verificar permisos básicos (por ahora todos pueden ver, pero se puede restringir)
    return purchase;
  }


  async getDocuments(purchaseId) {
    const { rows } = await db.query(
      `SELECT offer_document_id, offer_signed_document_id, contract_document_id, contract_client_signed_document_id, contract_signed_document_id,
              comodato_document_id, delivery_act_document_id, delivery_act_draft_document_id, delivery_act_logistics_signed_document_id, delivery_guides_json,
              inspection_acta_document_id,
              site_inspection_report_document_id,
              site_inspection_report_link,
              availability_email_file_id, reservation_email_file_id, reservation_calendar_event_link,
              client_snapshot, client_request_id, installation_workflow, extra,
              provider_contract_document_id, provider_contract_received_at, provider_contract_uploaded_at
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const row = rows[0];      const documents = [];
      const installationWorkflow = normalizeInstallationWorkflowState(row.installation_workflow || {});
      const normalizeLink = (fileRef) => {
        if (!fileRef) return null;
        if (typeof fileRef === 'string' && fileRef.startsWith('http')) return fileRef;
        return driveLink(fileRef);
      };
      const addDoc = (docType, fileId, fileName = null) => {
        if (!fileId) return;
        documents.push({
          doc_type: docType,
          drive_file_id: fileId,
          doc_name: fileName,
          link: normalizeLink(fileId)
        });
      };
      const addDocLink = (docType, link, fileName = null) => {
        if (!link) return;
        documents.push({
          doc_type: docType,
          drive_file_id: null,
          doc_name: fileName,
          link
        });
      };

    const clientRequestId =
      row.client_request_id ||
      row.client_snapshot?.registered_client_id ||
      null;
    let clientRequest = null;
    if (clientRequestId) {
      const { rows: clientRows } = await db.query(
        `SELECT
            id,
            id_file_id,
            ruc_file_id,
            operating_permit_file_id,
            legal_rep_appointment_file_id,
            approval_letter_file_id,
            consent_record_file_id,
            consent_evidence_file_id
          FROM client_requests
          WHERE id = $1`,
        [clientRequestId]
      );
      clientRequest = clientRows[0] || null;
    }

    addDoc('OFFER', row.offer_document_id);
    addDoc('SIGNED_OFFER', row.offer_signed_document_id);
    addDoc('CONTRACT_DRAFT', row.contract_document_id);
    addDoc('CONTRACT_CLIENT_SIGNED', row.contract_client_signed_document_id);
    addDoc('CONTRACT_SIGNED', row.contract_signed_document_id);
    addDoc('INSPECTION_ACT', row.inspection_acta_document_id);
    addDoc('F.ST-20', row.inspection_acta_document_id);
    addDoc('F.ST-07', row.site_inspection_report_document_id);
    if (!row.site_inspection_report_document_id) {
      addDocLink('F.ST-07', row.site_inspection_report_link);
    }
    addDoc('F.ST-14', installationWorkflow?.visual_reception?.report_file_id);
    if (!installationWorkflow?.visual_reception?.report_file_id) {
      addDocLink('F.ST-14', installationWorkflow?.visual_reception?.report_link);
    }
    const verificationAttempts = Array.isArray(installationWorkflow?.verification_cycle?.attempts)
      ? installationWorkflow.verification_cycle.attempts
      : [];
    verificationAttempts.forEach((attempt, index) => {
      const attemptDocType = `F.ST-09_ATTEMPT_${index + 1}`;
      if (attempt?.document_file_id) addDoc(attemptDocType, attempt.document_file_id);
      else if (attempt?.document_link) addDocLink(attemptDocType, attempt.document_link);
    });
    addDoc('DELIVERY_ACT_DRAFT', row.delivery_act_draft_document_id);
    addDoc('DELIVERY_ACT_LOGISTICS_SIGNED', row.delivery_act_logistics_signed_document_id);
    addDoc('DELIVERY_ACT', row.delivery_act_document_id);
      addDoc('F.ST-10_INTERNAL_COPY', installationWorkflow?.delivery_act?.legal_internal_copy_file_id);
      if (!installationWorkflow?.delivery_act?.legal_internal_copy_file_id) {
        addDocLink('F.ST-10_INTERNAL_COPY', installationWorkflow?.delivery_act?.legal_internal_copy_link);
      }
      addDoc('F.ST-10_CLIENT_COPY', installationWorkflow?.delivery_act?.legal_client_copy_file_id);
      if (!installationWorkflow?.delivery_act?.legal_client_copy_file_id) {
        addDocLink('F.ST-10_CLIENT_COPY', installationWorkflow?.delivery_act?.legal_client_copy_link);
      }
      addDoc('COMODATO', row.comodato_document_id);
      addDoc('F.ST-19', row.extra?.fst19?.file_id);
      addDoc('AVAILABILITY_EMAIL', row.availability_email_file_id);
      addDoc('RESERVATION_EMAIL', row.reservation_email_file_id);
      addDocLink('RESERVATION_EVENT', row.reservation_calendar_event_link);
    const deliveryGuides = Array.isArray(row.delivery_guides_json) ? row.delivery_guides_json : [];
    deliveryGuides.forEach((guide) => {
      addDoc(
        'DELIVERY_GUIDE',
        guide?.file_id || guide?.id,
        guide?.file_name || guide?.name || null
      );
    });

    // Client registration docs (from client_requests when available)
    addDoc('CLIENT_ID', clientRequest?.id_file_id || row.client_snapshot?.id_file_id);
    addDoc('RUC', clientRequest?.ruc_file_id || row.client_snapshot?.ruc_file_id);
    addDoc('OPERATING_PERMIT', clientRequest?.operating_permit_file_id);
    addDoc('LEGAL_REP_APPOINTMENT', clientRequest?.legal_rep_appointment_file_id);
    addDoc('APPROVAL_LETTER', clientRequest?.approval_letter_file_id);
    addDoc('LOPDP_RECORD', clientRequest?.consent_record_file_id);
    addDoc('LOPDP_EVIDENCE', clientRequest?.consent_evidence_file_id);

    return documents;
  }

  /**
   * Listar solicitudes del usuario
   */
  async listByUser(user) {
    await ensurePrivateSiteInspectionColumns();
    await ensurePrivateInstallationWorkflowColumns();
    const query = `
      SELECT
        id,
        client_snapshot,
        equipment,
        status,
        offer_kind,
        business_case_id,
        client_request_id,
        client_approved_at,
        offer_valid_until,
        created_at,
        updated_at,
        created_by,
        created_by_email,
        notes,
        offer_document_id,
        offer_signed_document_id,
        contract_document_id,
        contract_client_signed_document_id,
        contract_signed_document_id,
        manager_contract_decision,
        manager_contract_decision_at,
        manager_contract_decision_by,
        manager_contract_decision_reason,
        delivery_act_document_id,
        delivery_act_draft_document_id,
        delivery_act_logistics_signed_document_id,
        delivery_act_assigned_to_user_id,
        delivery_act_assigned_to_email,
        delivery_act_assigned_to_name,
        delivery_act_assigned_at,
        delivery_act_assigned_by,
        delivery_act_logistics_signed_at,
        delivery_act_logistics_signed_by,
        delivery_start_at,
        delivery_end_at,
        delivery_notes,
        comodato_document_id,
        client_registered_at,
        provider_email,
        availability_request_notes,
        availability_email_sent_at,
        availability_email_file_id,
        provider_response,
        provider_response_at,\n        reservation_email_sent_at,\n        reservation_email_file_id,\n        reservation_calendar_event_id,\n        reservation_calendar_event_link,\n        includes_starter_kit,\n        operations_notes,\n        estimated_arrival_at,\n        estimated_arrival_updated_at,\n        equipment_arrived_at,\n        equipment_arrived_by,
        dispatch_items_json,
        dispatch_notes,
        inspection_request_id,\n        inspection_acta_document_id,\n        inspection_requested_at,\n        inspection_min_date,\n        inspection_max_date,\n        inspection_proposed_date,\n        inspection_proposed_notes,\n        inspection_proposed_at,\n        inspection_proposed_by,\n        inspection_proposed_by_email,\n        inspection_coordination_status,\n        inspection_review_notes,\n        inspection_reviewed_at,\n        inspection_reviewed_by,\n        inspection_reviewed_by_email,\n        inspection_scheduled_date,\n        inspection_coordination_notes,\n        inspection_coordinated_at,\n        inspection_coordinated_by,\n        inspection_coordinated_by_email,\n        site_inspection,\n        site_inspection_status,\n        site_inspection_result,\n        site_inspection_follow_up_date,\n        site_inspection_report_document_id,\n        site_inspection_report_link,\n        site_inspection_report_generated_at,\n        site_inspection_ready_for_installation,\n        site_inspection_requires_reinspection,\n        site_inspection_updated_at,\n        site_inspection_updated_by,\n        site_inspection_updated_by_email,\n        installation_workflow,\n        provider_contract_received_at,\n        provider_contract_received_by,\n        provider_contract_document_id,\n        provider_contract_uploaded_at,\n        provider_contract_uploaded_by\n      FROM private_purchase_requests
      WHERE created_by = $1
      ORDER BY created_at DESC
    `;

    const { rows } = await db.query(query, [user.id]);
    this._normalizeOfferKindsInRows(rows);
    this._attachSiteInspectionState(rows);
    this._attachInstallationWorkflowState(rows);
    await this._autoResolveClientRegistration(rows, user);
    await this._attachClientRequestSnapshot(rows);
    await this._ensureArrivalStates(rows, user);
    await this._attachChecklistState(rows);
    return rows;
  }

  async _ensureArrivalStates(rows, user) {
    if (!Array.isArray(rows) || rows.length === 0) return;

    const needTransition = new Set([
      PRIVATE_PURCHASE_STATES.CONTRACT_AVAILABLE,
      PRIVATE_PURCHASE_STATES.DELIVERY_DATES_REQUESTED,
      PRIVATE_PURCHASE_STATES.DELIVERY_DATES_SUBMITTED,
      PRIVATE_PURCHASE_STATES.CALENDAR_EVENTS_CREATED
    ]);

    await Promise.all(rows.map(async (row) => {
      if (!row?.equipment_arrived_at) return;
      if (!needTransition.has(row.status)) return;

      try {
        await this.transitionState(
          row.id,
          PRIVATE_PURCHASE_STATES.WAITING_DISPATCH,
          user,
          'Autotransición tras llegada registrada'
        );
        const { rows: refreshed } = await db.query(
          'SELECT status, updated_at FROM private_purchase_requests WHERE id = $1',
          [row.id]
        );
        if (refreshed.length) {
          row.status = refreshed[0].status;
          row.updated_at = refreshed[0].updated_at;
        }
      } catch (error) {
        logger.warn({ purchaseId: row.id, error }, 'No se pudo actualizar estado tras llegada registrada');
      }
    }));
  }

  /**
   * Listar solicitudes por rol (para dashboards) - FASE 6: hardening acceso
   */
  async listByRole(user, role) {
    await ensurePrivateSiteInspectionColumns();
    await ensurePrivateInstallationWorkflowColumns();
    // FASE 6: Verificar que el rol solicitado coincida con permisos del usuario
    logger.debug(`[FLOW_PRIVADA][BE][FASE6][ACCESS][CHECK] Usuario ${user.id} solicita listByRole: ${role}`);
    const userRoles = this._getUserRoles(user);
    const hasRequestedRole = this._isRoleAllowedForList(user, role);

    if (!hasRequestedRole) {
      logger.debug(`[FLOW_PRIVADA][BE][FASE6][ACCESS][DENY] Usuario ${user.id} no tiene rol ${role}, roles: ${userRoles.join(', ')}`);
      throw new Error(`Acceso denegado: rol ${role} no autorizado`);
    }

    logger.debug(`[FLOW_PRIVADA][BE][FASE6][ACCESS][ALLOW] Usuario ${user.id} autorizado para rol ${role}`);

    let whereClause = '';
    let params = [];

    switch (role) {
      case 'comercial':
        whereClause = 'created_by = $1';
        params = [user.id];
        break;

      case 'backoffice_comercial':
        whereClause = 'status IN ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)';
        params = [
          PRIVATE_PURCHASE_STATES.PENDING_BACKOFFICE,
          PRIVATE_PURCHASE_STATES.OFFER_SENT,
          PRIVATE_PURCHASE_STATES.PENDING_MANAGER_SIGNATURE,
          PRIVATE_PURCHASE_STATES.PENDING_CLIENT_SIGNATURE,
          PRIVATE_PURCHASE_STATES.OFFER_SIGNED,
          PRIVATE_PURCHASE_STATES.CLIENT_REGISTERED,
          PRIVATE_PURCHASE_STATES.INSPECTION_REQUESTED,
          PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_CLIENT_SIGNATURE,
          PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL,
          PRIVATE_PURCHASE_STATES.CONTRACT_REJECTED,
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_REQUESTED,
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CONFIRMED,
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_REJECTED
        ];
        break;

      case 'acp_comercial':
        // Por status (flujo previo a la oferta) o por la pista paralela del comodato con BC
        // (extra.availability_stage): pendientes, rechazadas y confirmadas aun sin reserva.
        whereClause = `(status::text = ANY($1)
          OR (extra->>'availability_stage' = ANY($2))
          OR (extra->>'availability_stage' = 'confirmed' AND reservation_email_sent_at IS NULL))`;
        params = [[
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_REQUESTED,
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CU_PENDING,
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_IMPORT_PENDING,
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CONFIRMED,
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_REJECTED,
          PRIVATE_PURCHASE_STATES.PRICE_IMPROVEMENT_REQUESTED,
        ], ['requested', 'cu_pending', 'import_pending', 'rejected']];
        break;

      case 'gerencia_general':
        whereClause = 'status = $1 AND contract_client_signed_document_id IS NOT NULL';
        params = [PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL];
        break;

      case 'jefe_operaciones':
        // Entregas + disponibilidad (desde 2026-11-28 la gestiona Operaciones en lugar de ACP).
        whereClause = `(status::text = ANY($1) OR status::text = ANY($2)
          OR (extra->>'availability_stage' = ANY($3))
          OR (extra->>'availability_stage' = 'confirmed' AND reservation_email_sent_at IS NULL))`;
        params = [[
          PRIVATE_PURCHASE_STATES.CONTRACT_AVAILABLE,
          PRIVATE_PURCHASE_STATES.DELIVERY_DATES_REQUESTED,
          PRIVATE_PURCHASE_STATES.DELIVERY_DATES_SUBMITTED,
          PRIVATE_PURCHASE_STATES.CALENDAR_EVENTS_CREATED,
          PRIVATE_PURCHASE_STATES.WAITING_DISPATCH,
          PRIVATE_PURCHASE_STATES.DISPATCH_READY,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_GENERATED,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_DRAFT_READY,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_TECH_ASSIGNED,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_LOGISTICS_SIGNED
        ], [
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_REQUESTED,
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CU_PENDING,
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_IMPORT_PENDING,
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CONFIRMED,
          PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_REJECTED,
        ], ['requested', 'cu_pending', 'import_pending', 'rejected']];
        break;

      case 'jefe_logistica':
        whereClause = 'status = ANY($1)';
        params = [[
          PRIVATE_PURCHASE_STATES.DELIVERY_DATES_SUBMITTED,
          PRIVATE_PURCHASE_STATES.WAITING_DISPATCH,
          PRIVATE_PURCHASE_STATES.DISPATCH_READY,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_GENERATED,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_DRAFT_READY,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_TECH_ASSIGNED,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_LOGISTICS_SIGNED
        ]];
        break;

      case 'jefe_tecnico':
      case 'jefe_servicio':
      case 'jefe_servicio_tecnico':
        whereClause = 'status = ANY($1)';
        params = [[
          PRIVATE_PURCHASE_STATES.INSPECTION_REQUESTED,
          PRIVATE_PURCHASE_STATES.WAITING_DISPATCH,
          PRIVATE_PURCHASE_STATES.DISPATCH_READY,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_GENERATED,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_DRAFT_READY,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_TECH_ASSIGNED,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_LOGISTICS_SIGNED
        ]];
        break;

      case 'tecnico':
      case 'ing_servicio':
        whereClause = 'status = ANY($1)';
        params = [[
          PRIVATE_PURCHASE_STATES.INSPECTION_REQUESTED,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_LOGISTICS_SIGNED,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_GENERATED
        ]];
        break;

      default:
        // Sin restricciones para otros roles
        whereClause = '1=1';
    }

    const query = `
      SELECT
        id,
        client_snapshot,
        equipment,
        status,
        offer_kind,
        business_case_id,
        client_request_id,
        client_approved_at,
        offer_valid_until,
        created_at,
        updated_at,
        created_by,
        created_by_email,
        notes,
        offer_document_id,
        offer_signed_document_id,
        contract_document_id,
        contract_client_signed_document_id,
        contract_signed_document_id,
        manager_contract_decision,
        manager_contract_decision_at,
        manager_contract_decision_by,
        manager_contract_decision_reason,
        delivery_act_document_id,
        delivery_act_draft_document_id,
        delivery_act_number,
        delivery_act_dispatched_by,
        delivery_act_dispatched_at,
        delivery_act_delivered_by,
        delivery_act_delivered_at,
        delivery_act_generated_at,
        delivery_act_assigned_to_user_id,
        delivery_act_assigned_to_email,
        delivery_act_assigned_to_name,
        delivery_act_assigned_at,
        delivery_act_assigned_by,
        delivery_act_logistics_signed_document_id,
        delivery_act_logistics_signed_at,
        delivery_act_logistics_signed_by,
        delivery_start_at,
        delivery_end_at,
        delivery_notes,
        comodato_document_id,
        client_registered_at,
        provider_email,
        availability_request_notes,
        availability_email_sent_at,
        availability_email_file_id,
        provider_response,
        provider_response_at,\n        reservation_email_sent_at,\n        reservation_email_file_id,\n        reservation_calendar_event_id,\n        reservation_calendar_event_link,\n        includes_starter_kit,\n        operations_notes,\n        estimated_arrival_at,\n        estimated_arrival_updated_at,\n        equipment_arrived_at,\n        equipment_arrived_by,
        dispatch_items_json,
        dispatch_notes,
        delivery_act_observations_json,
        inspection_request_id,\n        inspection_acta_document_id,\n        inspection_requested_at,\n        inspection_min_date,\n        inspection_max_date,\n        inspection_proposed_date,\n        inspection_proposed_notes,\n        inspection_proposed_at,\n        inspection_proposed_by,\n        inspection_proposed_by_email,\n        inspection_coordination_status,\n        inspection_review_notes,\n        inspection_reviewed_at,\n        inspection_reviewed_by,\n        inspection_reviewed_by_email,\n        inspection_scheduled_date,\n        inspection_coordination_notes,\n        inspection_coordinated_at,\n        inspection_coordinated_by,\n        inspection_coordinated_by_email,\n        site_inspection,\n        site_inspection_status,\n        site_inspection_result,\n        site_inspection_follow_up_date,\n        site_inspection_report_document_id,\n        site_inspection_report_link,\n        site_inspection_report_generated_at,\n        site_inspection_ready_for_installation,\n        site_inspection_requires_reinspection,\n        site_inspection_updated_at,\n        site_inspection_updated_by,\n        site_inspection_updated_by_email,\n        installation_workflow,\n        provider_contract_received_at,\n        provider_contract_received_by,\n        provider_contract_document_id,\n        provider_contract_uploaded_at,\n        provider_contract_uploaded_by,
        extra\n      FROM private_purchase_requests
      WHERE ${whereClause}
      ORDER BY
        CASE
          WHEN status = '${PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_CLIENT_SIGNATURE}' THEN 1
          WHEN status = '${PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL}' THEN 2
          WHEN status = '${PRIVATE_PURCHASE_STATES.CONTRACT_AVAILABLE}' THEN 3
          WHEN status = '${PRIVATE_PURCHASE_STATES.DELIVERY_DATES_REQUESTED}' THEN 4
          WHEN status = '${PRIVATE_PURCHASE_STATES.DELIVERY_DATES_SUBMITTED}' THEN 5
          WHEN status = '${PRIVATE_PURCHASE_STATES.WAITING_DISPATCH}' THEN 6
          WHEN status = '${PRIVATE_PURCHASE_STATES.DELIVERY_ACT_DRAFT_READY}' THEN 7
          WHEN status = '${PRIVATE_PURCHASE_STATES.DELIVERY_ACT_TECH_ASSIGNED}' THEN 8
          WHEN status = '${PRIVATE_PURCHASE_STATES.DELIVERY_ACT_LOGISTICS_SIGNED}' THEN 9
          ELSE 10
        END,
        created_at DESC
    `;

    logger.debug('[FLOW_PRIVADA][BE][LIST_BY_ROLE][QUERY]', {
      role,
      userId: user?.id,
      userRole: user?.role,
      whereClause,
      params
    });
    const { rows } = await db.query(query, params);
    this._normalizeOfferKindsInRows(rows);
    this._attachSiteInspectionState(rows);
    this._attachInstallationWorkflowState(rows);
    logger.debug('[FLOW_PRIVADA][BE][LIST_BY_ROLE][RESULT]', {
      role,
      count: rows.length
    });
    await this._autoResolveClientRegistration(rows, user);
    await this._attachClientRequestSnapshot(rows);
    await this._attachChecklistState(rows);
    rows.forEach((row) => {
      row.availability_stage = this._effectiveAvailabilityStage(row);
      row.availability_parallel = this._usesParallelAvailability(row);
    });
    return rows;
  }

  /**
   * Transicion de estado con validacion - FASE 6: auditoría contrato errores
   */
  // Respuesta del cliente registrada en compras -> la oferta enviada del BC vinculado queda igual.
  // fromBusinessCase evita el eco cuando la decision ya nacio en el BC.
  async _syncOfferDecisionToBusinessCase(purchaseId, decision, reason, user) {
    try {
      const { rows } = await db.query('SELECT business_case_id FROM private_purchase_requests WHERE id = $1', [purchaseId]);
      if (!rows[0]?.business_case_id) return;
      const { applyPurchaseOfferDecisionToBusinessCase } = require('../business-case/businessCaseOffer.service');
      await applyPurchaseOfferDecisionToBusinessCase({ businessCaseId: rows[0].business_case_id, decision, reason, user });
    } catch (error) {
      logger.warn({ purchaseId, decision, error: error?.message || String(error) }, 'No se pudo reflejar la respuesta del cliente en el Business Case');
    }
  }

  async transitionState(purchaseId, toState, user, reason = '', { fromBusinessCase = false } = {}) {
    logger.debug(`[FLOW_PRIVADA][BE][FASE6][ERROR_CONTRACT][MISMATCH] Verificando contrato error para transitionState`);

    const { rows } = await db.query(
      'SELECT status FROM private_purchase_requests WHERE id = $1 LIMIT 1',
      [purchaseId]
    );
    const currentState = rows[0]?.status;
    if (!currentState) {
      const error = new Error('Solicitud no encontrada');
      error.status = 404;
      throw error;
    }

    // Confirmar/rechazar disponibilidad en la pista paralela (comodato con BC): no mueve el status.
    if ([PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CONFIRMED, PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_REJECTED].includes(toState)) {
      const ctx = await this._getAvailabilityContext(purchaseId);
      if (ctx && this._usesParallelAvailability(ctx)) {
        if (this._effectiveAvailabilityStage(ctx) !== 'requested') {
          const error = new Error('La disponibilidad no esta pendiente de confirmacion');
          error.status = 409;
          error.code = 'INVALID_STATE';
          throw error;
        }
        const stage = toState === PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CONFIRMED ? 'confirmed' : 'rejected';
        return this._advanceAvailability(ctx, stage, user, reason);
      }
    }

    // FASE 6: Validar contrato de errores consistente
    if (toState === PRIVATE_PURCHASE_STATES.CONTRACT_REJECTED && (!reason || reason.trim().length === 0)) {
      logger.debug(`[FLOW_PRIVADA][BE][FASE6][ERROR_CONTRACT][MISMATCH] Falta reason obligatorio para contract_rejected`);
      const error = new Error('Motivo de rechazo es obligatorio');
      error.status = 400;
      error.code = 'GERENCIA_REJECTION_REASON_REQUIRED';
      error.message = 'Motivo de rechazo es obligatorio';
      error.details = { requiredField: 'reason', forState: 'contract_rejected' };
      throw error;
    }

    if (toState === PRIVATE_PURCHASE_STATES.OFFER_REJECTED_BY_COMMERCIAL) {
      const isCommercial = this._hasRoleToken(user, 'comercial') && !this._hasRoleToken(user, 'jefe_comercial');
      if (!isCommercial) {
        const error = new Error('Solo comercial puede rechazar la oferta');
        error.status = 403;
        error.code = 'ROLE_NOT_ALLOWED';
        throw error;
      }
      if (![PRIVATE_PURCHASE_STATES.OFFER_SENT, PRIVATE_PURCHASE_STATES.PENDING_CLIENT_SIGNATURE].includes(currentState)) {
        const error = new Error('La oferta solo puede rechazarse cuando está enviada al cliente');
        error.status = 409;
        error.code = 'INVALID_STATE';
        throw error;
      }
    }

    if (toState === PRIVATE_PURCHASE_STATES.PRICE_IMPROVEMENT_REQUESTED) {
      const isJefeComercial = this._hasAnyRoleToken(user, ['jefe_comercial']);
      if (!isJefeComercial) {
        const error = new Error('Solo jefe comercial puede solicitar mejora de precios');
        error.status = 403;
        error.code = 'ROLE_NOT_ALLOWED';
        throw error;
      }
      if (currentState !== PRIVATE_PURCHASE_STATES.OFFER_REJECTED_BY_COMMERCIAL) {
        const error = new Error('La mejora de precios solo aplica tras rechazo de oferta por comercial');
        error.status = 409;
        error.code = 'INVALID_STATE';
        throw error;
      }
    }

    if (toState === PRIVATE_PURCHASE_STATES.REJECTED && currentState === PRIVATE_PURCHASE_STATES.OFFER_REJECTED_BY_COMMERCIAL) {
      const isJefeComercial = this._hasAnyRoleToken(user, ['jefe_comercial']);
      if (!isJefeComercial) {
        const error = new Error('Solo jefe comercial puede confirmar el rechazo final');
        error.status = 403;
        error.code = 'ROLE_NOT_ALLOWED';
        throw error;
      }
    }

    logger.debug(`[FLOW_PRIVADA][BE][FASE6][ERROR_CONTRACT][FIXED] Contrato errores validado para transitionState`);

    const transitionResult = await PrivatePurchaseStateMachine.transition(purchaseId, toState, user.id, reason, {
      user_role: user.role,
      user_name: user.fullname || user.name,
      user_email: user.email
    });

    // Embudo CRM: estados de la negociacion de la oferta que no tienen su propia llamada de
    // sincronizacion. No bloquea el flujo de compras si el CRM falla.
    const crmStage = {
      [PRIVATE_PURCHASE_STATES.PRICE_IMPROVEMENT_REQUESTED]: [crmPurchaseSyncService.STAGE_NAMES.NEGOTIATION, null],
      [PRIVATE_PURCHASE_STATES.PENDING_CLIENT_SIGNATURE]: [crmPurchaseSyncService.STAGE_NAMES.ACCEPTANCE, null],
      [PRIVATE_PURCHASE_STATES.REJECTED]: [crmPurchaseSyncService.STAGE_NAMES.CLOSED_LOST, 'lost'],
      // Contrato cerrado: la oportunidad pasa a la fase de entrega apenas el contrato queda firmado
      // por ambas partes (antes esperaba a que operaciones pidiera fechas y quedaba en "Contratos").
      [PRIVATE_PURCHASE_STATES.CONTRACT_AVAILABLE]: [crmPurchaseSyncService.STAGE_NAMES.DELIVERY, null],
      [PRIVATE_PURCHASE_STATES.DELIVERY_DATES_REQUESTED]: [crmPurchaseSyncService.STAGE_NAMES.DELIVERY, null],
      [PRIVATE_PURCHASE_STATES.WAITING_DISPATCH]: [crmPurchaseSyncService.STAGE_NAMES.DELIVERY, null],
      [PRIVATE_PURCHASE_STATES.DISPATCH_READY]: [crmPurchaseSyncService.STAGE_NAMES.DELIVERY, null],
      [PRIVATE_PURCHASE_STATES.DELIVERY_ACT_GENERATED]: [crmPurchaseSyncService.STAGE_NAMES.DELIVERY, null],
    }[toState];
    if (crmStage) {
      try {
        await crmPurchaseSyncService.syncPrivatePurchaseStage(purchaseId, crmStage[0], user, crmStage[1]);
      } catch (crmSyncError) {
        logger.warn({ crmSyncError, purchaseId, toState }, 'No se pudo sincronizar el estado de la compra privada con CRM');
      }
    }

    if (toState === PRIVATE_PURCHASE_STATES.OFFER_REJECTED_BY_COMMERCIAL && !fromBusinessCase) {
      await this._syncOfferDecisionToBusinessCase(purchaseId, 'rejected', reason, user);
    }

    return transitionResult;
  }


  async sendOffer(purchaseId, { offerBase64, fileName, mimeType } = {}, user) {
    if (!offerBase64 || !fileName) {
      const error = new Error('Archivo de oferta requerido');
      error.status = 400;
      throw error;
    }

    const { rows } = await db.query(
      'SELECT offer_document_id, status, client_snapshot, drive_folder_id FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const purchase = rows[0];
    const isImprovementFlow = purchase.status === PRIVATE_PURCHASE_STATES.PRICE_IMPROVEMENT_REQUESTED;
    const isAcp = this._hasRoleToken(user, 'acp_comercial');
    const isBackoffice = this._hasRoleToken(user, 'backoffice');

    if (isImprovementFlow && !isAcp) {
      const error = new Error('La oferta con mejora de precios debe ser cargada por ACP Comercial');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    if (!isImprovementFlow && !isBackoffice && !isAcp) {
      const error = new Error('Solo backoffice o ACP Comercial pueden cargar oferta');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    if (!isImprovementFlow && purchase.offer_document_id) {
      const error = new Error('Oferta ya fue subida anteriormente');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      error.details = { docType: 'OFFER', existingRef: purchase.offer_document_id };
      throw error;
    }

    const folderId = await this._ensureDriveFolder(purchaseId, purchase.client_snapshot, purchase.drive_folder_id);
    const stored = await uploadBase64File(fileName, offerBase64, mimeType || 'application/pdf', folderId);

    const { rows: updatedRows } = await db.query(
      `UPDATE private_purchase_requests
          SET offer_document_id = $1,
              offer_signed_document_id = CASE WHEN $3 THEN NULL ELSE offer_signed_document_id END,
              offer_signed_uploaded_at = CASE WHEN $3 THEN NULL ELSE offer_signed_uploaded_at END,
              updated_at = NOW()
        WHERE id = $2
        RETURNING *`,
      [stored.id, purchaseId, isImprovementFlow]
    );

    const transitionReason = isImprovementFlow
      ? 'Oferta mejorada enviada por ACP Comercial'
      : 'Oferta enviada';
    await this.transitionState(purchaseId, PRIVATE_PURCHASE_STATES.OFFER_SENT, user, transitionReason);
    try {
      await crmPurchaseSyncService.syncPrivatePurchaseStage(purchaseId, crmPurchaseSyncService.STAGE_NAMES.PROPOSAL_PRESENTATION, user);
    } catch (crmSyncError) {
      logger.warn({ crmSyncError, purchaseId }, 'No se pudo sincronizar envio de oferta privada con CRM');
    }

    return {
      ...updatedRows[0],
      offer_document_id: stored.id,
      offer_document_link: stored.webViewLink || null
    };
  }

  async requestDeliveryDates(purchaseId, user) {
    await ensurePrivateSiteInspectionColumns();
    const { rows } = await db.query(
      `SELECT status,
              created_by,
              client_snapshot,
              equipment_arrived_at,
              inspection_request_id,
              inspection_scheduled_date,
              site_inspection,
              site_inspection_status,
              site_inspection_result,
              site_inspection_follow_up_date,
              site_inspection_ready_for_installation,
              offer_kind,
              business_case_id,
              extra
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const isOperationsRole = this._hasRoleToken(user, 'operaciones');

    if (!isOperationsRole) {
      const error = new Error('Solo operaciones puede solicitar fecha de entrega');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    const currentStatus = rows[0].status;
    if (currentStatus !== PRIVATE_PURCHASE_STATES.CONTRACT_AVAILABLE) {
      const error = new Error('La solicitud no esta lista para solicitar fecha de entrega');
      error.status = 409;
      error.code = 'INVALID_STATUS';
      error.details = { status: currentStatus };
      throw error;
    }

    // No se exige equipment_arrived_at: operaciones puede coordinar/solicitar
    // fecha de entrega con el cliente usando la fecha tentativa del proveedor
    // (registrada por ACP en Disponibilidad) sin esperar a que el equipo
    // llegue fisicamente -- son dos acciones independientes.
    //
    // La inspeccion de ambiente (F.ST-07) si es obligatoria: antes esta funcion
    // solo validaba el sitio SI ya se habia solicitado una inspeccion, permitiendo
    // solicitar fecha de entrega sin haber inspeccionado nunca. Excepcion: comodato
    // con Business Case vinculado usa su propio mecanismo de inspeccion (no F.ST-07).
    const inspectionHandledByBusinessCase =
      String(rows[0]?.offer_kind || '').toLowerCase() === 'comodato' &&
      Boolean(rows[0]?.business_case_id);

    if (!inspectionHandledByBusinessCase) {
      if (!rows[0]?.inspection_request_id) {
        const error = new Error('Falta solicitar la inspeccion de ambiente antes de solicitar fecha de entrega');
        error.status = 409;
        error.code = 'SITE_INSPECTION_MISSING';
        throw error;
      }
      this._assertSiteReadyForInstallation(rows[0]);
    }

    await this.transitionState(
      purchaseId,
      PRIVATE_PURCHASE_STATES.DELIVERY_DATES_REQUESTED,
      user,
      'Solicitar fechas de entrega'
    );

    // El creador ya recibe aviso de este cambio de estado via el
    // private_purchase_state_transition generico que dispara transitionState.
    return { ok: true };
  }

  async submitDeliveryDates(purchaseId, deliveryDates, deliveryNotes, user) {
    return this.setDeliveryDates(purchaseId, deliveryDates, user, deliveryNotes);
  }

  async uploadDeliveryAct(purchaseId, { fileId, actBase64, fileName, mimeType } = {}, user) {
    const isLogisticsRole = this._hasRoleToken(user, 'logistica');

    if (!isLogisticsRole) {
      const error = new Error('Rol no autorizado para subir acta de entrega');
      error.status = 403;
      error.code = 'FORBIDDEN';
      throw error;
    }

    const { rows: existingRows } = await db.query(
      'SELECT delivery_act_document_id, client_snapshot, drive_folder_id FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );

    if (!existingRows.length) {
      throw new Error('Solicitud no encontrada');
    }

    if (existingRows[0].delivery_act_document_id) {
      const error = new Error('Acta de entrega ya fue subida anteriormente');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      error.details = { docType: 'DELIVERY_ACT', existingRef: existingRows[0].delivery_act_document_id };
      throw error;
    }

    let resolvedFileId = fileId;
    if (!resolvedFileId) {
      if (!actBase64 || !fileName) {
        const error = new Error('Archivo de acta requerido');
        error.status = 400;
        throw error;
      }
      const baseFolderId = await this._ensureDriveFolder(purchaseId, existingRows[0].client_snapshot, existingRows[0].drive_folder_id);
      const targetFolder = await ensureFolder('Acta de entrega', baseFolderId);
      const stored = await uploadBase64File(fileName, actBase64, mimeType || 'application/pdf', targetFolder?.id || baseFolderId);
      resolvedFileId = stored.id;
    }

    const { rows } = await db.query(
      `UPDATE private_purchase_requests
         SET delivery_act_document_id = $1,
             updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [resolvedFileId, purchaseId]
    );

    await this.transitionState(
      purchaseId,
      PRIVATE_PURCHASE_STATES.DELIVERY_ACT_GENERATED,
      user,
      'Acta de entrega-recepcion generada'
    );

    return rows[0];
  }

  /**
   * FASE 2: Upload signed offer with idempotency check
   */
  async uploadSignedOffer(purchaseId, { fileId, signedOfferBase64, fileName, mimeType } = {}, user, { fromBusinessCase = false } = {}) {
    logger.debug(`[FLOW_PRIVADA][BE][FASE2][IDEMPOTENCY][CHECK] Verificando duplicado signed offer para purchase ${purchaseId}`);

    const { rows: existingRows } = await db.query(
      'SELECT offer_signed_document_id, client_snapshot, drive_folder_id FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );

    if (!existingRows.length) {
      throw new Error('Solicitud no encontrada');
    }

    if (existingRows[0].offer_signed_document_id) {
      logger.debug(`[FLOW_PRIVADA][BE][FASE2][IDEMPOTENCY][BLOCKED] Signed offer ya existe para purchase ${purchaseId}`);
      const error = new Error('Oferta firmada ya fue subida anteriormente');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      error.details = { docType: 'SIGNED_OFFER', existingRef: existingRows[0].offer_signed_document_id };
      throw error;
    }

    let resolvedFileId = fileId;
    if (!resolvedFileId) {
      if (!signedOfferBase64 || !fileName) {
        const error = new Error('Archivo de oferta firmada requerido');
        error.status = 400;
        throw error;
      }
      const folderId = await this._ensureDriveFolder(purchaseId, existingRows[0].client_snapshot, existingRows[0].drive_folder_id);
      const stored = await uploadBase64File(fileName, signedOfferBase64, mimeType || 'application/pdf', folderId);
      resolvedFileId = stored.id;
    }

    logger.debug(`[FLOW_PRIVADA][BE][FASE2][IDEMPOTENCY][OK] Signed offer no existe, permitiendo upload para purchase ${purchaseId}`);

    const { rows } = await db.query(
      'UPDATE private_purchase_requests SET offer_signed_document_id = $1, offer_signed_uploaded_at = NOW(), signed_offer_received_at = NOW(), updated_at = NOW() WHERE id = $2 RETURNING *',
      [resolvedFileId, purchaseId]
    );

    await this.transitionState(purchaseId, PRIVATE_PURCHASE_STATES.OFFER_SIGNED, user, 'Oferta firmada recibida');
    if (!fromBusinessCase) await this._syncOfferDecisionToBusinessCase(purchaseId, 'accepted', null, user);
    try {
      // Oferta firmada por el cliente = aceptada: la oportunidad pasa a Contratos.
      await crmPurchaseSyncService.syncPrivatePurchaseStage(purchaseId, crmPurchaseSyncService.STAGE_NAMES.CONTRACTS, user);
    } catch (crmSyncError) {
      logger.warn({ crmSyncError, purchaseId }, 'No se pudo sincronizar oferta firmada privada con CRM');
    }


    return rows[0];
  }

  /**
   * FASE 2: Upload contract with idempotency check
   */
  async uploadContract(purchaseId, { fileId, contractBase64, fileName, mimeType } = {}, user) {
    // Solo backoffice/comercial sube el contrato borrador.
    // La aprobación de gerencia y la firma de ACP tienen sus propios endpoints.
    await ensurePrivateExtraColumn();
    await this._assertNotPaused(purchaseId);

    const { rows: existingRows } = await db.query(
      'SELECT status, contract_document_id, inspection_request_id, offer_kind, business_case_id, extra, client_snapshot, drive_folder_id FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );

    if (!existingRows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const isBackofficeRole = this._hasRoleToken(user, 'backoffice');
    const isComercialRole  = this._hasAnyRoleToken(user, ['comercial', 'asesor', 'analista', 'jefe_comercial', 'gerencia', 'acp_comercial']);

    if (!isBackofficeRole && !isComercialRole) {
      const error = new Error('Acceso denegado para subir contrato borrador');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    // Comodato con BC: la disponibilidad corre en paralelo a la oferta y debe cerrar (proforma
    // firmada) antes del contrato. Antes solo lo exigia la UI.
    const isBcComodato = Boolean(existingRows[0].business_case_id)
      && String(existingRows[0].offer_kind || '').toLowerCase() === 'comodato';
    // Con stock interno reservado no hay proforma del proveedor: la reserva vale como disponibilidad.
    const hasInternalReservation = Boolean(existingRows[0].extra?.internal_reservation?.unit_id)
      && !existingRows[0].extra?.internal_reservation?.released_at;
    if (isBcComodato && !existingRows[0].extra?.proforma_signed_file_id && !hasInternalReservation) {
      const error = new Error('Antes del contrato se debe confirmar la disponibilidad y subir la proforma firmada');
      error.status = 409;
      error.code = 'AVAILABILITY_REQUIRED_BEFORE_CONTRACT';
      throw error;
    }
    if (isBcComodato && !existingRows[0].inspection_request_id) {
      const bcInspection = await this._getBusinessCaseInspection(existingRows[0].business_case_id);
      if (bcInspection?.status !== 'completed') {
        const error = new Error('Antes del contrato se necesita la inspeccion de ambiente del Business Case completada o una inspeccion operativa solicitada');
        error.status = 409;
        error.code = 'INSPECTION_REQUIRED_BEFORE_CONTRACT';
        throw error;
      }
    }

    // Validar el estado ANTES de guardar: antes se guardaba el documento y luego fallaba la
    // transición (p. ej. con el registro del cliente en curso), y el reintento decía "ya fue subido".
    if (!existingRows[0].contract_document_id
      && !PrivatePurchaseStateMachine.canTransition(existingRows[0].status, PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_CLIENT_SIGNATURE)) {
      const error = new Error('El contrato se genera cuando el cliente ya está registrado en el sistema');
      error.status = 409;
      error.code = 'INVALID_STATUS_FOR_CONTRACT';
      error.details = { currentStatus: existingRows[0].status };
      throw error;
    }

    if (existingRows[0].contract_document_id) {
      const error = new Error('Contrato borrador ya fue subido anteriormente');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      error.details = { docType: 'CONTRACT_DRAFT', existingRef: existingRows[0].contract_document_id };
      throw error;
    }

    let resolvedFileId = fileId;
    if (!resolvedFileId) {
      if (!contractBase64 || !fileName) {
        throw Object.assign(new Error('Archivo de contrato requerido'), { status: 400 });
      }
      const baseFolderId = await this._ensureDriveFolder(purchaseId, existingRows[0].client_snapshot, existingRows[0].drive_folder_id);
      const targetFolder = await ensureFolder('Contrato borrador', baseFolderId);
      const stored = await uploadBase64File(fileName, contractBase64, mimeType || 'application/pdf', targetFolder?.id || baseFolderId);
      resolvedFileId = stored.id;
    }

    const { rows } = await db.query(
      `UPDATE private_purchase_requests
           SET contract_document_id = $1,
               updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
      [resolvedFileId, purchaseId]
    );

    await this.transitionState(
      purchaseId,
      PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_CLIENT_SIGNATURE,
      user,
      'Contrato borrador cargado, pendiente firma cliente'
    );
    try {
      await crmPurchaseSyncService.syncPrivatePurchaseStage(purchaseId, crmPurchaseSyncService.STAGE_NAMES.CONTRACTS, user);
    } catch (crmSyncError) {
      logger.warn({ crmSyncError, purchaseId }, 'No se pudo sincronizar contrato privado con CRM');
    }

    return rows[0];
  }

  /**
   * Gerencia General aprueba o rechaza el contrato.
   * Aprobado → permanece en pending_contract_approval (ACP deberá subir el firmado).
   * Rechazado → transiciona a contract_rejected.
   */
  async registerManagerContractDecision(purchaseId, { decision, reason } = {}, user) {
    const isGerencia = this._hasAnyRoleToken(user, ['gerencia', 'gerencia_general', 'jefe_comercial']);
    if (!isGerencia) {
      throw Object.assign(new Error('Solo gerencia puede aprobar o rechazar el contrato'), { status: 403, code: 'ROLE_NOT_ALLOWED' });
    }

    if (!['approved', 'rejected'].includes(decision)) {
      throw Object.assign(new Error('Decisión inválida: debe ser approved o rejected'), { status: 400 });
    }

    const { rows } = await db.query(
      'SELECT id, status, manager_contract_decision FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );

    if (!rows.length) {
      throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
    }

    const purchase = rows[0];

    if (purchase.status !== PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL) {
      throw Object.assign(
        new Error(`El expediente no está en estado pendiente de aprobación (estado actual: ${purchase.status})`),
        { status: 409, code: 'INVALID_STATUS' }
      );
    }

    if (purchase.manager_contract_decision) {
      // Idempotente: ya tiene decisión
      const { rows: current } = await db.query('SELECT * FROM private_purchase_requests WHERE id = $1', [purchaseId]);
      return current[0];
    }

    const { rows: updated } = await db.query(
      `UPDATE private_purchase_requests
           SET manager_contract_decision        = $1,
               manager_contract_decision_reason = $2,
               manager_contract_decision_at     = NOW(),
               manager_contract_decision_by     = $3,
               updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
      [decision, reason || null, user?.id || null, purchaseId]
    );

    if (decision === 'rejected') {
      await this.transitionState(
        purchaseId,
        PRIVATE_PURCHASE_STATES.CONTRACT_REJECTED,
        user,
        reason ? `Contrato rechazado por gerencia: ${reason}` : 'Contrato rechazado por gerencia'
      );
    }

    logger.info(`[CONTRACT_DECISION] purchase=${purchaseId} decision=${decision} by=${user?.id}`);
    return updated[0];
  }

  /**
   * ACP Comercial sube el contrato firmado, una vez que gerencia lo aprobó.
   */
  async uploadAcpSignedContract(purchaseId, { fileId, contractBase64, fileName, mimeType } = {}, user) {
    const { rows } = await db.query(
      'SELECT id, status, manager_contract_decision, contract_signed_document_id, client_snapshot, drive_folder_id FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );

    if (!rows.length) {
      throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
    }

    const purchase = rows[0];

    if (purchase.manager_contract_decision !== 'approved') {
      throw Object.assign(
        new Error('Gerencia debe aprobar el contrato antes de que ACP pueda subir el firmado'),
        { status: 409, code: 'GERENCIA_APPROVAL_REQUIRED' }
      );
    }

    if (purchase.contract_signed_document_id) {
      const err = new Error('Contrato firmado ya fue subido anteriormente');
      err.status = 409;
      err.code = 'DOC_ALREADY_EXISTS';
      err.details = { docType: 'CONTRACT_SIGNED', existingRef: purchase.contract_signed_document_id };
      throw err;
    }

    let resolvedFileId = fileId;
    if (!resolvedFileId) {
      if (!contractBase64 || !fileName) {
        throw Object.assign(new Error('Archivo de contrato firmado requerido'), { status: 400 });
      }
      const baseFolderId = await this._ensureDriveFolder(purchaseId, purchase.client_snapshot, purchase.drive_folder_id);
      const targetFolder = await ensureFolder('Contrato firmado ACP', baseFolderId);
      const stored = await uploadBase64File(fileName, contractBase64, mimeType || 'application/pdf', targetFolder?.id || baseFolderId);
      resolvedFileId = stored.id;
    }

    const { rows: updated } = await db.query(
      `UPDATE private_purchase_requests
           SET contract_signed_document_id = $1,
               contract_signed_uploaded_at  = NOW(),
               updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
      [resolvedFileId, purchaseId]
    );

    await this.transitionState(
      purchaseId,
      PRIVATE_PURCHASE_STATES.CONTRACT_AVAILABLE,
      user,
      'Contrato firmado por ACP — disponible para entrega'
    );

    return updated[0];
  }

  /**
   * FASE 2: Upload client-signed contract
   */
  async uploadClientSignedContract(purchaseId, { fileId, contractBase64, fileName, mimeType } = {}, user) {
    logger.debug(`[FLOW_PRIVADA][BE][FASE2][IDEMPOTENCY][CHECK] Verificando duplicado contrato firmado cliente para purchase ${purchaseId}`);

    const { rows } = await db.query(
      'SELECT status, contract_document_id, contract_client_signed_document_id, client_snapshot, drive_folder_id FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const purchase = rows[0];
    const isManagerRole = this._hasAnyRoleToken(user, ['gerencia', 'gerente']);
    const isBackofficeRole = this._hasRoleToken(user, 'backoffice');
    const isCommercialRole = this._hasAnyRoleToken(user, ['comercial', 'asesor']);

    if (!isCommercialRole || isBackofficeRole || isManagerRole) {
      const error = new Error('Acceso denegado para subir contrato firmado por cliente');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    if (!purchase.contract_document_id) {
      const error = new Error('Debe existir un contrato borrador antes de subir la firma del cliente');
      error.status = 409;
      error.code = 'CONTRACT_DRAFT_REQUIRED';
      throw error;
    }

    if (purchase.status !== PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_CLIENT_SIGNATURE) {
      const error = new Error('La solicitud no esta lista para subir la firma del cliente');
      error.status = 409;
      error.code = 'INVALID_STATUS';
      error.details = { status: purchase.status };
      throw error;
    }

    // Validar el resto de documentos de gerencia ANTES de guardar el archivo: si la transicion
    // falla despues de guardarlo, el reintento choca con DOC_ALREADY_EXISTS y la compra se traba.
    const docsCheck = await PrivatePurchaseStateMachine._checkRequiredDocumentsForGerencia(purchaseId);
    const missingDocs = (docsCheck.missingDocs || []).filter((doc) => doc !== 'CONTRACT_CLIENT_SIGNED');
    if (missingDocs.length) {
      const docLabels = {
        CLIENT_REGISTRATION: 'registro del cliente',
        LOPDP_APPROVAL: 'consentimiento LOPDP',
        CLIENT_ID: 'documento de identidad del cliente',
        ACP_RESPONSE: 'respuesta de disponibilidad del ACP',
        OFFER_DOCUMENT: 'oferta',
        SIGNED_OFFER: 'oferta firmada por el cliente',
        CONTRACT_DRAFT: 'contrato borrador',
      };
      const error = new Error(`Faltan documentos para enviar a gerencia: ${missingDocs.map((doc) => docLabels[doc] || doc).join(', ')}`);
      error.status = 409;
      error.code = 'DOCS_INCOMPLETE_FOR_GERENCIA';
      error.details = { missingDocs };
      throw error;
    }

    // Compras trabadas por el error anterior: el archivo ya esta, solo falta pasar a gerencia.
    if (purchase.contract_client_signed_document_id) {
      await this.transitionState(
        purchaseId,
        PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL,
        user,
        'Contrato firmado por cliente ya cargado, reenviado a aprobacion de gerencia'
      );
      const { rows: resumedRows } = await db.query('SELECT * FROM private_purchase_requests WHERE id = $1', [purchaseId]);
      return resumedRows[0];
    }

    let resolvedFileId = fileId;
    if (!resolvedFileId) {
      if (!contractBase64 || !fileName) {
        const error = new Error('Archivo de contrato firmado por cliente requerido');
        error.status = 400;
        throw error;
      }
      const baseFolderId = await this._ensureDriveFolder(purchaseId, purchase.client_snapshot, purchase.drive_folder_id);
      const targetFolder = await ensureFolder('Contrato firmado cliente', baseFolderId);
      const stored = await uploadBase64File(fileName, contractBase64, mimeType || 'application/pdf', targetFolder?.id || baseFolderId);
      resolvedFileId = stored.id;
    } else {
      // Si recibimos un ID externo, resolver integridad en segundo plano
      resolveExternalDriveIntegrity(resolvedFileId, drive)
        .catch((err) => logger.warn({ err, fileId: resolvedFileId }, "Error resolviendo integridad externa para contrato privado"));
    }

    const { rows: updatedRows } = await db.query(
      `UPDATE private_purchase_requests
         SET contract_client_signed_document_id = $1,
             contract_client_signed_uploaded_at = NOW(),
             contract_client_signed_by = $3,
             updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [resolvedFileId, purchaseId, user?.id || null]
    );

    await this.transitionState(
      purchaseId,
      PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL,
      user,
      'Contrato firmado por cliente cargado, pendiente aprobacion de gerencia'
    );

    await this.ensureBusinessCaseForComodato(purchaseId, user, updatedRows[0]);

    return updatedRows[0];
  }

  /**
   * Documento de identidad del cliente (CLIENT_ID), exigido por gerencia para clientes privados.
   * Los clientes que ya estaban aprobados casi nunca lo tienen y el registro automatico no lo pide,
   * asi que se sube desde la compra: queda en client_snapshot.id_file_id y, si el cliente aprobado
   * no lo tenia, tambien en client_requests para reutilizarlo en las siguientes compras.
   * Si la compra estaba trabada esperando ese documento, la reenvia a gerencia.
   */
  async uploadClientIdDocument(purchaseId, { fileBase64, fileName, mimeType } = {}, user) {
    if (!fileBase64 || !fileName) {
      throw Object.assign(new Error('Archivo del documento de identidad requerido'), { status: 400 });
    }
    const { rows } = await db.query(
      `SELECT id, status, client_snapshot, client_request_id, drive_folder_id, contract_client_signed_document_id
         FROM private_purchase_requests WHERE id = $1`,
      [purchaseId]
    );
    const purchase = rows[0];
    if (!purchase) throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });

    const baseFolderId = await this._ensureDriveFolder(purchaseId, purchase.client_snapshot, purchase.drive_folder_id);
    const targetFolder = await ensureFolder('Documentos cliente', baseFolderId);
    const stored = await uploadBase64File(fileName, fileBase64, mimeType || 'application/pdf', targetFolder?.id || baseFolderId);

    await db.query(
      `UPDATE private_purchase_requests
          SET client_snapshot = jsonb_set(COALESCE(client_snapshot, '{}'::jsonb), '{id_file_id}', to_jsonb($2::text)),
              updated_at = NOW()
        WHERE id = $1`,
      [purchaseId, stored.id]
    );

    const clientRequestId = purchase.client_request_id
      || purchase.client_snapshot?.registered_client_id
      || purchase.client_snapshot?.client_request_id
      || null;
    if (clientRequestId) {
      await db.query(
        `UPDATE client_requests SET id_file_id = $1, updated_at = NOW()
          WHERE id::text = $2::text AND id_file_id IS NULL`,
        [stored.id, String(clientRequestId)]
      );
    }

    let resumed = false;
    if (purchase.status === PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_CLIENT_SIGNATURE && purchase.contract_client_signed_document_id) {
      try {
        await this.transitionState(purchaseId, PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL, user,
          'Documento de identidad del cliente cargado, contrato enviado a aprobacion de gerencia');
        resumed = true;
      } catch (error) {
        if (error.code !== 'DOCS_INCOMPLETE_FOR_GERENCIA') throw error;
      }
    }

    return { id_file_id: stored.id, resumed };
  }


  /**
   * ACP marca que el contrato físico del proveedor ha llegado.
   * Operación idempotente — si ya está marcado devuelve el estado actual.
   */
  async markProviderContractReceived(purchaseId, user) {
    await ensurePrivateProviderContractColumns();

    const { rows } = await db.query(
      'SELECT id, provider_contract_received_at FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );

    if (!rows.length) {
      throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
    }

    if (rows[0].provider_contract_received_at) {
      // Ya marcado — idempotente
      const { rows: current } = await db.query(
        'SELECT * FROM private_purchase_requests WHERE id = $1',
        [purchaseId]
      );
      return current[0];
    }

    const { rows: updated } = await db.query(
      `UPDATE private_purchase_requests
           SET provider_contract_received_at = NOW(),
               provider_contract_received_by  = $2,
               updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
      [purchaseId, user?.id || null]
    );

    logger.info(`[PROVIDER_CONTRACT][RECEIVED] purchase=${purchaseId} by=${user?.id}`);
    return updated[0];
  }

  /**
   * ACP sube el contrato del proveedor ya firmado a Drive.
   * Requiere que provider_contract_received_at esté definido.
   */
  async uploadProviderContract(purchaseId, { contractBase64, fileName, mimeType } = {}, user) {
    await ensurePrivateProviderContractColumns();

    const { rows } = await db.query(
      'SELECT id, provider_contract_received_at, provider_contract_document_id, client_snapshot, drive_folder_id FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );

    if (!rows.length) {
      throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
    }

    const purchase = rows[0];

    if (!purchase.provider_contract_received_at) {
      throw Object.assign(
        new Error('Debe marcar primero que el contrato del proveedor ha llegado'),
        { status: 409, code: 'PROVIDER_CONTRACT_NOT_RECEIVED' }
      );
    }

    if (purchase.provider_contract_document_id) {
      const err = new Error('Contrato del proveedor ya fue subido anteriormente');
      err.status = 409;
      err.code = 'DOC_ALREADY_EXISTS';
      err.details = { docType: 'PROVIDER_CONTRACT', existingRef: purchase.provider_contract_document_id };
      throw err;
    }

    if (!contractBase64 || !fileName) {
      throw Object.assign(new Error('Archivo de contrato del proveedor requerido'), { status: 400 });
    }

    const baseFolderId = await this._ensureDriveFolder(purchaseId, purchase.client_snapshot, purchase.drive_folder_id);
    const targetFolder = await ensureFolder('Contrato proveedor firmado', baseFolderId);
    const stored = await uploadBase64File(
      fileName,
      contractBase64,
      mimeType || 'application/pdf',
      targetFolder?.id || baseFolderId
    );

    const { rows: updated } = await db.query(
      `UPDATE private_purchase_requests
           SET provider_contract_document_id = $1,
               provider_contract_uploaded_at  = NOW(),
               provider_contract_uploaded_by   = $3,
               updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
      [stored.id, purchaseId, user?.id || null]
    );

    logger.info(`[PROVIDER_CONTRACT][UPLOADED] purchase=${purchaseId} fileId=${stored.id} by=${user?.id}`);
    return updated[0];
  }

  /**
   * Reinicia el flujo de contrato tras un rechazo de gerencia.
   * Limpia todos los campos del contrato y vuelve al estado donde
   * backoffice puede subir un nuevo borrador.
   */
  async restartContractAfterRejection(purchaseId, user) {
    const { rows } = await db.query(
      `SELECT id, status, offer_kind, inspection_request_id, business_case_id, extra
         FROM private_purchase_requests WHERE id = $1`,
      [purchaseId]
    );

    if (!rows.length) {
      throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
    }

    const purchase = rows[0];

    if (purchase.status !== PRIVATE_PURCHASE_STATES.CONTRACT_REJECTED) {
      throw Object.assign(
        new Error(`Solo se puede reiniciar el contrato cuando está rechazado (estado actual: ${purchase.status})`),
        { status: 409, code: 'INVALID_STATUS' }
      );
    }

    // Limpiar todos los campos de contrato para empezar desde cero
    await db.query(
      `UPDATE private_purchase_requests
           SET contract_document_id             = NULL,
               contract_client_signed_document_id = NULL,
               contract_client_signed_uploaded_at = NULL,
               contract_client_signed_by          = NULL,
               contract_signed_document_id       = NULL,
               contract_signed_uploaded_at       = NULL,
               manager_contract_decision         = NULL,
               manager_contract_decision_reason  = NULL,
               manager_contract_decision_at      = NULL,
               manager_contract_decision_by      = NULL,
               updated_at = NOW()
         WHERE id = $1`,
      [purchaseId]
    );

    // Determinar estado de reinicio según el tipo de compra
    const isComodato = String(purchase.offer_kind || '').toLowerCase() === 'comodato';
    const hasInspection = Boolean(purchase.inspection_request_id);
    const restartState = (isComodato && !hasInspection)
      ? PRIVATE_PURCHASE_STATES.CLIENT_REGISTERED
      : PRIVATE_PURCHASE_STATES.INSPECTION_REQUESTED;

    await this.transitionState(
      purchaseId,
      restartState,
      user,
      'Contrato reiniciado tras rechazo — backoffice debe subir nuevo borrador'
    );

    logger.info(`[CONTRACT_RESTART] purchase=${purchaseId} → ${restartState} by=${user?.id}`);

    const { rows: updated } = await db.query(
      'SELECT * FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );
    return updated[0];
  }

  // ----------------------------------------------------------
  // Disponibilidad ACP: pista paralela para comodato con Business Case
  // ----------------------------------------------------------
  // El status de la compra privada es lineal y en un comodato con BC lo ocupa el flujo de
  // oferta/registro/contrato. La disponibilidad se puede pedir apenas el BC es factible, en
  // paralelo a la oferta, y debe estar confirmada antes del contrato: se guarda en
  // extra.availability_stage sin mover el status. Las compras que ya estan en un status de
  // disponibilidad (flujo previo a la oferta) siguen usando el status como siempre.
  static AVAILABILITY_STAGE_BY_STATUS = {
    [PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_REQUESTED]: 'requested',
    [PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CU_PENDING]: 'cu_pending',
    [PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_IMPORT_PENDING]: 'import_pending',
    [PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CONFIRMED]: 'confirmed',
    [PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_REJECTED]: 'rejected',
  };

  static AVAILABILITY_STATUS_BY_STAGE = Object.fromEntries(
    Object.entries(PrivatePurchasesService.AVAILABILITY_STAGE_BY_STATUS).map(([status, stage]) => [stage, status])
  );

  _usesParallelAvailability(purchase = {}) {
    if (PrivatePurchasesService.AVAILABILITY_STAGE_BY_STATUS[purchase.status]) return false;
    return Boolean(purchase.business_case_id) && String(purchase.offer_kind || '').toLowerCase() === 'comodato';
  }

  // Estados posteriores a la disponibilidad y anteriores al contrato (venta/alquiler sin pista paralela).
  static POST_AVAILABILITY_PRE_CONTRACT = new Set([
    PRIVATE_PURCHASE_STATES.OFFER_SENT,
    PRIVATE_PURCHASE_STATES.PENDING_MANAGER_SIGNATURE,
    PRIVATE_PURCHASE_STATES.PENDING_CLIENT_SIGNATURE,
    PRIVATE_PURCHASE_STATES.OFFER_SIGNED,
    PRIVATE_PURCHASE_STATES.PRICE_IMPROVEMENT_REQUESTED,
    PRIVATE_PURCHASE_STATES.CLIENT_REGISTRATION_REQUESTED,
    PRIVATE_PURCHASE_STATES.CLIENT_REGISTERED,
    PRIVATE_PURCHASE_STATES.INSPECTION_REQUESTED,
    'inspection_coordinated',
  ].filter(Boolean));

  _effectiveAvailabilityStage(purchase = {}) {
    const byStatus = PrivatePurchasesService.AVAILABILITY_STAGE_BY_STATUS[purchase.status];
    if (byStatus) return byStatus;
    if (this._usesParallelAvailability(purchase)) return purchase.extra?.availability_stage || null;
    // Venta/alquiler: enviar la oferta saca el status de acp_availability_confirmed, pero la
    // disponibilidad sigue confirmada hasta el contrato. Antes la proforma (que el contrato exige)
    // quedaba bloqueada si backoffice enviaba la oferta antes de que ACP la gestionara.
    if ((purchase.provider_response_at || purchase.provider_response)
      && PrivatePurchasesService.POST_AVAILABILITY_PRE_CONTRACT.has(purchase.status)) return 'confirmed';
    return null;
  }

  _isContractStageOrLater(status) {
    return [
      PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_CLIENT_SIGNATURE,
      PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL,
      PRIVATE_PURCHASE_STATES.CONTRACT_AVAILABLE,
      PRIVATE_PURCHASE_STATES.DELIVERY_DATES_REQUESTED,
      PRIVATE_PURCHASE_STATES.DELIVERY_DATES_SUBMITTED,
      PRIVATE_PURCHASE_STATES.CALENDAR_EVENTS_CREATED,
      PRIVATE_PURCHASE_STATES.WAITING_DISPATCH,
      PRIVATE_PURCHASE_STATES.DISPATCH_READY,
      PRIVATE_PURCHASE_STATES.DELIVERY_ACT_DRAFT_READY,
      PRIVATE_PURCHASE_STATES.DELIVERY_ACT_TECH_ASSIGNED,
      PRIVATE_PURCHASE_STATES.DELIVERY_ACT_LOGISTICS_SIGNED,
      PRIVATE_PURCHASE_STATES.DELIVERY_ACT_GENERATED,
    ].includes(status);
  }

  async _getBusinessCaseInspection(businessCaseId) {
    if (!businessCaseId) return null;
    const { rows } = await db.query(
      `SELECT modern_bc_metadata->'environment_inspection_request' AS inspection
         FROM equipment_purchase_requests
        WHERE id = $1`,
      [businessCaseId]
    );
    const inspection = rows[0]?.inspection;
    if (!inspection || typeof inspection !== 'object') return null;
    return {
      status: inspection.status || 'requested',
      result: inspection.result || null,
      inspection_date: inspection.inspection_date || null,
      report_link: inspection.report_link || null,
      acta_document_link: inspection.acta_document_link || null,
      requested_at: inspection.requested_at || null,
      result_registered_at: inspection.result_registered_at || null,
    };
  }

  async _getAvailabilityContext(purchaseId) {
    const { rows } = await db.query(
      'SELECT id, status, business_case_id, offer_kind, extra FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );
    return rows[0] || null;
  }

  async _advanceAvailability(purchase, stage, user, reason) {
    if (!this._usesParallelAvailability(purchase)) {
      return this.transitionState(purchase.id, PrivatePurchasesService.AVAILABILITY_STATUS_BY_STAGE[stage], user, reason);
    }
    await db.query(
      `UPDATE private_purchase_requests
          SET extra = COALESCE(extra, '{}'::jsonb) || jsonb_build_object(
                'availability_stage', $2::text,
                'availability_stage_at', NOW()::text,
                'availability_stage_by', $3::integer,
                'availability_stage_reason', $4::text
              ),
              updated_at = NOW()
        WHERE id = $1`,
      [purchase.id, stage, Number(user?.id) || null, reason || null]
    );
    logger.info({ purchaseId: purchase.id, stage, userId: user?.id }, '[FLOW_PRIVADA][ACP][PARALELO] Disponibilidad avanzada sin mover el status');
    return { parallel: true, availability_stage: stage };
  }

  // ── Stock interno (comodato con BC) ─────────────────────────────────────────
  // Mismo criterio que la pestaña Disponibilidad (AvailabilityTab#matchesAnyModel):
  // unidades no_asignado cuyo modelo/nombre contiene (o esta contenido en) el
  // modelo/nombre de algun equipo de la compra.
  async findInternalStockCandidates(purchase) {
    const models = (Array.isArray(purchase?.equipment) ? purchase.equipment : [])
      .map((e) => String(e?.model || e?.name || e?.equipment_name || e?.label || '').toLowerCase().trim())
      .filter(Boolean);
    if (!models.length) return [];
    const inventarioService = require('../inventario/inventario.service');
    const rows = await inventarioService.getAllInventario({ estado: 'no_asignado' });
    return (rows || [])
      .map((row) => ({
        unidad_id: row.unidad_id || row.id || null,
        label: row.modelo || row.model || row.item_name || row.nombre || row.name || row.tipo || '',
        serial: row.serial || row.serial_number || null,
      }))
      .filter((unit) => {
        const label = String(unit.label).toLowerCase();
        return unit.unidad_id && label && models.some((m) => label.includes(m) || m.includes(label));
      });
  }

  // Arranca la pista de disponibilidad de un comodato con BC: primero stock interno; si no hay
  // unidades que coincidan, envia la solicitud al ACP (proveedor). Idempotente y sin lanzar.
  async startAvailabilityTrack(purchaseId, user) {
    try {
      const { rows } = await db.query(
        'SELECT id, status, business_case_id, offer_kind, equipment, extra, forwarded_to_acp_at FROM private_purchase_requests WHERE id = $1',
        [purchaseId]
      );
      const row = rows[0];
      if (!row || !this._usesParallelAvailability(row) || row.forwarded_to_acp_at) return { skipped: true };
      if (row.extra?.internal_reservation?.unit_id && !row.extra.internal_reservation.released_at) return { skipped: true };
      const candidates = await this.findInternalStockCandidates(row).catch(() => []);
      if (candidates.length) {
        logger.info({ purchaseId, candidates: candidates.length }, '[FLOW_PRIVADA][STOCK_INTERNO] Hay stock interno: espera decision del asesor');
        return { internalStock: candidates.length };
      }
      await this.forwardToAcp(purchaseId, user);
      return { forwarded: true };
    } catch (error) {
      logger.warn({ error, purchaseId }, 'No se pudo iniciar la disponibilidad del comodato');
      return { error: error.message };
    }
  }

  async _notifyInternalReservation(purchaseRow, title, message) {
    try {
      const roles = ['jefe_operaciones', 'jefe_comercial'];
      const groups = await Promise.all(roles.map((role) => this._getUsersByRole(role)));
      const recipients = new Set();
      if (purchaseRow?.created_by) recipients.add(Number(purchaseRow.created_by));
      groups.flat().forEach((u) => { if (u?.id) recipients.add(Number(u.id)); });
      for (const userId of recipients) {
        await notificationManager.sendNotification({
          userId,
          customTitle: title,
          customMessage: message,
          type: 'info',
          source: 'private_purchase.internal_reservation',
          priority: 2,
          email: true,
          chat: true,
          meta: { purchase_id: purchaseRow?.id, business_case_id: purchaseRow?.business_case_id || null },
        });
      }
    } catch (error) {
      logger.warn({ error, purchaseId: purchaseRow?.id }, 'No se pudo notificar la reserva interna');
    }
  }

  // Reserva una unidad del stock interno para el BC: la unidad pasa a "reservado" en
  // inventario (queda en su historial) y la disponibilidad se da por confirmada sin proveedor.
  async reserveInternalUnit(purchaseId, unitId, user) {
    await ensurePrivateExtraColumn();
    const { rows } = await db.query(
      'SELECT id, status, business_case_id, offer_kind, extra, equipment, created_by, client_snapshot FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );
    const purchase = rows[0];
    const fail = (status, message, code) => { const e = new Error(message); e.status = status; if (code) e.code = code; return e; };
    if (!purchase) throw fail(404, 'Solicitud no encontrada');
    const isManager = this._hasAnyRoleToken(user, ['jefe_operaciones', 'jefe_comercial', 'gerencia', 'gerencia_general']);
    if (!isManager && String(purchase.created_by) !== String(user?.id)) {
      throw fail(403, 'Solo el asesor del expediente puede reservar stock interno', 'ROLE_NOT_ALLOWED');
    }
    if (!this._usesParallelAvailability(purchase)) throw fail(409, 'La reserva de stock interno aplica a comodatos con Business Case', 'INVALID_STATE');
    if (['rejected', 'delivered_signed', 'business_case_rejected'].includes(purchase.status)) {
      throw fail(409, 'El expediente ya no admite reservas', 'INVALID_STATE');
    }
    if (purchase.extra?.internal_reservation && !purchase.extra.internal_reservation.released_at) {
      throw fail(409, 'Ya hay una unidad interna reservada para este expediente', 'ALREADY_RESERVED');
    }
    const { rows: unitRows } = await db.query('SELECT id, estado, serial FROM public.equipos_unidad WHERE id = $1', [unitId]);
    const unit = unitRows[0];
    if (!unit) throw fail(404, 'Unidad no encontrada');
    if (String(unit.estado || '').toLowerCase() !== 'no_asignado') {
      throw fail(409, 'La unidad ya no esta disponible (otro expediente la reservo o asigno)', 'UNIT_NOT_AVAILABLE');
    }
    const candidate = (await this.findInternalStockCandidates(purchase)).find((u) => String(u.unidad_id) === String(unitId));
    if (!candidate) throw fail(409, 'La unidad no coincide con el equipo del expediente', 'UNIT_NOT_MATCHING');
    const label = candidate.label || 'Equipo';
    const serialText = unit.serial ? ` (serie ${unit.serial})` : '';
    const clientName = purchase.client_snapshot?.commercial_name || purchase.client_snapshot?.name || 'Cliente';

    const inventarioService = require('../inventario/inventario.service');
    await inventarioService.cambiarEstadoUnidad({
      unidad_id: unit.id,
      estado: 'reservado',
      detalle: `Reservado para Business Case ${purchase.business_case_id} (compra privada ${purchase.id}, ${clientName})`,
      user_id: Number(user?.id) || null,
    });
    const reservation = {
      unit_id: unit.id,
      serial: unit.serial || null,
      label,
      reserved_at: new Date().toISOString(),
      reserved_by: Number(user?.id) || null,
      reserved_by_email: user?.email || null,
    };
    await db.query(
      `UPDATE private_purchase_requests
          SET extra = COALESCE(extra, '{}'::jsonb) || jsonb_build_object('internal_reservation', $2::jsonb),
              updated_at = NOW()
        WHERE id = $1`,
      [purchase.id, JSON.stringify(reservation)]
    );
    await this._advanceAvailability(purchase, 'confirmed', user, `Unidad interna reservada: ${label}${serialText}`);
    await this._notifyInternalReservation(
      purchase,
      'Equipo reservado para Business Case',
      `${label}${serialText} quedó reservado del stock interno para el Business Case de ${clientName}. Si el Business Case no es factible, la unidad se liberará automáticamente.`
    );
    return { reserved: true, reservation };
  }

  // Libera la unidad interna reservada (BC no factible). Idempotente.
  async releaseInternalReservation(purchaseId, user, reason = 'Business Case no factible') {
    await ensurePrivateExtraColumn();
    const { rows } = await db.query(
      'SELECT id, business_case_id, extra, created_by, client_snapshot FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );
    const purchase = rows[0];
    const reservation = purchase?.extra?.internal_reservation;
    if (!reservation?.unit_id || reservation.released_at) return { released: false };
    const { rows: unitRows } = await db.query('SELECT estado FROM public.equipos_unidad WHERE id = $1', [reservation.unit_id]);
    if (String(unitRows[0]?.estado || '').toLowerCase() === 'reservado') {
      const inventarioService = require('../inventario/inventario.service');
      await inventarioService.cambiarEstadoUnidad({
        unidad_id: reservation.unit_id,
        estado: 'no_asignado',
        detalle: `Reserva liberada (${reason}) - compra privada ${purchase.id}`,
        user_id: Number(user?.id) || null,
      });
    }
    await db.query(
      `UPDATE private_purchase_requests
          SET extra = jsonb_set(extra, '{internal_reservation}', (extra->'internal_reservation') || jsonb_build_object('released_at', NOW()::text, 'release_reason', $2::text)),
              updated_at = NOW()
        WHERE id = $1`,
      [purchase.id, reason]
    );
    const clientName = purchase.client_snapshot?.commercial_name || purchase.client_snapshot?.name || 'Cliente';
    const serialText = reservation.serial ? ` (serie ${reservation.serial})` : '';
    await this._notifyInternalReservation(
      purchase,
      'Reserva de equipo liberada',
      `${reservation.label || 'El equipo'}${serialText} reservado para el Business Case de ${clientName} volvió al stock interno: ${reason}.`
    );
    return { released: true };
  }

  async forwardToAcp(purchaseId, user) {
    logger.debug('[FLOW_PRIVADA][BE][ACP_FORWARD][REQUEST]', {
      requestId: purchaseId,
      userId: user?.id
    });
    const { rows } = await db.query(
      `SELECT id, status, business_case_id, offer_kind, extra, forwarded_to_acp_at,
              availability_email_sent_at, provider_response, provider_response_at
         FROM private_purchase_requests WHERE id = $1`,
      [purchaseId]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    // Pista paralela: si el ACP rechazo la disponibilidad, el comercial puede volver a pedirla
    // (otro proveedor/modelo). El intento anterior queda en extra.availability_history.
    const isParallelRetry = this._usesParallelAvailability(rows[0])
      && this._effectiveAvailabilityStage(rows[0]) === 'rejected';
    if (isParallelRetry) {
      const previous = {
        forwarded_to_acp_at: rows[0].forwarded_to_acp_at,
        availability_email_sent_at: rows[0].availability_email_sent_at,
        provider_response: rows[0].provider_response,
        provider_response_at: rows[0].provider_response_at,
        rejected_at: rows[0].extra?.availability_stage_at || null,
        rejected_reason: rows[0].extra?.availability_stage_reason || null,
      };
      await db.query(
        `UPDATE private_purchase_requests
            SET forwarded_to_acp_at = NULL,
                availability_email_sent_at = NULL,
                provider_response = NULL,
                provider_response_at = NULL,
                extra = jsonb_set(COALESCE(extra, '{}'::jsonb), '{availability_history}',
                  COALESCE(extra->'availability_history', '[]'::jsonb) || jsonb_build_array($2::jsonb)),
                updated_at = NOW()
          WHERE id = $1`,
        [purchaseId, JSON.stringify(previous)]
      );
      rows[0].forwarded_to_acp_at = null;
    }

    if (rows[0].forwarded_to_acp_at) {
      const error = new Error('Solicitud ya fue enviada a ACP');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      throw error;
    }

    const parallel = this._usesParallelAvailability(rows[0]);
    // Pista paralela: desde la creacion del expediente hasta antes del contrato, sin esperar
    // la factibilidad del BC (el proveedor tarda hasta 90 dias y el plazo es contexto de negociacion).
    const terminal = [
      PRIVATE_PURCHASE_STATES.REJECTED,
      PRIVATE_PURCHASE_STATES.DELIVERED,
      PRIVATE_PURCHASE_STATES.BUSINESS_CASE_REJECTED,
    ].includes(rows[0].status);
    if (parallel && (terminal || this._isContractStageOrLater(rows[0].status))) {
      const error = new Error('La disponibilidad se solicita antes del contrato');
      error.status = 409;
      error.code = 'INVALID_STATE';
      throw error;
    }

    await db.query(
      'UPDATE private_purchase_requests SET forwarded_to_acp_at = NOW(), updated_at = NOW() WHERE id = $1',
      [purchaseId]
    );

    await this._advanceAvailability(rows[0], 'requested', user, 'Solicitud enviada a ACP');

    const { rows: statusRows } = await db.query(
      'SELECT status FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );
    logger.debug('[FLOW_PRIVADA][BE][ACP_FORWARD][STATUS_CHECK]', {
      requestId: purchaseId,
      status: statusRows[0]?.status
    });

    logger.debug('[FLOW_PRIVADA][BE][ACP_FORWARD][DONE]', {
      requestId: purchaseId
    });
    return { forwarded: true };
  }

  // CC fija en todo correo de disponibilidad, sin importar quien lo envie.
  static AVAILABILITY_FIXED_CC = 'pamela.altamirano@fam-project.com';

  // Acepta string ("a@x.com, b@y.com") o array -- normaliza a array de
  // correos unicos y validos (formato basico), sin depender del formato
  // que use el caller (backend viejo mandaba un solo string).
  _normalizeEmailList(value) {
    const raw = Array.isArray(value) ? value : String(value || '').split(',');
    const seen = new Set();
    const out = [];
    for (const item of raw) {
      const email = String(item || '').trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
      const key = email.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(email);
    }
    return out;
  }

  async startAvailabilityRequest(purchaseId, user, providerEmails, notes = '', ccEmails = []) {
    const toEmails = this._normalizeEmailList(providerEmails);
    logger.debug('[FLOW_PRIVADA][BE][ACP][EMAIL][START]', {
      requestId: purchaseId,
      userId: user?.id,
      toEmails
    });
    if (!toEmails.length) {
      const error = new Error('El correo del proveedor es obligatorio');
      error.status = 400;
      throw error;
    }

    const { rows } = await db.query(
      `SELECT id, status, equipment, notes, client_snapshot, drive_folder_id, created_at, availability_email_sent_at,
              business_case_id, offer_kind, extra
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const purchase = rows[0];
    if (this._effectiveAvailabilityStage(purchase) !== 'requested') {
      const error = new Error('La solicitud no esta en disponibilidad ACP');
      error.status = 409;
      throw error;
    }

    if (purchase.availability_email_sent_at) {
      const error = new Error('El correo de disponibilidad ya fue enviado');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      throw error;
    }

    const equipment = Array.isArray(purchase.equipment) ? purchase.equipment : [];
    if (!equipment.length) {
      const error = new Error('No hay equipos registrados para solicitar disponibilidad');
      error.status = 400;
      throw error;
    }

    // pamela.altamirano siempre va en copia, sin duplicar si ya la pusieron
    // explicitamente y sin duplicar contra los destinatarios principales.
    const ccList = this._normalizeEmailList([
      ...this._normalizeEmailList(ccEmails),
      PrivatePurchasesService.AVAILABILITY_FIXED_CC,
    ]).filter((email) => !toEmails.some((to) => to.toLowerCase() === email.toLowerCase()));

    const clientName =
      purchase.client_snapshot?.commercial_name ||
      purchase.client_snapshot?.name ||
      'Cliente';
    const equipmentNames = equipment.map((item) => item.name || item.sku || 'Equipo');
    const isPlural = equipment.length > 1;
    const equipmentLines = equipment
      .map((item) => {
        const typeLabel = item.type === 'cu' ? 'CU' : item.type === 'new_import' ? 'Nuevo para importación' : item.type === 'installed_client' ? 'Instalado en cliente' : 'Nuevo';
        const name = item.name || item.sku || 'Equipo';
        return `<p>${name}&nbsp;&nbsp;&nbsp;${typeLabel}</p>`;
      })
      .join('');
    const observation = notes || purchase.notes || '';

    const html = renderProviderEmail({
      title: `Disponibilidad de Equipo ${equipmentNames.join(', ')}`,
      greeting: 'Estimados,',
      bodyHtml: `
        <p>Reciban un cordial saludo</p>
        <p>Por medio de la presente solicito su gentil ayuda con la disponibilidad de${isPlural ? ' los equipos' : 'l equipo'}.</p>
        ${equipmentLines}
        ${observation ? `<p><strong>Observación</strong></p><p>${observation}</p>` : ''}
        <p>Cualquier novedad me quedo al pendiente</p>
      `,
      user,
    });

    const folderId = await this._ensureDriveFolder(purchaseId, purchase.client_snapshot, purchase.drive_folder_id);

    const { fileId: emailFileId, threadId, lastMessageId } = await sendAndArchive({
      user,
      to: toEmails,
      cc: ccList,
      subject: `Disponibilidad de Equipo ${equipmentNames.join(', ')}`,
      html,
      folderId,
      prefix: 'disponibilidad',
      request: {
        id: purchaseId,
        client_name: clientName,
        provider_email: toEmails.join(', '),
        equipment,
        created_at: purchase.created_at,
        notes: observation
      },
      actionLabel: 'Informe de disponibilidad de equipos'
    });

    const providerEmailValue = toEmails.join(', ');
    const { rows: updatedRows } = await db.query(
      `UPDATE private_purchase_requests
          SET provider_email = $1,
              availability_request_notes = $2,
              availability_email_sent_at = NOW(),
              availability_email_file_id = $3,
              provider_email_thread_id = $5,
              provider_email_last_message_id = $6,
              updated_at = NOW()
        WHERE id = $4
        RETURNING *`,
      [providerEmailValue, notes || null, emailFileId, purchaseId, threadId, lastMessageId]
    );

    logger.debug('[FLOW_PRIVADA][BE][ACP][EMAIL][SUCCESS]', {
      requestId: purchaseId,
      toEmails,
      ccList
    });
    try {
      await crmPurchaseSyncService.syncPrivatePurchaseStage(purchaseId, crmPurchaseSyncService.STAGE_NAMES.NEEDS_ANALYSIS, user);
    } catch (crmSyncError) {
      logger.warn({ crmSyncError, purchaseId }, 'No se pudo sincronizar inicio de disponibilidad privada con CRM');
    }
    return updatedRows[0];
  }

  // ----------------------------------------------------------
  // Correo de disponibilidad enviado por el ACP desde el chat del proceso (process-notes)
  // ----------------------------------------------------------
  // El ACP redacta y envia el correo al proveedor desde las notas del BC/expediente (mismo hilo).
  // process-notes valida con assert* ANTES de enviar y registra con register* DESPUES, dejando la
  // compra igual que el envio fijo de startAvailabilityRequest (fecha, destinatarios, hilo Gmail).
  async assertAvailabilityEmailAllowed(purchaseId, user) {
    if (!this._hasAnyRoleToken(user, ['jefe_operaciones', 'jefe_comercial', 'gerencia'])) {
      throw Object.assign(new Error('Solo Jefe de Operaciones o jefatura pueden enviar el correo de disponibilidad'), { status: 403, code: 'ROLE_NOT_ALLOWED' });
    }
    const { rows } = await db.query(
      `SELECT id, status, business_case_id, offer_kind, extra, equipment, availability_email_sent_at
         FROM private_purchase_requests WHERE id = $1`,
      [purchaseId]
    );
    const purchase = rows[0];
    if (!purchase) throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
    if (this._effectiveAvailabilityStage(purchase) !== 'requested') {
      throw Object.assign(new Error('El comercial aun no ha solicitado la disponibilidad al ACP'), { status: 409, code: 'AVAILABILITY_NOT_REQUESTED' });
    }
    if (purchase.availability_email_sent_at) {
      throw Object.assign(new Error('El correo de disponibilidad ya fue enviado'), { status: 409, code: 'DOC_ALREADY_EXISTS' });
    }
    if (!Array.isArray(purchase.equipment) || !purchase.equipment.length) {
      throw Object.assign(new Error('No hay equipos registrados para solicitar disponibilidad'), { status: 400 });
    }
    return purchase;
  }

  // Correos al proveedor enviados desde el chat (process-notes): validar antes, registrar despues.
  async validateNotesEmail(purpose, purchaseId, user) {
    if (purpose === 'availability_request') return this.assertAvailabilityEmailAllowed(purchaseId, user);
    if (purpose === 'proforma_request') {
      if (!this._hasAnyRoleToken(user, ['jefe_operaciones', 'jefe_comercial', 'gerencia'])) {
        throw Object.assign(new Error('Solo Jefe de Operaciones o jefatura pueden solicitar la proforma'), { status: 403, code: 'ROLE_NOT_ALLOWED' });
      }
      return this.requestProformaFromProvider(purchaseId, user, { dryRun: true });
    }
    throw Object.assign(new Error('Este correo no aplica a una compra privada'), { status: 400 });
  }

  async completeNotesEmail(purpose, purchaseId, user, sentEmail) {
    if (purpose === 'availability_request') return this.registerAvailabilityEmailFromNotes(purchaseId, user, sentEmail);
    if (purpose === 'proforma_request') return this.requestProformaFromProvider(purchaseId, user, { sentEmail });
    return null;
  }

  async registerAvailabilityEmailFromNotes(purchaseId, user, { to = [], body = '', threadId = null, messageId = null, noteId = null } = {}) {
    const { rows } = await db.query(
      `UPDATE private_purchase_requests
          SET provider_email = $2,
              availability_request_notes = $3,
              availability_email_sent_at = NOW(),
              provider_email_thread_id = COALESCE($4, provider_email_thread_id),
              provider_email_last_message_id = COALESCE($5, provider_email_last_message_id),
              extra = COALESCE(extra, '{}'::jsonb) || jsonb_build_object('availability_email_note_id', $6::bigint),
              updated_at = NOW()
        WHERE id = $1
        RETURNING id`,
      [purchaseId, to.join(', '), body || null, threadId, messageId, noteId]
    );
    try {
      await crmPurchaseSyncService.syncPrivatePurchaseStage(purchaseId, crmPurchaseSyncService.STAGE_NAMES.NEEDS_ANALYSIS, user);
    } catch (crmSyncError) {
      logger.warn({ crmSyncError, purchaseId }, 'No se pudo sincronizar inicio de disponibilidad privada con CRM');
    }
    return rows[0] || null;
  }

  async saveProviderResponse({ id, user, outcome, items, notes }) {
    logger.debug('[FLOW_PRIVADA][BE][ACP][RESPONSE][START]', {
      requestId: id,
      userId: user?.id,
      outcome,
      itemsCount: items?.length || 0
    });

    const { rows } = await db.query(
      `SELECT id, status, provider_response_at, equipment, provider_email, reservation_email_sent_at,
              availability_email_sent_at, client_snapshot, drive_folder_id,
              provider_email_thread_id, provider_email_last_message_id,
              business_case_id, offer_kind, extra
         FROM private_purchase_requests
        WHERE id = $1`,
      [id]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const purchase = rows[0];
    if (this._effectiveAvailabilityStage(purchase) !== 'requested') {
      const error = new Error('La solicitud no está en disponibilidad ACP');
      error.status = 409;
      throw error;
    }

    if (purchase.provider_response_at) {
      const error = new Error('La respuesta del proveedor ya fue registrada');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      throw error;
    }

    if (!purchase.availability_email_sent_at) {
      const error = new Error('Debe enviar el correo de disponibilidad antes de registrar respuesta');
      error.status = 409;
      error.code = 'AVAILABILITY_EMAIL_NOT_SENT';
      throw error;
    }

    // Normalizar items de respuesta (id/equipment_id/inventory_id) y resolver nombre de equipo
    const requestedEquipment = Array.isArray(purchase.equipment) ? purchase.equipment : [];
    const requestedMap = new Map();
    requestedEquipment.forEach((item) => {
      const keys = [item?.id, item?.equipment_id, item?.inventory_id]
        .map((value) => (value === undefined || value === null ? "" : String(value).trim()))
        .filter(Boolean);
      keys.forEach((key) => requestedMap.set(key, item));
    });

    const resolveRequestedItem = (responseItem) => {
      const keys = [responseItem?.id, responseItem?.equipment_id, responseItem?.inventory_id]
        .map((value) => (value === undefined || value === null ? "" : String(value).trim()))
        .filter(Boolean);
      for (const key of keys) {
        if (requestedMap.has(key)) {
          return { key, item: requestedMap.get(key) };
        }
      }
      return { key: keys[0] || null, item: {} };
    };

    const normalizedItems = Array.isArray(items)
      ? items.map((item, index) => {
        const { key, item: requestedItem } = resolveRequestedItem(item);
        const availableType = item.available_type || "none";
        const decision = availableType === "none" ? "reject" : item.decision || "reject";
        const fallbackName = requestedItem.name || requestedItem.label || requestedItem.sku || null;
        const resolvedId = key || `item_${index + 1}`;
        const resolvedName =
          item.name ||
          item.equipment_name ||
          fallbackName ||
          `Equipo ${index + 1}`;

        return {
          id: resolvedId,
          name: resolvedName,
          requested_type: item.requested_type || requestedItem.type,
          available_type: availableType,
          decision: decision,
          sku: item.sku || requestedItem.sku || null
        };
      })
      : [];

    // Calcular outcome por equivalencia solicitada vs respuesta de proveedor.
    // Si todo lo aceptado coincide con lo solicitado => flujo directo a oferta (backoffice).
    // Si difiere => requiere aceptación/rechazo comercial (CU/import).
    const acceptedItems = normalizedItems.filter(
      (item) => item.available_type !== "none" && item.decision !== "reject"
    );
    const hasAvailabilityDifference = acceptedItems.some(
      (item) => !this._isRequestedTypeEquivalent(item.requested_type, item.available_type),
    );
    const hasCuAvailable = acceptedItems.some(
      (item) => this._normalizeAvailabilityType(item.available_type) === 'cu_available',
    );
    const hasImportAvailable = acceptedItems.some(
      (item) => this._normalizeAvailabilityType(item.available_type) === 'import_available',
    );

    const isCuOnly = hasAvailabilityDifference && hasCuAvailable && !hasImportAvailable;
    const isImportNew = hasAvailabilityDifference && hasImportAvailable;

    const normalizedOutcome = acceptedItems.length === 0
      ? "none"
      : isImportNew
        ? 'import_new'
        : isCuOnly
          ? 'cu_only'
          : 'new';

    logger.debug('[FLOW_PRIVADA][BE][ACP][RESPONSE][NORMALIZED]', {
      requestId: id,
      originalOutcome: outcome,
      normalizedOutcome,
      acceptedItems: acceptedItems.length,
      totalItems: normalizedItems.length
    });

    const actor = {
      id: user?.id || null,
      name: user?.fullname || user?.name || user?.email || 'Usuario',
      role: user?.role || null,
      email: user?.email || null,
    };

    const { rows: updatedRows } = await db.query(
      `UPDATE private_purchase_requests
          SET provider_response = $1,
              provider_response_at = NOW(),
              updated_at = NOW()
        WHERE id = $2
        RETURNING *`,
      [{ outcome: normalizedOutcome, items: normalizedItems, notes, actor }, id]
    );

    logger.debug('[FLOW_PRIVADA][BE][ACP][RESPONSE][SUCCESS]', {
      requestId: id,
      finalOutcome: normalizedOutcome
    });

    // Auto-transición para CU e importación: requieren aprobación explícita del cliente
    if (isCuOnly) {
      try {
        await this._advanceAvailability(purchase, 'cu_pending', user,
          'Proveedor respondió: solo disponible en condición de uso. Esperando aprobación del cliente.');
        logger.debug('[FLOW_PRIVADA][BE][ACP][RESPONSE][CU_PENDING]', { requestId: id });
      } catch (transErr) {
        logger.warn('[FLOW_PRIVADA][BE][ACP][RESPONSE][CU_TRANSITION_WARN]', transErr.message);
      }
    } else if (isImportNew) {
      try {
        await this._advanceAvailability(purchase, 'import_pending', user,
          'Proveedor respondió: solo disponible vía importación. Esperando aprobación vinculante del cliente.');
        logger.debug('[FLOW_PRIVADA][BE][ACP][RESPONSE][IMPORT_PENDING]', { requestId: id });
      } catch (transErr) {
        logger.warn('[FLOW_PRIVADA][BE][ACP][RESPONSE][IMPORT_TRANSITION_WARN]', transErr.message);
      }
    } else {
      // Legacy: la respuesta queda registrada y se mantiene en disponibilidad ACP
      // para que backoffice/comercial tome la decision de confirmar o rechazar.
      logger.debug('[FLOW_PRIVADA][BE][ACP][RESPONSE][PENDING_BACKOFFICE_DECISION]', {
        requestId: id,
        state: purchase.status,
        outcome: normalizedOutcome
      });
    }

    // Solicitar reserva al proveedor automáticamente cuando la disponibilidad es equivalente.
    const acceptedForReservation = acceptedItems || [];
    if (!hasAvailabilityDifference) {
      logger.debug('[FLOW_PRIVADA][BE][ACP][RESERVATION][START]', {
        requestId: id,
        providerEmail: purchase.provider_email,
        itemsCount: acceptedForReservation.length
      });
      try {
        await this._ensureReservationForPurchase(id, user, {
          ...purchase,
          provider_response: { outcome: normalizedOutcome, items: normalizedItems, notes, actor },
        }, acceptedForReservation);
        logger.debug('[FLOW_PRIVADA][BE][ACP][RESERVATION][SUCCESS]', { requestId: id });
      } catch (reservationError) {
        logger.warn('[FLOW_PRIVADA][BE][ACP][RESERVATION][ERROR]', {
          requestId: id,
          error: reservationError.message
        });
      }
    }

    if (normalizedOutcome !== 'none' && normalizedOutcome !== 'unavailable') {
      try {
        await crmPurchaseSyncService.syncPrivatePurchaseStage(id, crmPurchaseSyncService.STAGE_NAMES.OFFER_DEVELOPMENT, user);
      } catch (crmSyncError) {
        logger.warn({ crmSyncError, purchaseId: id }, 'No se pudo sincronizar respuesta de disponibilidad privada con CRM');
      }
    }

    return updatedRows[0];
  }

  /**
   * Fecha tentativa de entrega informada por el proveedor. Se acumula como
   * historial (no se sobreescribe) porque el proveedor puede dar nuevas fechas
   * a lo largo del proceso. acp_comercial la registra; acp_comercial o
   * jefe_operaciones pueden agregar una nueva version; jefe_logistica y el
   * resto solo la consultan (gate de lectura vive en el frontend, esta ruta
   * solo permite escritura a esos dos roles).
   */
  async registerProviderDeliveryDate(purchaseId, { date, notes } = {}, user) {
    const canRegister = this._hasAnyRoleToken(user, ['jefe_operaciones', 'gerencia', 'gerencia_general', 'jefe_comercial']);
    if (!canRegister) {
      const error = new Error('Solo Jefe de Operaciones o jefatura pueden registrar la fecha tentativa de entrega del proveedor');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    if (!date) {
      const error = new Error('Fecha tentativa de entrega requerida');
      error.status = 400;
      throw error;
    }

    // YYYY-MM-DD = fecha de Ecuador (UTC-5); new Date("YYYY-MM-DD") es medianoche UTC y se veia un dia antes.
    const parsedDate = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? `${date}T00:00:00-05:00` : date);
    if (Number.isNaN(parsedDate.getTime())) {
      const error = new Error('Fecha tentativa de entrega invalida');
      error.status = 400;
      throw error;
    }

    const { rows: existingRows } = await db.query(
      'SELECT provider_delivery_dates_history FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );
    if (!existingRows.length) {
      throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
    }

    const history = Array.isArray(existingRows[0].provider_delivery_dates_history)
      ? existingRows[0].provider_delivery_dates_history
      : [];

    const entry = {
      date: parsedDate.toISOString(),
      notes: notes || null,
      registered_by: user?.id || null,
      registered_by_email: user?.email || null,
      registered_at: new Date().toISOString(),
    };

    const nextHistory = [...history, entry];

    const { rows } = await db.query(
      `UPDATE private_purchase_requests
          SET provider_delivery_dates_history = $1,
              updated_at = NOW()
        WHERE id = $2
        RETURNING *`,
      [JSON.stringify(nextHistory), purchaseId]
    );

    return rows[0];
  }

  /**
   * El usuario comercial registra la decisión del cliente sobre disponibilidad en CU.
   *   decision === 'approve' → ACP_AVAILABILITY_CONFIRMED (flujo continúa)
   *   decision === 'reject'  → REJECTED (flujo termina — cliente no acepta CU)
   */
  async confirmClientCuApproval(purchaseId, user, decision) {
    await ensurePrivateExtraColumn();
    const { rows } = await db.query(
      `SELECT id, status, extra, client_snapshot, provider_email, provider_response, reservation_email_sent_at, drive_folder_id,
              provider_email_thread_id, provider_email_last_message_id, business_case_id, offer_kind
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );
    if (!rows.length) throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
    const purchase = rows[0];
    if (this._effectiveAvailabilityStage(purchase) !== 'cu_pending') {
      const err = new Error('La solicitud no está en estado de aprobación CU del cliente');
      err.status = 409;
      err.code = 'INVALID_STATE';
      throw err;
    }
    const approved = String(decision || '').toLowerCase() === 'approve';
    const nextState = approved
      ? PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CONFIRMED
      : PRIVATE_PURCHASE_STATES.REJECTED;
    const reason = approved
      ? 'Cliente aceptó disponibilidad en condición de uso.'
      : 'Cliente rechazó disponibilidad en condición de uso. Flujo cerrado.';

    const nextExtra = {
      ...(purchase.extra || {}),
      cu_approval_decision: approved ? 'approve' : 'reject',
      cu_approved_at: new Date().toISOString(),
      cu_approved_by_email: user?.email || null,
    };
    await db.query(
      `UPDATE private_purchase_requests SET extra = $1::jsonb, updated_at = NOW() WHERE id = $2`,
      [JSON.stringify(nextExtra), purchaseId]
    );

    const result = approved
      ? await this._advanceAvailability(purchase, 'confirmed', user, reason)
      : await this.transitionState(purchaseId, nextState, user, reason);

    if (approved) {
      try {
        const acceptedItems = (purchase.provider_response?.items || []).filter(
          (item) => item?.available_type !== 'none' && item?.decision !== 'reject',
        );
        await this._ensureReservationForPurchase(purchaseId, user, purchase, acceptedItems);
      } catch (reservationError) {
        logger.warn('[FLOW_PRIVADA][BE][ACP][RESERVATION][CU_APPROVAL_WARN]', reservationError.message);
      }
    }

    return result;
  }

  /**
   * El usuario comercial registra la decisión vinculante del cliente sobre importación nueva.
   * ADVERTENCIA: si el cliente aprueba, la importación queda comprometida — no se puede revertir.
   *   decision === 'approve' → ACP_AVAILABILITY_CONFIRMED + flag extra.import_approved = true
   *   decision === 'reject'  → REJECTED
   */
  async confirmClientImportApproval(purchaseId, user, decision) {
    await ensurePrivateExtraColumn();
    const { rows } = await db.query(
      `SELECT id, status, extra, client_snapshot, provider_email, provider_response, reservation_email_sent_at, drive_folder_id,
              provider_email_thread_id, provider_email_last_message_id, business_case_id, offer_kind
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );
    if (!rows.length) throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
    const purchase = rows[0];
    if (this._effectiveAvailabilityStage(purchase) !== 'import_pending') {
      const err = new Error('La solicitud no está en estado de aprobación de importación');
      err.status = 409;
      err.code = 'INVALID_STATE';
      throw err;
    }
    const approved = String(decision || '').toLowerCase() === 'approve';
    const nextState = approved
      ? PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CONFIRMED
      : PRIVATE_PURCHASE_STATES.REJECTED;
    const reason = approved
      ? 'Cliente aprobó importación nueva (compromiso vinculante). Flujo continúa.'
      : 'Cliente rechazó importación nueva. Flujo cerrado.';

    const nextExtra = {
      ...(purchase.extra || {}),
      import_approval_decision: approved ? 'approve' : 'reject',
      import_approved_at: new Date().toISOString(),
      import_approved_by_email: user?.email || null,
      ...(approved && { import_is_binding: true }),
    };
    await db.query(
      `UPDATE private_purchase_requests SET extra = $1::jsonb, updated_at = NOW() WHERE id = $2`,
      [JSON.stringify(nextExtra), purchaseId]
    );

    const result = approved
      ? await this._advanceAvailability(purchase, 'confirmed', user, reason)
      : await this.transitionState(purchaseId, nextState, user, reason);

    if (approved) {
      try {
        const acceptedItems = (purchase.provider_response?.items || []).filter(
          (item) => item?.available_type !== 'none' && item?.decision !== 'reject',
        );
        await this._ensureReservationForPurchase(purchaseId, user, purchase, acceptedItems);
      } catch (reservationError) {
        logger.warn('[FLOW_PRIVADA][BE][ACP][RESERVATION][IMPORT_APPROVAL_WARN]', reservationError.message);
      }
    }

    return result;
  }

  async renewReservation(purchaseId, user) {
    const { rows } = await db.query(
      `SELECT id, provider_response, client_snapshot, reservation_email_sent_at, reservation_expires_at
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId],
    );
    if (!rows.length) {
      const err = new Error('Solicitud no encontrada');
      err.status = 404;
      throw err;
    }
    const purchase = rows[0];
    if (!purchase.reservation_email_sent_at) {
      const err = new Error('No existe una reserva activa para renovar');
      err.status = 409;
      err.code = 'RESERVATION_NOT_FOUND';
      throw err;
    }

    const currentExpiry = purchase.reservation_expires_at ? new Date(purchase.reservation_expires_at) : new Date();
    const baseDate = currentExpiry > new Date() ? currentExpiry : new Date();
    const nextExpiry = new Date(baseDate);
    nextExpiry.setDate(nextExpiry.getDate() + RESERVATION_VALIDITY_DAYS);
    const reminderDate = new Date(baseDate);
    reminderDate.setDate(reminderDate.getDate() + RESERVATION_REMINDER_OFFSET_DAYS);

    const acpEmail = purchase?.provider_response?.actor?.email || user?.email || null;
    let calendarEvent = {};
    try {
      calendarEvent = await createAllDayEvent({
        summary: `⚠️ Reserva por vencer — ${purchase.client_snapshot?.commercial_name || purchase.client_snapshot?.name || 'Cliente'}`,
        description: `Reserva renovada. Nuevo vencimiento: ${nextExpiry.toLocaleDateString('es-EC')}.`,
        date: reminderDate,
        attendees: [acpEmail].filter(Boolean),
      });
    } catch (calendarError) {
      logger.warn('[FLOW_PRIVADA][BE][ACP][RESERVATION_RENEW][CALENDAR_WARN]', calendarError.message);
    }

    const { rows: updated } = await db.query(
      `UPDATE private_purchase_requests
          SET reservation_expires_at = $2,
              reservation_calendar_event_id = $3,
              reservation_calendar_event_link = $4,
              updated_at = NOW()
        WHERE id = $1
      RETURNING *`,
      [purchaseId, nextExpiry, calendarEvent?.id || null, calendarEvent?.htmlLink || null],
    );
    return updated[0];
  }

  /**
   * Solicitar proforma al proveedor.
   * Aplica cuando ACP ya confirmó disponibilidad con el cliente y necesita pedirle al
   * proveedor que envíe la proforma para reservar el equipo.
   *
   * viaEmail=false cubre el caso donde ACP ya solicitó la proforma respondiendo
   * manualmente el hilo de Gmail (no por SPI) y solo necesita registrar el paso
   * como hecho, sin disparar un correo nuevo.
   */
  // dryRun: solo valida (antes de enviar desde el chat). sentEmail: el correo ya salio por el
  // chat del proceso; se registra con sus datos y no se envia el correo fijo.
  async requestProformaFromProvider(purchaseId, user, { providerEmail, notes = '', viaEmail = true, dryRun = false, sentEmail = null } = {}) {
    await ensurePrivateExtraColumn();
    if (viaEmail && !providerEmail && !dryRun && !sentEmail) {
      const error = new Error('El correo del proveedor es obligatorio');
      error.status = 400;
      throw error;
    }

    const { rows } = await db.query(
      `SELECT id, status, equipment, notes, client_snapshot, drive_folder_id, provider_email,
              provider_response, extra, provider_email_thread_id, provider_email_last_message_id,
              business_case_id, offer_kind
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId],
    );
    if (!rows.length) {
      const error = new Error('Solicitud no encontrada');
      error.status = 404;
      throw error;
    }
    const purchase = rows[0];

    if (this._effectiveAvailabilityStage(purchase) !== 'confirmed') {
      const error = new Error('La proforma solo puede solicitarse cuando la disponibilidad está confirmada');
      error.status = 409;
      error.code = 'INVALID_STATUS';
      error.details = { currentStatus: purchase.status };
      throw error;
    }

    if (purchase.extra?.proforma_request_sent_at) {
      const error = new Error('La proforma ya fue solicitada al proveedor');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      throw error;
    }
    if (dryRun) return { ok: true };

    const acceptedItems = Array.isArray(purchase.provider_response?.items)
      ? purchase.provider_response.items.filter(
          (item) => item?.available_type !== 'none' && item?.decision !== 'reject',
        )
      : [];
    const itemsForProforma = acceptedItems.length > 0
      ? acceptedItems
      : (Array.isArray(purchase.equipment) ? purchase.equipment : []);

    let emailFileId = null;
    let threadId = sentEmail?.threadId || purchase.provider_email_thread_id || null;
    let lastMessageId = sentEmail?.messageId || purchase.provider_email_last_message_id || null;
    const resolvedProviderEmail = (sentEmail?.to || []).join(', ') || providerEmail || purchase.provider_email || null;

    if (viaEmail && !sentEmail) {
      const clientName =
        purchase.client_snapshot?.commercial_name ||
        purchase.client_snapshot?.name ||
        'Cliente';
      const equipmentList = formatEquipmentList(itemsForProforma);
      const html = renderProviderEmail({
        title: "Solicitud de proforma",
        bodyHtml: `
          <p>Solicitamos por favor proforma para los siguientes equipos de ${clientName}:</p>
          <p>${equipmentList}</p>
          ${notes ? `<p><strong>Notas:</strong> ${notes}</p>` : ''}
          <p>Quedamos atentos a su respuesta.</p>
        `,
        user,
      });

      const folderId = await this._ensureDriveFolder(purchaseId, purchase.client_snapshot, purchase.drive_folder_id);

      const sendResult = await sendAndArchive({
        user,
        to: providerEmail,
        subject: `${purchase.provider_email_thread_id ? "Re: " : ""}Solicitud de proforma - ${clientName}`,
        html,
        folderId,
        prefix: 'solicitud_proforma',
        request: {
          id: purchaseId,
          client_name: clientName,
          provider_email: providerEmail,
          equipment: itemsForProforma,
          notes,
        },
        actionLabel: 'Solicitud de proforma',
        threadContext: {
          threadId: purchase.provider_email_thread_id,
          lastMessageId: purchase.provider_email_last_message_id,
        },
      });
      emailFileId = sendResult.fileId;
      threadId = sendResult.threadId;
      lastMessageId = sendResult.lastMessageId;
    }

    await db.query(
      `UPDATE private_purchase_requests
          SET provider_email = COALESCE(provider_email, $1),
              extra = extra || $2::jsonb,
              provider_email_thread_id = $4,
              provider_email_last_message_id = $5,
              updated_at = NOW()
        WHERE id = $3`,
      [
        resolvedProviderEmail,
        JSON.stringify({
          proforma_request_sent_at: new Date().toISOString(),
          proforma_request_email_file_id: emailFileId || null,
          proforma_request_provider_email: resolvedProviderEmail,
          proforma_request_notes: sentEmail?.body || notes || null,
          proforma_request_channel: sentEmail ? 'process_notes' : viaEmail ? 'spi_email' : 'manual_thread',
          ...(sentEmail?.noteId ? { proforma_request_note_id: sentEmail.noteId } : {}),
        }),
        purchaseId,
        threadId,
        lastMessageId,
      ],
    );

    const { rows: updated } = await db.query(
      'SELECT * FROM private_purchase_requests WHERE id = $1',
      [purchaseId],
    );
    return updated[0];
  }

  /**
   * Subir proforma firmada por el proveedor. Habilita la gestión del contrato.
   * Requiere que primero se haya subido la proforma sin firmar.
   */
  async uploadSignedProforma(purchaseId, { proformaBase64, fileName, mimeType } = {}, user) {
    await ensurePrivateExtraColumn();

    if (!proformaBase64 || !fileName) {
      const error = new Error('Archivo de proforma firmada requerido');
      error.status = 400;
      throw error;
    }

    const { rows } = await db.query(
      `SELECT id, status, client_snapshot, drive_folder_id, extra
         FROM private_purchase_requests WHERE id = $1`,
      [purchaseId],
    );
    if (!rows.length) {
      const error = new Error('Solicitud no encontrada');
      error.status = 404;
      throw error;
    }
    const purchase = rows[0];

    if (!purchase.extra?.proforma_file_id) {
      const error = new Error('Debe subir primero la proforma sin firmar');
      error.status = 409;
      error.code = 'UNSIGNED_PROFORMA_REQUIRED';
      throw error;
    }

    if (purchase.extra?.proforma_signed_file_id) {
      const error = new Error('La proforma firmada ya fue subida');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      throw error;
    }

    const folderId = await this._ensureDriveFolder(purchaseId, purchase.client_snapshot, purchase.drive_folder_id);
    const stored = await uploadBase64File(fileName, proformaBase64, mimeType || 'application/pdf', folderId);

    await db.query(
      `UPDATE private_purchase_requests
          SET extra = extra || $2::jsonb,
              updated_at = NOW()
        WHERE id = $1`,
      [
        purchaseId,
        JSON.stringify({
          proforma_signed_file_id: stored.id,
          proforma_signed_file_link: stored.webViewLink || null,
          proforma_signed_uploaded_at: new Date().toISOString(),
        }),
      ],
    );

    const { rows: updatedRows } = await db.query(
      'SELECT * FROM private_purchase_requests WHERE id = $1',
      [purchaseId],
    );
    return updatedRows[0];
  }

  /**
   * Subir proforma sin firmar y activar reserva del equipo.
   * Condiciones de reserva:
   *  - NEW/CU: reserva automática al subir la proforma
   *  - IMPORTACIÓN: reserva solo si el usuario marcó reserveImport=true (compromiso 100%)
   */
  async uploadProformaAndReserve(purchaseId, { proformaBase64, fileName, mimeType, reserveImport = false } = {}, user) {
    await ensurePrivateExtraColumn();

    if (!proformaBase64 || !fileName) {
      const error = new Error('Archivo de proforma requerido');
      error.status = 400;
      throw error;
    }

    const { rows } = await db.query(
      `SELECT id, status, client_snapshot, drive_folder_id, provider_email,
              provider_response, reservation_email_sent_at, extra, equipment,
              provider_email_thread_id, provider_email_last_message_id, business_case_id, offer_kind
         FROM private_purchase_requests WHERE id = $1`,
      [purchaseId],
    );
    if (!rows.length) {
      const error = new Error('Solicitud no encontrada');
      error.status = 404;
      throw error;
    }
    const purchase = rows[0];

    if (this._effectiveAvailabilityStage(purchase) !== 'confirmed') {
      const error = new Error('La proforma solo puede subirse cuando la disponibilidad está confirmada');
      error.status = 409;
      error.code = 'INVALID_STATUS';
      error.details = { currentStatus: purchase.status, requiredStatus: PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CONFIRMED };
      throw error;
    }

    if (purchase.extra?.proforma_file_id) {
      const error = new Error('Proforma ya fue subida para esta solicitud');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      error.details = { docType: 'PROFORMA', existingRef: purchase.extra.proforma_file_id };
      throw error;
    }

    // Upload to Drive
    const folderId = await this._ensureDriveFolder(purchaseId, purchase.client_snapshot, purchase.drive_folder_id);
    const stored = await uploadBase64File(fileName, proformaBase64, mimeType || 'application/pdf', folderId);

    // Determine reservation conditions based on provider response outcome
    const outcome = purchase.provider_response?.outcome;
    const isImportType = outcome === 'import_new';
    const shouldReserve = !isImportType || reserveImport === true;

    // Store proforma info in extra
    await db.query(
      `UPDATE private_purchase_requests
          SET extra = extra || $2::jsonb,
              updated_at = NOW()
        WHERE id = $1`,
      [purchaseId, JSON.stringify({
        proforma_file_id: stored.id,
        proforma_file_link: stored.webViewLink || null,
        proforma_uploaded_at: new Date().toISOString(),
        proforma_reserve_import: isImportType && reserveImport === true,
      })],
    );

    if (shouldReserve) {
      // Intentar enviar email de reserva al proveedor + evento de calendario.
      // Si falla, solo se registra un warning — la reserva queda activa igual.
      try {
        const acceptedItems = Array.isArray(purchase.provider_response?.items)
          ? purchase.provider_response.items.filter(
              (item) => item?.available_type !== 'none' && item?.decision !== 'reject',
            )
          : [];
        const itemsForReservation = acceptedItems.length > 0
          ? acceptedItems
          : (Array.isArray(purchase.equipment) ? purchase.equipment : []);

        await this._ensureReservationForPurchase(
          purchaseId,
          user,
          { ...purchase, extra: { ...(purchase.extra || {}), proforma_file_id: stored.id } },
          itemsForReservation,
        );
        logger.debug('[FLOW_PRIVADA][BE][ACP][PROFORMA][RESERVATION_OK]', { requestId: purchaseId });
      } catch (reservationError) {
        logger.warn('[FLOW_PRIVADA][BE][ACP][PROFORMA][RESERVATION_WARN]', reservationError.message);
      }

      // Garantía: la reserva queda registrada en BD aunque el email/calendar haya fallado.
      // COALESCE respeta los valores ya seteados por _ensureReservationForPurchase si el email tuvo éxito.
      const proformaReservationExpiry = new Date();
      proformaReservationExpiry.setDate(proformaReservationExpiry.getDate() + RESERVATION_VALIDITY_DAYS);
      await db.query(
        `UPDATE private_purchase_requests
            SET reservation_email_sent_at = COALESCE(reservation_email_sent_at, NOW()),
                reservation_expires_at    = COALESCE(reservation_expires_at, $2::timestamptz),
                updated_at                = NOW()
          WHERE id = $1`,
        [purchaseId, proformaReservationExpiry],
      );
      logger.debug('[FLOW_PRIVADA][BE][ACP][PROFORMA][RESERVATION_STAMP_OK]', { requestId: purchaseId });
    }

    const { rows: updatedRows } = await db.query(
      'SELECT * FROM private_purchase_requests WHERE id = $1',
      [purchaseId],
    );
    return updatedRows[0];
  }

  /**
   * Obtener todas las reservas activas (no expiradas, no canceladas) de compras privadas.
   * Uso: panel de gestión de reservas para acp_comercial.
   */
  async getActiveReservations() {
    // Incluye registros con reserva explícita (email enviado) O con proforma subida
    // sin email (puede ocurrir cuando el servicio de email falló pero la proforma sí se guardó).
    const { rows } = await db.query(
      `SELECT id, status, client_snapshot, equipment, provider_email,
              reservation_email_sent_at, reservation_expires_at,
              reservation_calendar_event_link, extra
         FROM private_purchase_requests
        WHERE (
          reservation_email_sent_at IS NOT NULL
          OR (extra->>'proforma_file_id' IS NOT NULL AND extra->>'proforma_reserve_import' IS DISTINCT FROM 'false')
        )
          AND status::text NOT IN ('completed', 'cancelled', 'rejected')
        ORDER BY COALESCE(reservation_expires_at,
                          (extra->>'proforma_uploaded_at')::timestamptz + (${RESERVATION_VALIDITY_DAYS} * INTERVAL '1 day')
                         ) ASC NULLS LAST`,
    );
    const now = new Date();
    return rows.map((r) => {
      // Fallback: si el email de reserva falló, usar proforma_uploaded_at como fecha de activación
      const reservationSentAt = r.reservation_email_sent_at
        || r.extra?.proforma_uploaded_at
        || null;
      const reservationExpiresAt = r.reservation_expires_at
        || (r.extra?.proforma_uploaded_at
          ? new Date(new Date(r.extra.proforma_uploaded_at).getTime() + RESERVATION_VALIDITY_DAYS * 86_400_000).toISOString()
          : null);
      return {
        id: r.id,
        status: r.status,
        client_name: r.client_snapshot?.commercial_name || r.client_snapshot?.name || 'Cliente',
        client_ruc: r.client_snapshot?.ruc || r.client_snapshot?.identification || null,
        equipment: Array.isArray(r.equipment) ? r.equipment : [],
        provider_email: r.provider_email || null,
        reservation_email_sent_at: reservationSentAt,
        reservation_expires_at: reservationExpiresAt,
        reservation_calendar_event_link: r.reservation_calendar_event_link || null,
        proforma_file_link: r.extra?.proforma_file_link || null,
        is_expired: reservationExpiresAt ? new Date(reservationExpiresAt) < now : false,
        days_remaining: reservationExpiresAt
          ? Math.ceil((new Date(reservationExpiresAt) - now) / (1000 * 60 * 60 * 24))
          : null,
      };
    });
  }

  /**
   * Solicitar registro de cliente
   * Cambia el estado a CLIENT_REGISTRATION_REQUESTED para indicar que se está esperando aprobación
   */
  async requestClientRegistration(purchaseId, user) {
    logger.debug(`[FLOW_PRIVADA][CLIENT_REGISTRATION][REQUEST] Solicitando registro de cliente para purchase ${purchaseId}`);

    const purchaseQuery = `SELECT status, client_snapshot FROM private_purchase_requests WHERE id = $1`;
    const { rows: purchaseRows } = await db.query(purchaseQuery, [purchaseId]);

    if (!purchaseRows.length) {
      throw new Error('Solicitud de compra privada no encontrada');
    }

    const purchase = purchaseRows[0];

    const allowedStates = new Set([
      PRIVATE_PURCHASE_STATES.OFFER_SIGNED,
      PRIVATE_PURCHASE_STATES.CLIENT_REGISTRATION_REQUESTED
    ]);

    if (!allowedStates.has(purchase.status)) {
      const error = new Error('La solicitud debe estar en estado "Oferta firmada" o "Registro solicitado" para enviar o actualizar la solicitud de registro de cliente');
      error.status = 409;
      error.code = 'INVALID_STATE';
      throw error;
    }

    const clientName = purchase.client_snapshot?.commercial_name || purchase.client_snapshot?.name || 'Cliente';

    const approval = await this.checkClientApprovalStatus(purchase.client_snapshot, { id: purchaseId });
    if (approval?.isApproved) {
      await this.updateClientRegistration(purchaseId, approval.clientId, user);
      return {
        registered: true,
        autoRegistered: true,
        clientId: approval.clientId,
      };
    }

    const alreadyRequested = purchase.status === PRIVATE_PURCHASE_STATES.CLIENT_REGISTRATION_REQUESTED;

    if (!alreadyRequested) {
      await this.transitionState(
        purchaseId,
        PRIVATE_PURCHASE_STATES.CLIENT_REGISTRATION_REQUESTED,
        user,
        'Solicitud de registro de cliente enviada'
      );

      try {
        const backofficeUsers = await this._getUsersByRole('backoffice_comercial');
        for (const recipient of backofficeUsers) {
          await notificationManager.sendNotification({
            userId: recipient.id,
            template: 'private_purchase_client_registration_requested',
            data: {
              client_name: clientName,
              purchase_id: purchaseId,
              requester_name: user.fullname || user.name || 'Usuario'
            },
            source: 'private_purchase.client_registration_requested',
            email: true,
            chat: true
          });
        }
      } catch (error) {
        logger.warn('Error notificando solicitud de registro cliente:', error);
      }
    }

    // Intentar vincular client_request_id aunque el cliente aún esté pendiente de aprobación.
    // Esto permite que _autoResolveClientRegistration lo encuentre por ID cuando se apruebe,
    // sin depender solo del match por nombre/RUC que puede fallar si hay diferencias de formato.
    try {
      const snap = purchase.client_snapshot || {};
      const alreadyLinked = snap.client_request_id || snap.registered_client_id;
      if (!alreadyLinked) {
        const nameVal = snap.commercial_name || snap.name || '';
        const rucVal  = snap.ruc_cedula || snap.client_identifier || '';
        if (nameVal || rucVal) {
          const { rows: pendingRows } = await db.query(
            `SELECT id FROM client_requests
              WHERE status IN ('pending','submitted','pending_review','draft')
                AND (
                  (commercial_name = $1 AND $1 <> '')
                  OR (ruc_cedula = $2 AND $2 <> '' AND ruc_cedula IS NOT NULL)
                )
              ORDER BY created_at DESC
              LIMIT 1`,
            [nameVal, rucVal]
          );
          if (pendingRows.length > 0) {
            const pendingId = pendingRows[0].id;
            await db.query(
              `UPDATE private_purchase_requests
                  SET client_snapshot = jsonb_set(COALESCE(client_snapshot, '{}'), '{client_request_id}', $2::text::jsonb),
                      updated_at = NOW()
                WHERE id = $1`,
              [purchaseId, String(pendingId)]
            );
            logger.debug(`[CLIENT_REG_LINK] Vinculado client_request ${pendingId} a purchase ${purchaseId}`);
          }
        }
      }
    } catch (linkErr) {
      logger.warn('[CLIENT_REG_LINK] Error vinculando client_request_id:', linkErr);
    }

    return {
      requested: true,
      alreadyRequested,
      clientName
    };
  }

  /**
   * Actualizar datos de cliente registrado
   * Valida que el cliente esté aprobado antes de permitir el registro
   */
  async updateClientRegistration(purchaseId, clientId, user) {
    logger.debug(`[FLOW_PRIVADA][CLIENT_REGISTRATION][VALIDATION] Iniciando validación para purchase ${purchaseId}`);

    // Obtener datos de la compra privada
    const purchaseQuery = `
      SELECT client_snapshot, status
      FROM private_purchase_requests
      WHERE id = $1
    `;
    const { rows: purchaseRows } = await db.query(purchaseQuery, [purchaseId]);

    if (!purchaseRows.length) {
      throw new Error('Solicitud de compra privada no encontrada');
    }

    const purchase = purchaseRows[0];
    const clientData = purchase.client_snapshot || {};

    logger.debug(`[FLOW_PRIVADA][CLIENT_REGISTRATION][VALIDATION] Cliente en compra: ${clientData.commercial_name || clientData.name}`);

    // Validar que el cliente esté aprobado en el sistema de solicitudes de clientes
    const clientValidationQuery = `
      SELECT id, status, commercial_name, ruc_cedula
      FROM client_requests
      WHERE status = 'approved'
      AND (
        commercial_name = $1
        OR (ruc_cedula = $2 AND ruc_cedula IS NOT NULL)
      )
      ORDER BY created_at DESC
      LIMIT 1
    `;

    const { rows: approvedClients } = await db.query(clientValidationQuery, [
      clientData.commercial_name || clientData.name,
      clientData.ruc_cedula
    ]);

    const approvedClient = approvedClients[0] || null;

    if (approvedClient) {
      logger.debug(`[FLOW_PRIVADA][CLIENT_REGISTRATION][VALIDATION] Cliente aprobado encontrado: ${approvedClient.commercial_name} (ID: ${approvedClient.id})`);
    } else {
      logger.debug(`[FLOW_PRIVADA][CLIENT_REGISTRATION][VALIDATION] Cliente no encontrado en sistema, procede como posible cliente: ${clientData.commercial_name || clientData.name}`);
    }

    // Si está registrado usa su ID; si no, procede sin registered_client_id (posible cliente)
    const finalClientId = clientId || approvedClient?.id || null;

    const hasClientId = finalClientId !== undefined && finalClientId !== null && String(finalClientId).trim().length > 0;
    const query = hasClientId
      ? `UPDATE private_purchase_requests
          SET
            client_snapshot = jsonb_set(client_snapshot, '{registered_client_id}', $2::text::jsonb),
            client_registered_at = NOW(),
            client_approved_at = NOW(),
            updated_at = NOW()
        WHERE id = $1
        RETURNING *`
      : `UPDATE private_purchase_requests
          SET
            client_registered_at = NOW(),
            client_approved_at = NOW(),
            updated_at = NOW()
        WHERE id = $1
        RETURNING *`;

    const params = hasClientId ? [purchaseId, finalClientId] : [purchaseId];
    const { rows } = await db.query(query, params);

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const clientLabel = approvedClient?.commercial_name || clientData.commercial_name || clientData.name || 'Posible cliente';
    logger.debug(`[FLOW_PRIVADA][CLIENT_REGISTRATION][SUCCESS] Cliente registrado: ${clientLabel}`);

    // Transicion automatica a CLIENT_REGISTERED (esperando contrato)
    await this.transitionState(
      purchaseId,
      PRIVATE_PURCHASE_STATES.CLIENT_REGISTERED,
      user,
      `Cliente registrado: ${clientLabel}`
    );

    // Notificar a backoffice que puede continuar flujo documental
    try {
      const backofficeUsers = await this._getUsersByRole('backoffice_comercial');

      for (const recipient of backofficeUsers) {
        await notificationManager.sendNotification({
          userId: recipient.id,
          template: 'private_purchase_client_approved_contract_pending',
          data: {
            client_name: clientLabel,
            purchase_id: purchaseId
          },
          source: 'private_purchase.client_registration',
          email: true,
          chat: true
        });
      }
    } catch (error) {
      logger.warn('Error enviando notificacion de cliente aprobado:', error);
    }
    try {
      await crmPurchaseSyncService.syncPrivatePurchaseCreated(purchaseId, user);
    } catch (crmSyncError) {
      logger.warn({ crmSyncError, purchaseId }, 'No se pudo sincronizar registro de cliente privado con CRM');
    }
    return rows[0];
  }

  /**
   * FASE 2: Establecer fechas de entrega con idempotencia
   */
  async setDeliveryDates(purchaseId, deliveryDates, user, deliveryNotes = '') {
    await ensurePrivateSiteInspectionColumns();

    // Planificacion (igual que requestDeliveryDates): Operaciones confirma las
    // fechas propuestas. Antes esta funcion no validaba rol propio -- solo
    // confiaba en el gate de ruta (deliveryRoles = todos combinados).
    const canPlan = this._hasAnyRoleToken(user, ['jefe_operaciones', 'operaciones', 'jefe_comercial', 'gerencia', 'acp_comercial']);
    if (!canPlan) {
      const error = new Error('Solo operaciones puede confirmar fechas de entrega');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    logger.debug(`[FLOW_PRIVADA][BE][FASE2][IDEMPOTENCY][CHECK] Verificando duplicado delivery dates para purchase ${purchaseId}`);

    const { rows: existingRows } = await db.query(
      `SELECT status,
              delivery_dates_json,
              inspection_request_id,
              inspection_scheduled_date,
              site_inspection,
              site_inspection_status,
              site_inspection_result,
              site_inspection_follow_up_date,
              site_inspection_ready_for_installation
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );

    if (!existingRows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const existingDates = existingRows[0].delivery_dates_json;
    const hasExistingDates = Array.isArray(existingDates)
      ? existingDates.length > 0
      : existingDates && typeof existingDates === 'object'
        ? Object.keys(existingDates).length > 0
        : Boolean(existingDates);

    if (hasExistingDates) {
      logger.debug(`[FLOW_PRIVADA][BE][FASE2][IDEMPOTENCY][BLOCKED] Delivery dates ya existen para purchase ${purchaseId}`);
      const error = new Error('Fechas de entrega ya fueron establecidas anteriormente');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      error.details = { docType: 'DELIVERY_DATES', existingRef: existingDates };
      throw error;
    }

    if (existingRows[0]?.inspection_request_id || existingRows[0]?.inspection_scheduled_date) {
      this._assertSiteReadyForInstallation(existingRows[0]);
    }

    // Validar la transicion ANTES de escribir: antes se guardaban las fechas y luego
    // fallaba la transicion, dejando delivery_dates_json lleno (reintentos daban 409).
    if (!PrivatePurchaseStateMachine.canTransition(existingRows[0].status, PRIVATE_PURCHASE_STATES.DELIVERY_DATES_SUBMITTED)) {
      const error = new Error(`No se pueden confirmar fechas de entrega en el estado ${existingRows[0].status}`);
      error.status = 400;
      error.code = "INVALID_TRANSITION";
      throw error;
    }

    logger.debug(`[FLOW_PRIVADA][BE][FASE2][IDEMPOTENCY][OK] Delivery dates no existen, permitiendo set para purchase ${purchaseId}`);

    const query = `
      UPDATE private_purchase_requests
      SET
        delivery_dates_json = $2,
        delivery_start_at = $3,
        delivery_end_at = $4,
        delivery_notes = $5,
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `;

    // El frontend envia delivery_start_at/delivery_end_at; antes solo se leia start/end y las
    // columnas quedaban en NULL (motivo de la transicion: "undefined - undefined").
    const startRaw = deliveryDates?.start || deliveryDates?.delivery_start_at || null;
    const endRaw = deliveryDates?.end || deliveryDates?.delivery_end_at || null;
    // <input type="date"> manda YYYY-MM-DD: se interpreta como fecha de Ecuador (UTC-5, sin
    // horario de verano); new Date("YYYY-MM-DD") es medianoche UTC y se veia un dia antes.
    const toEcuadorDate = (raw) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(raw)) ? `${raw}T00:00:00-05:00` : raw);
    const startDate = startRaw ? toEcuadorDate(startRaw) : null;
    const endDate = endRaw ? toEcuadorDate(endRaw) : null;
    // Sin fechas validas no se avanza: antes un cuerpo vacio pasaba a delivery_dates_submitted
    // con las columnas en NULL y el paso "Confirmar fechas" quedaba abierto para siempre.
    if (!startDate || !endDate || Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      const error = new Error('Indica la fecha de inicio y de fin de la entrega');
      error.status = 400;
      error.code = 'DELIVERY_DATES_REQUIRED';
      throw error;
    }
    if (endDate < startDate) {
      const error = new Error('La fecha de fin de entrega no puede ser anterior a la de inicio');
      error.status = 400;
      error.code = 'DELIVERY_DATES_INVALID';
      throw error;
    }

    const { rows } = await db.query(query, [
      purchaseId,
      JSON.stringify(deliveryDates),
      startDate,
      endDate,
      deliveryNotes || null
    ]);

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    // Transicion a fechas establecidas. El motivo queda con las fechas reales
    // para que el aviso a jefe_logistica (generico, via transitionState) sea util.
    const deliveryLabel = `${String(startRaw || '—').slice(0, 10)} - ${String(endRaw || '—').slice(0, 10)}`;
    await this.transitionState(
      purchaseId,
      PRIVATE_PURCHASE_STATES.DELIVERY_DATES_SUBMITTED,
      user,
      `Fechas de entrega establecidas: ${deliveryLabel}`,
    );

    // Crear evento en calendario
    const purchase = rows[0];
    const clientData = purchase.client_snapshot || {};
    let calendarStatus = { status: 'pending' };

    try {
      logger.debug(`[FLOW_PRIVADA][BE][FASE4][CALENDAR][CREATE][START] Creando evento calendar para purchase ${purchaseId}`);

      const calendarResult = await createDeliveryEvents({
        purchaseId,
        clientName: clientData.name || 'Cliente sin nombre',
        deliveryStartAt: startDate,
        deliveryEndAt: endDate
      });

      if (calendarResult.success) {
        logger.debug(`[FLOW_PRIVADA][BE][FASE4][CALENDAR][CREATE][OK] Evento creado exitosamente: ${calendarResult.eventId}`);
        calendarStatus = {
          status: 'created',
          eventId: calendarResult.eventId,
          attendeesCount: calendarResult.attendees?.length || 0
        };
      } else {
        logger.debug(`[FLOW_PRIVADA][BE][FASE4][CALENDAR][CREATE][FALLBACK] Evento fallo: ${calendarResult.error}`);
        calendarStatus = {
          status: 'warning',
          code: 'CALENDAR_CREATE_FAILED',
          message: calendarResult.error
        };
      }
    } catch (calendarError) {
      logger.debug(`[FLOW_PRIVADA][BE][FASE4][CALENDAR][CREATE][ERR] Error creando evento: ${calendarError.message}`);
      calendarStatus = {
        status: 'warning',
        code: 'CALENDAR_CONFIG_MISSING',
        message: calendarError.message
      };
    }

    const result = rows[0];
    result.calendar = calendarStatus;

    return result;
  }

  /**
   * Marcar como listo para entrega
   */
  async markReadyForDelivery(purchaseId, user) {
    await ensurePrivateSiteInspectionColumns();

    const canExecute = this._hasAnyRoleToken(user, ['jefe_logistica', 'logistica', 'jefe_comercial', 'gerencia', 'acp_comercial']);
    if (!canExecute) {
      const error = new Error('Solo logistica puede marcar la solicitud como lista para entrega');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    const { rows: inspectionRows } = await db.query(
      `SELECT id,
              inspection_request_id,
              inspection_scheduled_date,
              site_inspection,
              site_inspection_status,
              site_inspection_result,
              site_inspection_follow_up_date,
              site_inspection_ready_for_installation
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId],
    );
    if (!inspectionRows.length) {
      throw new Error('Solicitud no encontrada');
    }
    if (inspectionRows[0]?.inspection_request_id || inspectionRows[0]?.inspection_scheduled_date) {
      this._assertSiteReadyForInstallation(inspectionRows[0]);
    }

    const query = `
      UPDATE private_purchase_requests
      SET updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `;

    const { rows } = await db.query(query, [purchaseId]);

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    // Transicion a listo para entrega. jefe_logistica ya recibe aviso via el
    // private_purchase_state_transition generico que dispara DISPATCH_READY
    // (antes se notificaba por error a quien ejecuta esta accion, no a logistica).
    await this.transitionState(purchaseId, PRIVATE_PURCHASE_STATES.DISPATCH_READY, user, 'Listo para entrega final');

    return rows[0];
  }

  /**
   * Finalizar entrega
   */
  async completeDelivery(purchaseId, user, deliveryNotes = '') {
    await ensurePrivateSiteInspectionColumns();

    const canExecute = this._hasAnyRoleToken(user, ['jefe_logistica', 'logistica', 'jefe_comercial', 'gerencia', 'acp_comercial']);
    if (!canExecute) {
      const error = new Error('Solo logistica puede completar la entrega');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    const { rows: inspectionRows } = await db.query(
      `SELECT id,
              inspection_request_id,
              inspection_scheduled_date,
              site_inspection,
              site_inspection_status,
              site_inspection_result,
              site_inspection_follow_up_date,
              site_inspection_ready_for_installation
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId],
    );
    if (!inspectionRows.length) {
      throw new Error('Solicitud no encontrada');
    }
    if (inspectionRows[0]?.inspection_request_id || inspectionRows[0]?.inspection_scheduled_date) {
      this._assertSiteReadyForInstallation(inspectionRows[0]);
    }

    const query = `
      UPDATE private_purchase_requests
      SET
        delivery_notes = $2,
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `;

    const { rows } = await db.query(query, [purchaseId, deliveryNotes]);

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    // Transicion final
    await this.transitionState(purchaseId, PRIVATE_PURCHASE_STATES.DELIVERED, user, 'Entrega completada exitosamente');
    try {
      // Equipo entregado: sigue abierta en "Control de consumibles" hasta que exista su expediente.
      await crmPurchaseSyncService.syncPrivatePurchaseStage(purchaseId, crmPurchaseSyncService.STAGE_NAMES.CONSUMABLES, user);
    } catch (crmSyncError) {
      logger.warn({ crmSyncError, purchaseId }, 'No se pudo sincronizar cierre ganado de compra privada con CRM');
    }

    return rows[0];
  }

  /**
   * Cancelar solicitud
   */
  async cancelPurchase(purchaseId, user, reason = '') {
    await this.transitionState(purchaseId, PRIVATE_PURCHASE_STATES.REJECTED, user, reason);
    return { cancelled: true };
  }

  async updateOperationsDetails(purchaseId, { includesStarterKit, operationsNotes, estimatedArrivalAt } = {}, user) {
    const isOperationsRole = this._hasRoleToken(user, 'jefe_operaciones');

    if (!isOperationsRole) {
      const error = new Error('Rol no autorizado para actualizar detalles de operaciones');
      error.status = 403;
      error.code = 'FORBIDDEN';
      throw error;
    }

    const { rows: currentRows } = await db.query(
      'SELECT equipment_arrived_at, estimated_arrival_at FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );

    if (!currentRows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const currentArrival = currentRows[0]?.equipment_arrived_at;
    const currentEstimated = currentRows[0]?.estimated_arrival_at;
    if (currentArrival && estimatedArrivalAt !== undefined) {
      const normalizedIncoming = estimatedArrivalAt ? new Date(estimatedArrivalAt).toISOString() : null;
      const normalizedCurrent = currentEstimated ? new Date(currentEstimated).toISOString() : null;
      if (normalizedIncoming !== normalizedCurrent) {
        const error = new Error('La fecha tentativa no se puede editar luego de la llegada del equipo');
        error.status = 409;
        error.code = 'ARRIVAL_LOCKED';
        throw error;
      }
    }

    const shouldUpdateArrival = estimatedArrivalAt !== undefined;
    logger.debug('[FLOW_PRIVADA][BE][OPS_DETAILS][INPUT]', {
      purchaseId,
      includesStarterKit,
      hasNotes: Boolean(operationsNotes),
      estimatedArrivalAt,
      shouldUpdateArrival,
      equipment_arrived_at: currentArrival,
      estimated_arrival_at: currentEstimated
    });
    const query = `
      UPDATE private_purchase_requests
      SET
        includes_starter_kit = $2,
        operations_notes = $3,
        estimated_arrival_at = $4,
        estimated_arrival_updated_at = CASE WHEN $5 THEN NOW() ELSE estimated_arrival_updated_at END,
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `;

    const { rows } = await db.query(query, [
      purchaseId,
      includesStarterKit === undefined ? null : includesStarterKit,
      operationsNotes || null,
      shouldUpdateArrival ? estimatedArrivalAt : currentEstimated,
      shouldUpdateArrival
    ]);

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }
    logger.debug('[FLOW_PRIVADA][BE][OPS_DETAILS][UPDATED]', {
      purchaseId,
      includes_starter_kit: rows[0].includes_starter_kit,
      estimated_arrival_at: rows[0].estimated_arrival_at,
      updated_at: rows[0].updated_at
    });

    return rows[0];
  }

  async markEquipmentArrived(purchaseId, user) {
    const isOperationsRole = this._hasRoleToken(user, 'jefe_operaciones');

    if (!isOperationsRole) {
      const error = new Error('Rol no autorizado para marcar llegada de equipo');
      error.status = 403;
      error.code = 'FORBIDDEN';
      throw error;
    }

    logger.debug('[FLOW_PRIVADA][BE][OPS_ARRIVAL][INPUT]', {
      purchaseId,
      userId: user?.id,
      userRole: user?.role
    });
    const { rows } = await db.query(
      `UPDATE private_purchase_requests
         SET equipment_arrived_at = NOW(),
             equipment_arrived_by = $2,
             updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [purchaseId, user?.id || null]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const updated = rows[0];
    logger.debug('[FLOW_PRIVADA][BE][OPS_ARRIVAL][UPDATED]', {
      purchaseId,
      status: updated?.status,
      equipment_arrived_at: updated?.equipment_arrived_at
    });
    if (updated && updated.status !== PRIVATE_PURCHASE_STATES.WAITING_DISPATCH) {
      try {
        await this.transitionState(
          purchaseId,
          PRIVATE_PURCHASE_STATES.WAITING_DISPATCH,
          user,
          'Equipo recibido, iniciar despacho'
        );
        const { rows: refreshed } = await db.query(
          'SELECT * FROM private_purchase_requests WHERE id = $1',
          [purchaseId]
        );
        return refreshed[0] || updated;
      } catch (error) {
        logger.warn({ error, purchaseId }, 'No se pudo transicionar a waiting_dispatch');
      }
    }
    return updated;
  }

  async updateDispatchDetails(purchaseId, { items = [], notes = '', dispatchedAt, observations } = {}, user) {
    await ensurePrivateInstallationWorkflowColumns();
    // Mismo criterio que uploadDeliveryGuides/markReadyForDelivery/completeDelivery:
    // jefe_logistica/logistica ejecutan, managers pueden respaldar. El frontend
    // (LOGISTICS_ROLES) ya habilitaba estos roles -- el backend solo aceptaba
    // jefe_logistica/logistica y rechazaba a gerencia/jefe_comercial/acp_comercial con 403.
    const isLogisticsRole = this._hasAnyRoleToken(user, ['jefe_logistica', 'logistica', 'jefe_comercial', 'gerencia', 'acp_comercial']);

    if (!isLogisticsRole) {
      const error = new Error('Rol no autorizado para registrar despacho');
      error.status = 403;
      error.code = 'FORBIDDEN';
      throw error;
    }

    const normalizedItems = Array.isArray(items) ? items : [];

    const { rows: existingRows } = await db.query(
      `SELECT id,
              status,
              client_snapshot,
              drive_folder_id,
              delivery_start_at,
              delivery_end_at,
              delivery_act_number,
              delivery_act_dispatched_by,
              delivery_act_dispatched_at,
              delivery_act_observations_json,
              delivery_act_draft_document_id,
              dispatch_items_json,
              dispatch_notes,
              equipment,
              installation_workflow
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );

    if (!existingRows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const existing = existingRows[0];
    if (existing.delivery_act_draft_document_id) {
      const error = new Error('El borrador del acta ya fue generado');
      error.status = 409;
      error.code = 'DELIVERY_ACT_DRAFT_EXISTS';
      throw error;
    }
    if (![PRIVATE_PURCHASE_STATES.WAITING_DISPATCH, PRIVATE_PURCHASE_STATES.DISPATCH_READY].includes(existing.status)) {
      const error = new Error('Estado invalido para generar borrador de acta');
      error.status = 409;
      error.code = 'INVALID_STATUS';
      error.details = { status: existing.status };
      throw error;
    }
    const actaNumber = existing.delivery_act_number || await this._generateDeliveryActNumber();
    const dispatchedBy = existing.delivery_act_dispatched_by || this._formatUserName(user);
    const dispatchedAtValue = dispatchedAt ? new Date(dispatchedAt) : existing.delivery_act_dispatched_at || new Date();
    const observationsArray = observations
      ? this._normalizeObservations(observations)
      : Array.isArray(existing.delivery_act_observations_json)
      ? existing.delivery_act_observations_json
      : this._normalizeObservations(notes);

    const { rows } = await db.query(
      `UPDATE private_purchase_requests
         SET dispatch_items_json = $2,
             dispatch_notes = $3,
             delivery_act_number = $4,
             delivery_act_dispatched_by = $5,
             delivery_act_dispatched_at = $6,
             delivery_act_observations_json = $7,
             updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        purchaseId,
        JSON.stringify(normalizedItems),
        notes || null,
        actaNumber,
        dispatchedBy,
        dispatchedAtValue,
        JSON.stringify(observationsArray)
      ]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const updated = rows[0];
    try {
      const currentInstallationWorkflow = normalizeInstallationWorkflowState(
        existing.installation_workflow || {},
        { equipment: existing.equipment || [] },
      );
      const snapshot = existing?.client_snapshot || {};
      const dispatchWorkflow = buildDispatchRequestPatch({
        workflow: currentInstallationWorkflow,
        payload: {
          required_date: existing.delivery_start_at || existing.delivery_end_at || addDaysIso(15),
          requires_notice: Boolean(existing.delivery_start_at || existing.delivery_end_at),
          client_name: snapshot.commercial_name || snapshot.client_name || snapshot.name || "Cliente",
          client_address: snapshot.shipping_address || snapshot.address || "Pendiente",
          contact_name: snapshot.shipping_contact_name || snapshot.contact_name || "",
          contact_phone: snapshot.shipping_phone || snapshot.shipping_cellphone || snapshot.phone || "",
          items: normalizedItems,
          notes,
        },
        user,
      });
      const logisticsWorkflow = buildLogisticsValidationPatch({
        workflow: dispatchWorkflow,
        payload: {
          status: "validated",
          guide_reference: notes || "Guía validada en despacho",
          proforma_reference: existing?.delivery_act_number || null,
          notes,
        },
        user,
      });
      const mergedInstallationWorkflow = enrichInstallationWorkflowWithGate({
        workflow: logisticsWorkflow,
        siteReady: Boolean(this._parseSiteInspectionState(existing).ready_for_installation),
        requiresSiteInspection: Boolean(existing?.inspection_request_id || existing?.inspection_scheduled_date),
      });
      await db.query(
        `UPDATE private_purchase_requests
            SET installation_workflow = $2::jsonb,
                updated_at = now()
          WHERE id = $1`,
        [purchaseId, JSON.stringify(mergedInstallationWorkflow)],
      );
    } catch (workflowSyncError) {
      logger.warn({ workflowSyncError, purchaseId }, "No se pudo sincronizar workflow de instalacion en despacho");
    }

    const draftDoc = await this._generateDeliveryActDocument({
      purchaseId,
      purchase: {
        ...existing,
        ...updated
      },
      actaNumber,
      observations: observationsArray,
      dispatchItems: normalizedItems,
      dispatchedBy,
      // Fecha tal como la eligió logística ("AAAA-MM-DD"), para que el acta no la desplace un día.
      dispatchedAt: dispatchedAt || dispatchedAtValue,
      deliveredBy: null,
      deliveredAt: null,
      isDraft: true
    });

    if (draftDoc?.fileId) {
      const { rows: draftRows } = await db.query(
        `UPDATE private_purchase_requests
           SET delivery_act_draft_document_id = $2,
               delivery_act_draft_generated_at = NOW(),
               updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [purchaseId, draftDoc.fileId]
      );
      const updatedRow = draftRows[0] || updated;
      if (updatedRow.status !== PRIVATE_PURCHASE_STATES.DELIVERY_ACT_DRAFT_READY) {
        await this.transitionState(
          purchaseId,
          PRIVATE_PURCHASE_STATES.DELIVERY_ACT_DRAFT_READY,
          user,
          'Borrador de acta generado'
        );
      }
      return updatedRow;
    }

    return updated;
  }

  async assignDeliveryActTechnician(purchaseId, { assigned_to_email, assigned_to_name } = {}, user) {
    const isLeadRole = this._hasAnyRoleToken(user, ['jefe_tecnico', 'jefe_servicio', 'jefe_servicio_tecnico']);

    if (!isLeadRole) {
      const error = new Error('Rol no autorizado para asignar tecnico');
      error.status = 403;
      error.code = 'FORBIDDEN';
      throw error;
    }

    if (!assigned_to_email && !assigned_to_name) {
      const error = new Error('Debe indicar el tecnico asignado');
      error.status = 400;
      error.code = 'MISSING_TECHNICIAN';
      throw error;
    }

    const { rows: existingRows } = await db.query(
      `SELECT id, status, delivery_act_draft_document_id
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );

    if (!existingRows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const existing = existingRows[0];
    if (existing.status !== PRIVATE_PURCHASE_STATES.DELIVERY_ACT_DRAFT_READY) {
      const error = new Error('Estado invalido para asignar tecnico');
      error.status = 409;
      error.code = 'INVALID_STATUS';
      error.details = { status: existing.status };
      throw error;
    }

    if (!existing.delivery_act_draft_document_id) {
      const error = new Error('Borrador de acta pendiente');
      error.status = 409;
      error.code = 'DELIVERY_ACT_DRAFT_MISSING';
      throw error;
    }

    let technicianUserId = null;
    let technicianName = assigned_to_name || null;
    let technicianEmail = assigned_to_email || null;

    if (assigned_to_email) {
      const { rows: userRows } = await db.query(
        'SELECT id, fullname, email FROM users WHERE email = $1 AND active = true',
        [assigned_to_email]
      );
      if (userRows.length) {
        technicianUserId = userRows[0].id;
        technicianName = technicianName || userRows[0].fullname || null;
        technicianEmail = userRows[0].email;
      }
    }

    if (!technicianName && technicianEmail) {
      technicianName = technicianEmail;
    }

    const { rows } = await db.query(
      `UPDATE private_purchase_requests
         SET delivery_act_assigned_to_user_id = $2,
             delivery_act_assigned_to_email = $3,
             delivery_act_assigned_to_name = $4,
             delivery_act_assigned_at = NOW(),
             delivery_act_assigned_by = $5,
             delivery_act_delivered_by = $4,
             updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        purchaseId,
        technicianUserId,
        technicianEmail,
        technicianName,
        user?.id || null
      ]
    );

    await this.transitionState(
      purchaseId,
      PRIVATE_PURCHASE_STATES.DELIVERY_ACT_TECH_ASSIGNED,
      user,
      'Tecnico asignado para entrega'
    );

    return rows[0];
  }

  async uploadDeliveryActLogisticsSigned(purchaseId, { fileId, actBase64, fileName, mimeType } = {}, user) {
    // CP-05: jefe_logistica/logistica ejecutan; managers pueden respaldar
    // (mismo criterio que markReadyForDelivery/completeDelivery). El frontend
    // ya habilitaba estos roles -- el backend solo aceptaba 'logistica'.
    const isLogisticsRole = this._hasAnyRoleToken(user, ['jefe_logistica', 'logistica', 'jefe_comercial', 'gerencia', 'acp_comercial']);

    if (!isLogisticsRole) {
      const error = new Error('Rol no autorizado para firmar acta');
      error.status = 403;
      error.code = 'FORBIDDEN';
      throw error;
    }

    const { rows: existingRows } = await db.query(
      `SELECT status,
              delivery_act_logistics_signed_document_id,
              client_snapshot,
              drive_folder_id
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );

    if (!existingRows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const existing = existingRows[0];
    if (existing.status !== PRIVATE_PURCHASE_STATES.DELIVERY_ACT_TECH_ASSIGNED) {
      const error = new Error('Estado invalido para firmar acta por logistica');
      error.status = 409;
      error.code = 'INVALID_STATUS';
      error.details = { status: existing.status };
      throw error;
    }

    if (existing.delivery_act_logistics_signed_document_id) {
      const error = new Error('Acta firmada por logistica ya fue subida');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      throw error;
    }

    let resolvedFileId = fileId;
    if (!resolvedFileId) {
      if (!actBase64 || !fileName) {
        const error = new Error('Archivo de acta firmado requerido');
        error.status = 400;
        throw error;
      }
      const baseFolderId = await this._ensureDriveFolder(purchaseId, existing.client_snapshot, existing.drive_folder_id);
      const targetFolder = await ensureFolder('Acta de entrega', baseFolderId);
      const stored = await uploadBase64File(fileName, actBase64, mimeType || 'application/pdf', targetFolder?.id || baseFolderId);
      resolvedFileId = stored.id;
    }

    const { rows } = await db.query(
      `UPDATE private_purchase_requests
         SET delivery_act_logistics_signed_document_id = $2,
             delivery_act_logistics_signed_at = NOW(),
             delivery_act_logistics_signed_by = $3,
             updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [purchaseId, resolvedFileId, this._formatUserName(user)]
    );

    await this.transitionState(
      purchaseId,
      PRIVATE_PURCHASE_STATES.DELIVERY_ACT_LOGISTICS_SIGNED,
      user,
      'Acta firmada por logistica'
    );

    return rows[0];
  }

  async uploadDeliveryActFinalSigned(purchaseId, { fileId, actBase64, fileName, mimeType } = {}, user) {
    await ensurePrivateInstallationWorkflowColumns();
    const isTechnicalRole = this._hasAnyRoleToken(user, ['tecnico', 'ing_servicio', 'jefe_servicio']);

    if (!isTechnicalRole) {
      const error = new Error('Rol no autorizado para subir acta final');
      error.status = 403;
      error.code = 'FORBIDDEN';
      throw error;
    }

    const { rows: existingRows } = await db.query(
      `SELECT id,
              status,
              delivery_act_number,
              delivery_act_document_id,
              delivery_act_logistics_signed_document_id,
              delivery_act_assigned_to_user_id,
              delivery_act_assigned_to_email,
              client_snapshot,
              drive_folder_id,
              delivery_start_at,
              delivery_end_at,
              equipment,
              inspection_request_id,
              inspection_scheduled_date,
              site_inspection,
              site_inspection_ready_for_installation,
              delivery_act_document_id,
              delivery_act_number,
              installation_workflow
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );

    if (!existingRows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const existing = existingRows[0];
    if (existing.status !== PRIVATE_PURCHASE_STATES.DELIVERY_ACT_LOGISTICS_SIGNED) {
      const error = new Error('Estado invalido para subir acta final');
      error.status = 409;
      error.code = 'INVALID_STATUS';
      error.details = { status: existing.status };
      throw error;
    }

    if (existing.delivery_act_document_id) {
      const error = new Error('Acta final ya fue subida anteriormente');
      error.status = 409;
      error.code = 'DOC_ALREADY_EXISTS';
      throw error;
    }

    if (!existing.delivery_act_logistics_signed_document_id) {
      const error = new Error('Acta firmada por logistica pendiente');
      error.status = 409;
      error.code = 'LOGISTICS_SIGNATURE_REQUIRED';
      throw error;
    }

    if (existing.delivery_act_assigned_to_user_id && existing.delivery_act_assigned_to_user_id !== user?.id) {
      const error = new Error('Solo el tecnico asignado puede subir el acta final');
      error.status = 403;
      error.code = 'TECH_ASSIGNED_ONLY';
      throw error;
    }
    if (existing.delivery_act_assigned_to_email && existing.delivery_act_assigned_to_email !== user?.email) {
      const error = new Error('Solo el tecnico asignado puede subir el acta final');
      error.status = 403;
      error.code = 'TECH_ASSIGNED_ONLY';
      throw error;
    }

    // F.ST-10 final es el prerrequisito de la fase 2 de F.ST-14. Al cargarlo,
    // esos dos motivos son esperables; el resto del gate sigue siendo obligatorio.
    this._assertInstallationClosureReady(existing, {
      ignoreReasons: ["FST10_FINAL_REQUIRED", "FST14_INSTALLATION_COMPLETION_PENDING"],
    });

    let resolvedFileId = fileId;
    let resolvedFileLink = fileId ? driveLink(fileId) : null;
    const baseFolderId = await this._ensureDriveFolder(
      purchaseId,
      existing.client_snapshot,
      existing.drive_folder_id,
    );
    const targetFolder = await ensureFolder('Acta de entrega', baseFolderId);
    if (!resolvedFileId) {
      if (!actBase64 || !fileName) {
        const error = new Error('Archivo de acta final requerido');
        error.status = 400;
        throw error;
      }
      const stored = await uploadBase64File(fileName, actBase64, mimeType || 'application/pdf', targetFolder?.id || baseFolderId);
      resolvedFileId = stored.id;
      resolvedFileLink = stored?.webViewLink || driveLink(stored?.id);
    }

    const legalCopies = await this._createDeliveryActLegalCopies({
      actaNumber: existing.delivery_act_number || `PP-${String(purchaseId).slice(0, 8)}`,
      sourceFileId: resolvedFileId,
      destinationFolderId: targetFolder?.id || baseFolderId,
      user,
    });
    const currentInstallationWorkflow = normalizeInstallationWorkflowState(
      existing.installation_workflow || {},
      { equipment: existing.equipment || [] },
    );
    const nextInstallationWorkflow = enrichInstallationWorkflowWithGate({
      workflow: {
        ...currentInstallationWorkflow,
        delivery_act: {
          ...currentInstallationWorkflow.delivery_act,
          final_file_id: resolvedFileId,
          final_link: resolvedFileLink || driveLink(resolvedFileId),
          generated_at: new Date().toISOString(),
          legal_internal_copy_file_id: legalCopies.internal_copy_file_id || null,
          legal_internal_copy_link: legalCopies.internal_copy_link || null,
          legal_client_copy_file_id: legalCopies.client_copy_file_id || null,
          legal_client_copy_link: legalCopies.client_copy_link || null,
          legalized_at: legalCopies.legalized_at || null,
          legalized_by: legalCopies.legalized_by || null,
          legalized_by_email: legalCopies.legalized_by_email || null,
        },
      },
      siteReady: Boolean(this._parseSiteInspectionState(existing).ready_for_installation),
      requiresSiteInspection: Boolean(existing?.inspection_request_id || existing?.inspection_scheduled_date),
    });

    const { rows } = await db.query(
      `UPDATE private_purchase_requests
         SET delivery_act_document_id = $2,
             delivery_act_generated_at = NOW(),
             installation_workflow = $3::jsonb,
             updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [purchaseId, resolvedFileId, JSON.stringify(nextInstallationWorkflow)]
    );

    await this.transitionState(
      purchaseId,
      PRIVATE_PURCHASE_STATES.DELIVERY_ACT_GENERATED,
      user,
      'Acta final firmada por tecnico y cliente'
    );

    await trackFst10WorkflowDocument({
      sourceType: 'private_purchase',
      sourceId: String(purchaseId),
      requestId: existing?.inspection_request_id || null,
      driveFileId: resolvedFileId,
      driveFolderId: targetFolder?.id || baseFolderId || null,
      driveLink: resolvedFileLink || driveLink(resolvedFileId),
      clientName:
        existing?.client_snapshot?.commercial_name ||
        existing?.client_snapshot?.name ||
        existing?.client_snapshot?.client_name ||
        null,
      equipmentName: Array.isArray(existing?.equipment)
        ? existing.equipment.map((item) => item?.name || item?.label || item?.sku).filter(Boolean).join(', ')
        : null,
      user,
      metadata: {
        source_module: 'private_purchases',
        private_purchase_id: purchaseId,
        legal_internal_copy_file_id: legalCopies.internal_copy_file_id || null,
        legal_client_copy_file_id: legalCopies.client_copy_file_id || null,
      },
    });

    const baseDate =
      existing.delivery_start_at ||
      existing.delivery_end_at ||
      new Date();

    const equipmentPayload = Array.isArray(existing.equipment)
      ? existing.equipment
      : (() => {
          try {
            return JSON.parse(existing.equipment || '[]');
          } catch (_err) {
            return [];
          }
        })();

    await this._schedulePreventiveMaintenance({
      purchase: {
        id: purchaseId,
        equipment: equipmentPayload
      },
      baseDate,
      scheduledBy: { id: user?.id || null, name: user?.fullname || user?.name, email: user?.email }
    });

    return rows[0];
  }

  /**
   * Construye el payload para la solicitud de inspección (F.ST-20).
   *
   * Prioridad de datos de cliente:
   *   1. clientRecord  → registro aprobado en client_requests (datos completos)
   *   2. client_snapshot → datos capturados al crear la solicitud de compra (respaldo)
   *
   * @param {object} purchase       - Fila de private_purchase_requests
   * @param {object} inspectionWindow - { inspection_min_date, inspection_max_date, accesorios?, observaciones? }
   * @param {object|null} clientRecord - Registro de client_requests (puede ser null)
   */
  _buildPrivateInspectionPayload(purchase = {}, inspectionWindow = {}, clientRecord = null) {
    const snapshot = purchase?.client_snapshot || {};
    const equipment = Array.isArray(purchase?.equipment) ? purchase.equipment : [];
    const equipos = equipment.map((item) => ({
      nombre_equipo: item?.name || item?.label || item?.sku || "Equipo",
      estado: item?.type || item?.estado || "nuevo",
      unidad_id: item?.unidad_id || item?.id || "",
      serial: item?.serial || "",
    }));

    // ── Datos del cliente: preferir clientRecord (datos oficiales completos) ──
    const nombre_cliente =
      clientRecord?.commercial_name ||
      snapshot?.commercial_name ||
      snapshot?.name ||
      snapshot?.client_name ||
      "";

    const direccion_cliente =
      clientRecord?.shipping_address ||
      snapshot?.shipping_address ||
      snapshot?.address ||
      "";

    const persona_contacto =
      clientRecord?.shipping_contact_name ||
      snapshot?.shipping_contact_name ||
      snapshot?.contact_name ||
      snapshot?.contact_person ||
      snapshot?.legal_rep_name ||
      "";

    const celular_contacto =
      clientRecord?.shipping_phone ||
      clientRecord?.shipping_cellphone ||
      snapshot?.shipping_phone ||
      snapshot?.shipping_cellphone ||
      snapshot?.phone ||
      "";

    const email_cliente =
      clientRecord?.client_email ||
      snapshot?.client_email ||
      snapshot?.email ||
      "";

    // ── Accesorios y observaciones: ingresados por el comercial en el formulario ──
    // Respaldo: notes de la solicitud de compra.
    const accesorios    = inspectionWindow?.accesorios    || "";
    const observaciones = inspectionWindow?.observaciones || purchase?.notes || "";

    return {
      nombre_cliente,
      direccion_cliente,
      persona_contacto,
      celular_contacto,
      email_cliente,
      fecha_instalacion:       inspectionWindow?.inspection_min_date || addDaysIso(1),
      fecha_tope_instalacion:  inspectionWindow?.inspection_max_date || addDaysIso(7),
      requiere_lis:            Boolean(purchase?.includes_starter_kit),
      equipos,
      anotaciones:             accesorios || "Inspección de ambiente generada desde compra privada",
      accesorios,
      observaciones,
      // Fijo por origen (no es eleccion del usuario), igual que en compra
      // publica: la inspeccion de compras es operativa. "origen" permite a
      // la bandeja "Independientes" de Solicitudes excluir esta fila.
      tipo_inspeccion: "normal",
      origen: "compras",
    };
  }

  async _notifyInspectionStakeholders(purchaseId, purchaseRow, user, message) {
    try {
      const creatorId = purchaseRow?.created_by || null;
      const technicalRoles = ["jefe_tecnico", "jefe_servicio", "jefe_servicio_tecnico", "tecnico", "ing_servicio"];
      const technicalUsers = await Promise.all(technicalRoles.map((role) => this._getUsersByRole(role)));
      const recipients = new Map();

      if (creatorId) recipients.set(String(creatorId), creatorId);
      technicalUsers.flat().forEach((u) => {
        if (u?.id) recipients.set(String(u.id), u.id);
      });

      const title = "Inspección de ambiente - Compra privada";
      const notificationPayload = {
        client_name:
          purchaseRow?.client_snapshot?.commercial_name ||
          purchaseRow?.client_snapshot?.name ||
          "Cliente",
        purchase_id: purchaseId,
      };

      for (const userId of recipients.values()) {
        await notificationManager.sendNotification({
          userId,
          customTitle: title,
          customMessage: message,
          type: "task",
          source: "private_purchase.inspection",
          priority: 2,
          email: true,
          chat: true,
          meta: notificationPayload,
        });
      }
    } catch (error) {
      logger.warn({ error, purchaseId }, "No se pudo notificar coordinación de inspección privada");
    }
  }

  async saveInspectionRequest(purchaseId, { requestId, actaDocumentId, inspection_min_date, inspection_max_date, accesorios, observaciones } = {}, user) {
    // BC-17: bloquear si el expediente está pausado
    await ensurePrivateExtraColumn();
    await this._assertNotPaused(purchaseId);
    const { rows } = await db.query(
      `SELECT id, status, inspection_request_id, inspection_scheduled_date, inspection_min_date, inspection_max_date,
              created_by, created_by_email, client_snapshot, equipment, includes_starter_kit, notes, offer_kind,
              business_case_id, extra, offer_signed_document_id
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const purchase = rows[0];
    const allowedStates = new Set([
      PRIVATE_PURCHASE_STATES.CLIENT_REGISTERED,
      PRIVATE_PURCHASE_STATES.INSPECTION_REQUESTED,
    ]);
    // Comodato con BC: la inspeccion operativa se puede pedir en cualquier momento tras la
    // factibilidad (aunque el BC ya tenga inspeccion de ambiente); no mueve el status de la oferta.
    const isBcComodato = Boolean(purchase.business_case_id) && String(purchase.offer_kind || '').toLowerCase() === 'comodato';
    const bcBlockedStates = new Set([
      PRIVATE_PURCHASE_STATES.REJECTED,
      PRIVATE_PURCHASE_STATES.DELIVERED,
      PRIVATE_PURCHASE_STATES.BUSINESS_CASE_IN_PROGRESS,
      PRIVATE_PURCHASE_STATES.BUSINESS_CASE_UNDER_REVIEW,
      PRIVATE_PURCHASE_STATES.BUSINESS_CASE_REJECTED,
    ]);
    const allowed = isBcComodato ? !bcBlockedStates.has(purchase.status) : allowedStates.has(purchase.status);
    if (!allowed) {
      const error = new Error('Estado invalido para solicitar inspeccion');
      error.status = 409;
      error.code = 'INVALID_TRANSITION';
      throw error;
    }

    if (purchase.inspection_request_id) {
      if (purchase.status === PRIVATE_PURCHASE_STATES.CLIENT_REGISTERED) {
        await this.transitionState(
          purchaseId,
          PRIVATE_PURCHASE_STATES.INSPECTION_REQUESTED,
          user,
          'Inspeccion de ambiente ya registrada'
        );
      }

      const { rows: existingRows } = await db.query('SELECT * FROM private_purchase_requests WHERE id = $1', [purchaseId]);
      return existingRows[0] || purchase;
    }

    const minDate = inspection_min_date || purchase.inspection_min_date || addDaysIso(1);
    const maxDate = inspection_max_date || purchase.inspection_max_date || addDaysIso(7);

    // ── Enriquecer con datos del cliente registrado ──────────────────────
    // El F.ST-20 necesita dirección, contacto y teléfono de sitio que viven
    // en client_requests y no en el snapshot inicial de la compra privada.
    const clientRequestId = Number(
      purchase.client_snapshot?.registered_client_id ||
      purchase.client_snapshot?.client_request_id ||
      null,
    );
    let clientRecord = null;
    if (Number.isFinite(clientRequestId) && clientRequestId > 0) {
      try {
        const { rows: clientRows } = await db.query(
          `SELECT id, commercial_name, shipping_address, shipping_contact_name,
                  shipping_phone, shipping_cellphone, client_email, ruc_cedula
             FROM client_requests
            WHERE id = $1`,
          [clientRequestId],
        );
        clientRecord = clientRows[0] || null;
        if (clientRecord) {
          logger.debug(
            { purchaseId, clientRequestId },
            '[INSPECTION][F.ST-20] Datos del cliente registrado obtenidos para enriquecer acta',
          );
        }
      } catch (clientLookupErr) {
        logger.warn(
          { clientLookupErr, clientRequestId, purchaseId },
          '[INSPECTION][F.ST-20] No se pudo obtener client_requests — se usará client_snapshot como respaldo',
        );
      }
    } else {
      logger.debug(
        { purchaseId },
        '[INSPECTION][F.ST-20] Sin registered_client_id en snapshot — usando solo client_snapshot para el acta',
      );
    }

    const payload = this._buildPrivateInspectionPayload(purchase, {
      inspection_min_date: minDate,
      inspection_max_date: maxDate,
      accesorios,
      observaciones,
    }, clientRecord);

    let resolvedRequestId = requestId;
    if (!resolvedRequestId) {
      const inspectionRequest = await createServiceRequest({
        requester_id: user?.id,
        requester_email: user?.email || purchase.created_by_email || null,
        requester_name: user?.fullname || user?.name || null,
        request_type_id: "F.ST-20",
        payload,
      });
      resolvedRequestId = inspectionRequest?.request?.id || inspectionRequest?.request_id || inspectionRequest?.id || null;
      const autoActaId =
        inspectionRequest?.document?.id ||
        inspectionRequest?.document?.pdfId ||
        inspectionRequest?.document?.docId ||
        null;
      if (!actaDocumentId && autoActaId) actaDocumentId = autoActaId;
    }

    if (!resolvedRequestId) {
      const error = new Error("No se pudo generar la solicitud de inspección");
      error.status = 500;
      error.code = "INSPECTION_REQUEST_CREATE_FAILED";
      throw error;
    }

    const { rows: updatedRows } = await db.query(
      `UPDATE private_purchase_requests
         SET inspection_request_id = $1,
             inspection_acta_document_id = COALESCE($2, inspection_acta_document_id),
             inspection_min_date = COALESCE($3, inspection_min_date),
             inspection_max_date = COALESCE($4, inspection_max_date),
             inspection_proposed_date = NULL,
             inspection_proposed_notes = NULL,
             inspection_proposed_at = NULL,
             inspection_proposed_by = NULL,
             inspection_proposed_by_email = NULL,
             inspection_coordination_status = 'pending_proposal',
             inspection_review_notes = NULL,
             inspection_reviewed_at = NULL,
             inspection_reviewed_by = NULL,
             inspection_reviewed_by_email = NULL,
             inspection_scheduled_date = NULL,
             inspection_coordinated_at = NULL,
             inspection_coordinated_by = NULL,
             inspection_coordinated_by_email = NULL,
             inspection_requested_at = NOW(),
             updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [resolvedRequestId, actaDocumentId || null, minDate, maxDate, purchaseId]
    );

    if (purchase.offer_signed_document_id) {
      try {
        await addDriveAttachment({
          request_id: resolvedRequestId,
          drive_file_id: purchase.offer_signed_document_id,
          title: "Oferta firmada del cliente",
        });
      } catch (attachmentError) {
        logger.warn({ attachmentError, purchaseId }, "No se pudo adjuntar oferta firmada a inspección privada");
      }
    }

    // Solo el paso lineal client_registered -> inspection_requested mueve el status.
    if (purchase.status === PRIVATE_PURCHASE_STATES.CLIENT_REGISTERED) {
      await this.transitionState(
        purchaseId,
        PRIVATE_PURCHASE_STATES.INSPECTION_REQUESTED,
        user,
        'Inspeccion de ambiente solicitada'
      );
    }

    await this._notifyInspectionStakeholders(
      purchaseId,
      updatedRows[0],
      user,
      "Se creó la inspección de ambiente. Comercial debe coordinar fecha con Jefe de Servicio.",
    );

    return updatedRows[0];
  }

  async coordinateInspectionDate(purchaseId, { inspection_date, notes = '', assigned_technician_id = null } = {}, user) {
    await ensurePrivateExtraColumn();
    const canCoordinate = this._hasAnyRoleToken(user, ['jefe_tecnico', 'jefe_servicio', 'jefe_servicio_tecnico']);
    if (!canCoordinate) {
      const error = new Error('No autorizado para coordinar inspeccion');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    const { rows } = await db.query(
      `SELECT id, status, inspection_request_id, inspection_min_date, inspection_max_date,
              client_snapshot, equipment, created_by, created_by_email, offer_kind, business_case_id, extra
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );
    if (!rows.length) throw new Error('Solicitud no encontrada');
    const purchase = rows[0];

    if (!purchase.inspection_request_id) {
      const error = new Error('La inspeccion de ambiente aun no fue generada');
      error.status = 409;
      error.code = 'INSPECTION_REQUIRED';
      throw error;
    }
    if (!inspection_date) {
      const error = new Error('Debe seleccionar fecha coordinada de inspeccion');
      error.status = 400;
      error.code = 'INSPECTION_DATE_REQUIRED';
      throw error;
    }

    const selected = new Date(`${inspection_date}T00:00:00`);
    const min = purchase.inspection_min_date ? new Date(`${purchase.inspection_min_date}T00:00:00`) : null;
    const max = purchase.inspection_max_date ? new Date(`${purchase.inspection_max_date}T00:00:00`) : null;
    if (Number.isNaN(selected.getTime())) {
      const error = new Error('Formato de fecha invalido');
      error.status = 400;
      error.code = 'INVALID_DATE_FORMAT';
      throw error;
    }
    // sin min: puede adelantar la inspeccion, solo se bloquea pasarse del max
    if (max && selected > max) {
      const error = new Error('La fecha coordinada no puede ser posterior a la ventana de inspeccion');
      error.status = 409;
      error.code = 'INSPECTION_DATE_OUT_OF_WINDOW';
      throw error;
    }

    const conflictRows = await this._listTechnicalScheduleByDate({
      date: inspection_date,
      excludePrivatePurchaseId: purchaseId,
      excludeInspectionRequestId: purchase.inspection_request_id || null,
    });
    if (conflictRows.length >= TECHNICAL_DAILY_CAPACITY) {
      const error = new Error('El cronograma tecnico esta lleno para esa fecha. Selecciona otro dia.');
      error.status = 409;
      error.code = 'TECHNICAL_SCHEDULE_FULL';
      error.details = {
        date: String(inspection_date || '').slice(0, 10),
        capacity: TECHNICAL_DAILY_CAPACITY,
        conflicts_count: conflictRows.length,
        conflicts: conflictRows.map((item) => ({ source_type: item.source_type, summary: item.summary })),
      };
      throw error;
    }

    const assignedTechnician = await this._getUserById(assigned_technician_id || user?.id);
    if (!assignedTechnician || !this._hasAnyRoleToken(assignedTechnician, ['tecnico', 'ing_servicio', 'esp_app', 'jefe_tecnico', 'jefe_servicio', 'jefe_servicio_tecnico'])) {
      const error = new Error('Debes asignar un tecnico valido para la inspeccion');
      error.status = 409;
      error.code = 'TECHNICAL_ASSIGNEE_INVALID';
      throw error;
    }

    const { rows: updatedRows } = await db.query(
      `UPDATE private_purchase_requests
         SET inspection_proposed_date = $2,
             inspection_proposed_notes = $3,
             inspection_proposed_at = NOW(),
             inspection_proposed_by = $4,
             inspection_proposed_by_email = $5,
             inspection_coordination_status = 'accepted',
             inspection_scheduled_date = $2,
             inspection_coordinated_at = NOW(),
             inspection_coordinated_by = $4,
             inspection_coordinated_by_email = $5,
             inspection_reviewed_at = NOW(),
             inspection_reviewed_by = $4,
             inspection_reviewed_by_email = $5,
             inspection_review_notes = $3,
             inspection_coordination_notes = $3,
             extra = COALESCE(extra, '{}'::jsonb) || jsonb_build_object(
               'inspection_assigned_technician_id', $6::integer,
               'inspection_assigned_technician_email', $7::text,
               'inspection_assigned_technician_name', $8::text
             ),
             updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        purchaseId,
        inspection_date,
        notes || null,
        user?.id || null,
        user?.email || null,
        assignedTechnician.id || null,
        assignedTechnician.email || null,
        assignedTechnician.fullname || assignedTechnician.name || assignedTechnician.email || null,
      ]
    );

    const updated = updatedRows[0];
    await this._upsertPrivateInspectionTechnicalActivity({
      purchase: updated,
      inspectionDate: inspection_date,
      assignedTechnician,
      chiefUser: user,
    });

    try {
      const attendees = [assignedTechnician.email || null, user?.email || null, updated?.created_by_email || null].filter(Boolean);
      const calendarEvent = await createAllDayEvent({
        summary: `Inspeccion ambiente - ${updated?.client_snapshot?.commercial_name || updated?.client_snapshot?.name || 'cliente'}`,
        description: [
          `Compra privada #${updated.id}`,
          `Tecnico asignado: ${assignedTechnician.fullname || assignedTechnician.name || assignedTechnician.email || 'N/D'}`,
          `Jefe tecnico: ${user?.fullname || user?.name || user?.email || 'N/D'}`,
        ].join('\n'),
        date: inspection_date,
        attendees,
      });
      if (calendarEvent?.id || calendarEvent?.htmlLink) {
        const { rows: calendarRows } = await db.query(
          `UPDATE private_purchase_requests
              SET extra = COALESCE(extra, '{}'::jsonb) || jsonb_build_object(
                    'inspection_calendar_event_id', $2::text,
                    'inspection_calendar_event_link', $3::text
                  ),
                  updated_at = NOW()
            WHERE id = $1
            RETURNING *`,
          [purchaseId, calendarEvent.id || null, calendarEvent.htmlLink || null],
        );
        if (calendarRows[0]) Object.assign(updated, calendarRows[0]);
      }
    } catch (calendarError) {
      logger.warn({ calendarError, purchaseId }, 'No se pudo crear evento de calendario para inspeccion privada');
    }

    await this._notifyInspectionStakeholders(
      purchaseId,
      updated,
      user,
      `Jefe Tecnico planifico la inspeccion para ${inspection_date} y asigno a ${assignedTechnician.fullname || assignedTechnician.name || assignedTechnician.email}.`,
    );

    return updated;
  }
  async reviewInspectionDate(purchaseId, { decision, review_notes = '' } = {}, user) {
    const canReview = this._hasAnyRoleToken(user, ['jefe_tecnico', 'jefe_servicio', 'jefe_servicio_tecnico']);
    if (!canReview) {
      const error = new Error('No autorizado para revisar coordinación de inspección');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    const normalizedDecision = String(decision || '').toLowerCase();
    if (!['accept', 'reject'].includes(normalizedDecision)) {
      const error = new Error("Decisión inválida. Usa 'accept' o 'reject'");
      error.status = 400;
      error.code = 'INVALID_REVIEW_DECISION';
      throw error;
    }

    const { rows } = await db.query(
      `SELECT id, status, inspection_request_id, inspection_proposed_date, inspection_proposed_notes
         FROM private_purchase_requests
        WHERE id = $1`,
      [purchaseId]
    );
    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }
    const purchase = rows[0];

    if (!purchase.inspection_request_id) {
      const error = new Error('La inspección de ambiente aún no fue generada');
      error.status = 409;
      error.code = 'INSPECTION_REQUIRED';
      throw error;
    }
    if (!purchase.inspection_proposed_date) {
      const error = new Error('No existe fecha propuesta pendiente de revisión');
      error.status = 409;
      error.code = 'INSPECTION_PROPOSAL_REQUIRED';
      throw error;
    }

    const proposalDate = String(purchase.inspection_proposed_date).slice(0, 10);

    if (normalizedDecision === 'reject') {
      const { rows: updatedRows } = await db.query(
        `UPDATE private_purchase_requests
           SET inspection_coordination_status = 'rejected',
               inspection_review_notes = $2,
               inspection_reviewed_at = NOW(),
               inspection_reviewed_by = $3,
               inspection_reviewed_by_email = $4,
               inspection_scheduled_date = NULL,
               inspection_coordinated_at = NULL,
               inspection_coordinated_by = NULL,
               inspection_coordinated_by_email = NULL,
               updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [purchaseId, review_notes || null, user?.id || null, user?.email || null],
      );
      await this._notifyInspectionStakeholders(
        purchaseId,
        updatedRows[0],
        user,
        `Jefe Técnico rechazó la fecha propuesta. ${review_notes || 'Comercial debe proponer otra fecha.'}`,
      );
      return updatedRows[0];
    }

    const conflictRows = await this._listTechnicalScheduleByDate({
      date: proposalDate,
      excludePrivatePurchaseId: purchaseId,
      excludeInspectionRequestId: purchase.inspection_request_id || null,
    });
    if (conflictRows.length >= TECHNICAL_DAILY_CAPACITY) {
      const error = new Error('El cronograma técnico está lleno para esa fecha.');
      error.status = 409;
      error.code = 'TECHNICAL_SCHEDULE_FULL';
      error.details = {
        date: proposalDate,
        capacity: TECHNICAL_DAILY_CAPACITY,
        conflicts_count: conflictRows.length,
        conflicts: conflictRows.map((item) => ({
          source_type: item.source_type,
          summary: item.summary,
        })),
      };
      throw error;
    }

    const { rows: updatedRows } = await db.query(
      `UPDATE private_purchase_requests
         SET inspection_scheduled_date = $2,
             inspection_coordination_notes = COALESCE($3, inspection_coordination_notes),
             inspection_coordination_status = 'accepted',
             inspection_review_notes = $3,
             inspection_reviewed_at = NOW(),
             inspection_reviewed_by = $4,
             inspection_reviewed_by_email = $5,
             inspection_coordinated_at = NOW(),
             inspection_coordinated_by = $4,
             inspection_coordinated_by_email = $5,
             updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        purchaseId,
        proposalDate,
        review_notes || purchase.inspection_proposed_notes || null,
        user?.id || null,
        user?.email || null,
      ],
    );

    await this._notifyInspectionStakeholders(
      purchaseId,
      updatedRows[0],
      user,
      `Jefe Técnico aprobó la fecha de inspección para ${proposalDate}.`,
    );

    return updatedRows[0];
  }

  async registerSiteInspection(
    purchaseId,
    {
      result,
      checklist,
      observations = "",
      recommendations = "",
      follow_up_date = null,
      client_signer_name = "",
      additional_requirements = [],
      expected_updated_at = null,
    } = {},
    user,
  ) {
    await ensurePrivateSiteInspectionColumns();
    const canRegister = this._hasAnyRoleToken(user, ["tecnico", "ing_servicio", "jefe_tecnico", "jefe_servicio", "jefe_servicio_tecnico"]);
    if (!canRegister) {
      const error = new Error("No autorizado para registrar F.ST-07");
      error.status = 403;
      error.code = "ROLE_NOT_ALLOWED";
      throw error;
    }

    const { rows } = await db.query(
      `SELECT id,
              status,
              updated_at,
              inspection_request_id,
              inspection_scheduled_date,
              inspection_coordinated_by,
              inspection_coordinated_by_email,
              site_inspection,
              site_inspection_status,
              site_inspection_result,
              site_inspection_follow_up_date,
              site_inspection_report_document_id,
              site_inspection_report_link,
              site_inspection_report_generated_at,
              site_inspection_ready_for_installation,
              site_inspection_requires_reinspection,
              site_inspection_updated_at,
              site_inspection_updated_by,
              site_inspection_updated_by_email,
              client_snapshot,
              equipment,
              drive_folder_id,
              created_by
         FROM private_purchase_requests
        WHERE id = $1
        LIMIT 1`,
      [purchaseId],
    );
    if (!rows.length) {
      const error = new Error("Solicitud no encontrada");
      error.status = 404;
      error.code = "REQUEST_NOT_FOUND";
      throw error;
    }
    const purchase = rows[0];

    if (expected_updated_at) {
      const expectedMs = new Date(expected_updated_at).getTime();
      const currentMs = new Date(purchase?.updated_at).getTime();
      if (
        Number.isFinite(expectedMs) &&
        Number.isFinite(currentMs) &&
        Math.abs(expectedMs - currentMs) > 1000
      ) {
        const error = new Error("La solicitud cambió en otra sesión. Refresca e intenta nuevamente.");
        error.status = 409;
        error.code = "STALE_REQUEST_STATE";
        throw error;
      }
    }

    if (!purchase.inspection_request_id || !purchase.inspection_scheduled_date) {
      throw createSiteInspectionError(
        "Primero se debe coordinar la fecha exacta de inspección (F.ST-20)",
        {
          status: 409,
          code: "SITE_INSPECTION_NOT_COORDINATED",
        },
      );
    }

    const normalizedResult = normalizeInspectionResult(result);
    if (!normalizedResult) {
      throw createSiteInspectionError("Debes indicar un resultado válido para la inspección en sitio", {
        status: 400,
        code: "SITE_INSPECTION_RESULT_REQUIRED",
      });
    }

    const previousState = this._parseSiteInspectionState(purchase);
    // Re-inspeccion (la visita previa salio no conforme): la visita de hoy es la fecha reagendada.
    const visitDate =
      previousState.result === SITE_INSPECTION_RESULT.NON_COMPLIANT && previousState.follow_up_date
        ? previousState.follow_up_date
        : purchase.inspection_scheduled_date;
    const normalizedFollowUpDate = assertFollowUpDateConsistency({
      result: normalizedResult,
      followUpDate: follow_up_date,
      scheduledDate: visitDate,
    });
    if (normalizedResult === SITE_INSPECTION_RESULT.NON_COMPLIANT && normalizedFollowUpDate) {
      const conflicts = await this._listTechnicalScheduleByDate({
        date: normalizedFollowUpDate,
        excludePrivatePurchaseId: purchaseId,
        excludeInspectionRequestId: purchase.inspection_request_id || null,
      });
      if (conflicts.length >= TECHNICAL_DAILY_CAPACITY) {
        const error = new Error("El cronograma técnico está lleno para la reinspección en esa fecha");
        error.status = 409;
        error.code = "TECHNICAL_SCHEDULE_FULL";
        error.details = {
          date: normalizedFollowUpDate,
          capacity: TECHNICAL_DAILY_CAPACITY,
          conflicts_count: conflicts.length,
        };
        throw error;
      }
    }

    const responsibleName = this._getInspectionResponsibleName(user);
    const clientSignerName = String(client_signer_name || "").trim();
    if (!clientSignerName) {
      throw createSiteInspectionError("Debes registrar el nombre de quien firma por parte del cliente", {
        status: 400,
        code: "CLIENT_SIGNATURE_REQUIRED",
      });
    }

    const equipmentItems = Array.isArray(purchase?.equipment) ? purchase.equipment : [];
    const equipmentName =
      equipmentItems
        .map((item) => item?.name || item?.label || item?.sku)
        .filter(Boolean)
        .join(", ") || "Equipo no especificado";
    const clientName =
      purchase?.client_snapshot?.commercial_name ||
      purchase?.client_snapshot?.name ||
      purchase?.client_snapshot?.client_name ||
      "Cliente";

    const baseFolderId = await this._ensureDriveFolder(
      purchaseId,
      purchase.client_snapshot,
      purchase.drive_folder_id,
    );
    const siteInspectionFolder = await ensureFolder("Inspección de ambiente", baseFolderId);

    // Primera inspeccion: puntos 1-7. Re-inspeccion: se conserva la primera y solo se llena el punto 8.
    const visit = buildFst07Visit({
      state: previousState,
      result: normalizedResult,
      checklist: checklist || {},
      observations,
      recommendations,
      additionalRequirements: additional_requirements,
      responsibleName,
      clientSignerName,
      followUpDate: normalizedFollowUpDate,
    });
    const { buffer: fst07Buffer, generatedAt } = await generateFst07PdfBuffer(
      fst07DocumentArgs(visit, {
        clientName,
        equipmentName,
        scheduledDate: purchase.inspection_scheduled_date,
        result: normalizedResult,
      }),
    );

    const fileName = buildFst07FileName({ clientName, generatedAt });
    const stored = await uploadBase64File(
      fileName,
      fst07Buffer.toString("base64"),
      "application/pdf",
      siteInspectionFolder?.id || baseFolderId,
    );
    const reportFileId = stored?.id || null;
    if (!reportFileId) {
      throw createSiteInspectionError("No se pudo almacenar el documento F.ST-07 en Drive", {
        status: 500,
        code: "SITE_INSPECTION_REPORT_FAILED",
      });
    }
    const reportLink = stored?.webViewLink || driveLink(reportFileId);

    if (purchase?.inspection_request_id) {
      try {
        await addDriveAttachment({
          request_id: purchase.inspection_request_id,
          drive_file_id: reportFileId,
          title: "F.ST-07 Inspección de Ambiente",
        });
      } catch (attachmentError) {
        logger.warn({ attachmentError, purchaseId }, "No se pudo adjuntar F.ST-07 a la solicitud técnica privada");
      }
    }

    const nowIso = new Date().toISOString();
    const historyEntry = {
      result: normalizedResult,
      is_reinspection: visit.isReinspection,
      scheduled_date: visit.visitDate || normalizeDateOnlyInput(purchase.inspection_scheduled_date) || null,
      follow_up_date:
        normalizedResult === SITE_INSPECTION_RESULT.NON_COMPLIANT ? normalizedFollowUpDate || null : null,
      observations: visit.first.observations,
      recommendations: visit.first.recommendations,
      responsible_name: responsibleName,
      client_signer_name: clientSignerName,
      inspected_at: nowIso,
      updated_at: nowIso,
      updated_by: Number.isFinite(Number(user?.id)) ? Number(user.id) : null,
      updated_by_email: user?.email || null,
      report_file_id: reportFileId,
      report_link: reportLink || null,
    };

    // Conforme: la instalacion se habilita recien al subir el F.ST-07 firmado por el cliente.
    const nextState = {
      ...previousState,
      status:
        normalizedResult === SITE_INSPECTION_RESULT.COMPLIANT
          ? SITE_INSPECTION_STATUS.PENDING_CLIENT_SIGNATURE
          : SITE_INSPECTION_STATUS.NON_COMPLIANT_REINSPECTION_PENDING,
      client_signed_report_file_id: null,
      client_signed_report_link: null,
      client_signed_at: null,
      client_signed_by_email: null,
      result: normalizedResult,
      follow_up_date:
        normalizedResult === SITE_INSPECTION_RESULT.NON_COMPLIANT ? normalizedFollowUpDate || null : null,
      report_file_id: reportFileId,
      report_link: reportLink || null,
      report_generated_at: generatedAt || nowIso,
      ready_for_installation: false,
      requires_reinspection: normalizedResult !== SITE_INSPECTION_RESULT.COMPLIANT,
      ...visit.first,
      reinspection: visit.reinspection,
      inspected_at: visit.isReinspection ? previousState.inspected_at || nowIso : nowIso,
      updated_at: nowIso,
      updated_by: Number.isFinite(Number(user?.id)) ? Number(user.id) : null,
      updated_by_email: user?.email || null,
      history: [...(Array.isArray(previousState.history) ? previousState.history : []), historyEntry].slice(-40),
    };

    const { rows: updatedRows } = await db.query(
      `UPDATE private_purchase_requests
          SET site_inspection = $2::jsonb,
              site_inspection_status = $3,
              site_inspection_result = $4,
              site_inspection_follow_up_date = $5,
              site_inspection_report_document_id = $6,
              site_inspection_report_link = $7,
              site_inspection_report_generated_at = $8,
              site_inspection_ready_for_installation = $9,
              site_inspection_requires_reinspection = $10,
              site_inspection_updated_at = now(),
              site_inspection_updated_by = $11,
              site_inspection_updated_by_email = $12,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [
        purchaseId,
        JSON.stringify(nextState),
        nextState.status,
        nextState.result,
        nextState.follow_up_date || null,
        nextState.report_file_id || null,
        nextState.report_link || null,
        nextState.report_generated_at || null,
        Boolean(nextState.ready_for_installation),
        Boolean(nextState.requires_reinspection),
        Number.isFinite(Number(user?.id)) ? Number(user.id) : null,
        user?.email || null,
      ],
    );
    const updated = updatedRows[0];
    this._applySiteInspectionState(updated);

    if (
      normalizedResult === SITE_INSPECTION_RESULT.NON_COMPLIANT &&
      normalizedFollowUpDate
    ) {
      await this._upsertPrivateReinspectionTechnicalActivity({
        purchase: updated,
        followUpDate: normalizedFollowUpDate,
        user,
      });
    } else if (normalizedResult === SITE_INSPECTION_RESULT.COMPLIANT) {
      await this._closePrivateReinspectionTechnicalActivity(purchaseId);
    }

    await trackFst07WorkflowDocument({
      sourceType: "private_purchase",
      sourceId: String(updated.id),
      requestId: updated.inspection_request_id || null,
      driveFileId: reportFileId,
      driveFolderId: siteInspectionFolder?.id || baseFolderId || null,
      driveLink: reportLink || null,
      result: normalizedResult,
      followUpDate: nextState.follow_up_date || null,
      isReinspection: visit.isReinspection,
      clientSignaturePending: normalizedResult === SITE_INSPECTION_RESULT.COMPLIANT,
      clientName,
      equipmentName,
      user,
      metadata: {
        source_module: "private_purchases",
        private_purchase_id: updated.id,
      },
    });

    await this._notifyInspectionStakeholders(
      purchaseId,
      updated,
      user,
      normalizedResult === SITE_INSPECTION_RESULT.COMPLIANT
        ? "F.ST-07 registrado conforme. Falta subir el documento firmado por el cliente para habilitar la instalación."
        : `F.ST-07 no conforme. Reinspección requerida para ${normalizedFollowUpDate || "fecha pendiente"}.`,
    );

    return updated;
  }

  // Sube el F.ST-07 firmado por el cliente. Si fue conforme, habilita la instalacion y cierra la F.ST-20.
  async uploadSignedSiteInspection(purchaseId, file, user) {
    await ensurePrivateSiteInspectionColumns();
    if (!this._hasAnyRoleToken(user, ["tecnico", "ing_servicio", "jefe_tecnico", "jefe_servicio", "jefe_servicio_tecnico"])) {
      const error = new Error("No autorizado para subir el F.ST-07 firmado");
      error.status = 403;
      error.code = "ROLE_NOT_ALLOWED";
      throw error;
    }
    const { rows } = await db.query(`SELECT * FROM private_purchase_requests WHERE id = $1 LIMIT 1`, [purchaseId]);
    const purchase = rows[0];
    if (!purchase) {
      throw createSiteInspectionError("Solicitud no encontrada", { status: 404, code: "REQUEST_NOT_FOUND" });
    }
    const previousState = this._parseSiteInspectionState(purchase);
    if (!previousState.result || !previousState.report_file_id) {
      throw createSiteInspectionError("Primero registra el resultado del F.ST-07", { status: 409, code: "SITE_INSPECTION_RESULT_MISSING" });
    }
    const clientName =
      purchase?.client_snapshot?.commercial_name || purchase?.client_snapshot?.name || purchase?.client_snapshot?.client_name || "Cliente";
    const report = await resolveSignedFst07Upload({ signedFile: file, clientName });
    const baseFolderId = await this._ensureDriveFolder(purchaseId, purchase.client_snapshot, purchase.drive_folder_id);
    const siteInspectionFolder = await ensureFolder("Inspección de ambiente", baseFolderId);
    const folderId = siteInspectionFolder?.id || baseFolderId;
    const stored = await uploadBase64File(report.fileName, report.buffer.toString("base64"), report.mimeType, folderId);
    if (!stored?.id) {
      throw createSiteInspectionError("No se pudo almacenar el F.ST-07 firmado en Drive", { status: 500, code: "SITE_INSPECTION_REPORT_FAILED" });
    }
    const link = stored.webViewLink || driveLink(stored.id);
    if (purchase.inspection_request_id) {
      try {
        await addDriveAttachment({
          request_id: purchase.inspection_request_id,
          drive_file_id: stored.id,
          title: "F.ST-07 Inspección de Ambiente (firmado por el cliente)",
        });
      } catch (attachmentError) {
        logger.warn({ attachmentError, purchaseId }, "No se pudo adjuntar F.ST-07 firmado a la solicitud técnica privada");
      }
    }

    const compliant = previousState.result === SITE_INSPECTION_RESULT.COMPLIANT;
    const nextState = {
      ...previousState,
      status: compliant ? SITE_INSPECTION_STATUS.READY_FOR_INSTALLATION : previousState.status,
      ready_for_installation: compliant,
      client_signed_report_file_id: stored.id,
      client_signed_report_link: link,
      client_signed_at: new Date().toISOString(),
      client_signed_by_email: user?.email || null,
    };
    const { rows: updatedRows } = await db.query(
      `UPDATE private_purchase_requests
          SET site_inspection = $2::jsonb,
              site_inspection_status = $3,
              site_inspection_ready_for_installation = $4,
              site_inspection_updated_at = now(),
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [purchaseId, JSON.stringify(nextState), nextState.status, Boolean(nextState.ready_for_installation)],
    );
    const updated = updatedRows[0];
    this._applySiteInspectionState(updated);
    if (compliant && updated?.inspection_request_id) {
      markRequestCompleted(updated.inspection_request_id, {
        actorUser: user,
        resultMeta: { source: "private_purchase_site_inspection", result: "compliant", client_signed: true },
      }).catch((err) => logger.warn({ err }, "No se pudo completar la solicitud F.ST-20 (compra privada)"));
    }
    await trackFst07WorkflowDocument({
      sourceType: "private_purchase",
      sourceId: String(updated.id),
      requestId: updated.inspection_request_id || null,
      driveFileId: stored.id,
      driveFolderId: folderId,
      driveLink: link,
      result: previousState.result,
      followUpDate: previousState.follow_up_date || null,
      clientName,
      user,
      metadata: { source_module: "private_purchases", private_purchase_id: updated.id, client_signed: true },
    });
    if (compliant) {
      await this._notifyInspectionStakeholders(purchaseId, updated, user, "F.ST-07 firmado por el cliente. Se habilita instalación/entrega.");
    }
    return updated;
  }

  async _storeInstallationEvidencePhoto(baseFolderId, photo, index = 0) {
    const source = typeof photo === "string" ? { raw: photo } : (photo || {});
    const fileId = source.file_id || source.id || null;
    const link = source.link || source.url || null;
    if (fileId || link) {
      return { file_id: fileId || null, link: link || driveLink(fileId) };
    }

    const rawImage = source.raw || source.base64 || source.data || null;
    if (!rawImage || typeof rawImage !== "string") return null;
    if (!rawImage.startsWith("data:image")) return null;

    const mimeTypeMatch = rawImage.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    const mimeType = mimeTypeMatch?.[1] || "image/png";
    const extension = mimeType.includes("jpeg") ? "jpg" : mimeType.split("/")[1] || "png";
    const base64 = rawImage.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
    if (!base64) return null;

    const evidenceFolder = await ensureFolder("F.ST-14 Evidencias", baseFolderId);
    const fileName = `F.ST-14-evidencia-${Date.now()}-${index + 1}.${extension}`;
    const stored = await uploadBase64File(
      fileName,
      base64,
      mimeType,
      evidenceFolder?.id || baseFolderId,
    );
    return {
      file_id: stored?.id || null,
      link: stored?.webViewLink || (stored?.id ? driveLink(stored.id) : null),
    };
  }

  async updateInstallationWorkflow(
    purchaseId,
    { action, payload = {}, expected_updated_at = null } = {},
    user,
  ) {
    await ensurePrivateSiteInspectionColumns();
    await ensurePrivateInstallationWorkflowColumns();

    const allowedRoles = [
      "tecnico", "ing_servicio",
      "jefe_tecnico",
      "jefe_servicio",
      "jefe_servicio_tecnico",
      "jefe_operaciones",
      "jefe_logistica",
      "logistica",
      "jefe_comercial",
      "acp_comercial",
    ];
    if (!this._hasAnyRoleToken(user, allowedRoles)) {
      const error = new Error("Rol no autorizado para actualizar workflow de instalacion");
      error.status = 403;
      error.code = "FORBIDDEN";
      throw error;
    }

    const normalizedAction = String(action || payload?.action || "")
      .trim()
      .toLowerCase();
    if (!normalizedAction) {
      throw createInstallationWorkflowError("Debe indicar la accion del workflow de instalacion", {
        status: 400,
        code: "INSTALLATION_ACTION_REQUIRED",
      });
    }

    const { rows } = await db.query(
      `SELECT id,
              status,
              updated_at,
              client_snapshot,
              equipment,
              drive_folder_id,
              inspection_request_id,
              inspection_scheduled_date,
              site_inspection,
              site_inspection_ready_for_installation,
              installation_workflow
         FROM private_purchase_requests
        WHERE id = $1
        LIMIT 1`,
      [purchaseId],
    );
    if (!rows.length) {
      throw createInstallationWorkflowError("Solicitud no encontrada", {
        status: 404,
        code: "REQUEST_NOT_FOUND",
      });
    }

    const purchase = rows[0];
    if (expected_updated_at) {
      const expectedMs = new Date(expected_updated_at).getTime();
      const currentMs = new Date(purchase?.updated_at).getTime();
      if (
        Number.isFinite(expectedMs) &&
        Number.isFinite(currentMs) &&
        Math.abs(expectedMs - currentMs) > 1000
      ) {
        throw createInstallationWorkflowError(
          "La solicitud cambió en otra sesión. Refresca e intenta nuevamente.",
          {
            status: 409,
            code: "STALE_REQUEST_STATE",
          },
        );
      }
    }

    const currentWorkflow = normalizeInstallationWorkflowState(
      purchase.installation_workflow || {},
      { equipment: purchase.equipment || [] },
    );
    const snapshot = purchase?.client_snapshot || {};
    const defaultClientName =
      snapshot.commercial_name || snapshot.client_name || snapshot.name || "Cliente";
    const defaultAddress = snapshot.shipping_address || snapshot.address || null;
    const defaultContactName = snapshot.shipping_contact_name || snapshot.contact_name || null;
    const defaultContactPhone = snapshot.shipping_phone || snapshot.shipping_cellphone || snapshot.phone || null;

    let nextWorkflow = currentWorkflow;
    if (normalizedAction === "dispatch_request") {
      nextWorkflow = buildDispatchRequestPatch({
        workflow: currentWorkflow,
        payload,
        user,
        defaults: {
          client_name: defaultClientName,
          client_address: defaultAddress,
          contact_name: defaultContactName,
          contact_phone: defaultContactPhone,
        },
      });
    } else if (normalizedAction === "logistics_validation") {
      nextWorkflow = buildLogisticsValidationPatch({ workflow: currentWorkflow, payload, user });
    } else if (normalizedAction === "visual_inspection_fst14") {
      const canVisualInspect = this._hasAnyRoleToken(user, [
        "tecnico", "ing_servicio",
        "jefe_tecnico",
        "jefe_servicio",
        "jefe_servicio_tecnico",
      ]);
      if (!canVisualInspect) {
        throw createInstallationWorkflowError("Solo el equipo tecnico puede registrar F.ST-14", {
          status: 403,
          code: "FORBIDDEN",
        });
      }

      const baseFolderId = await this._ensureDriveFolder(
        purchaseId,
        purchase.client_snapshot,
        purchase.drive_folder_id,
      );
      const installationFolder = await ensureFolder("Instalación y entrega", baseFolderId);
      const reportFolder = await ensureFolder("F.ST-14", installationFolder?.id || baseFolderId);

      const photoPayload = Array.isArray(payload.photos) ? payload.photos : [];
      const storedPhotos = [];
      for (let i = 0; i < photoPayload.length; i += 1) {
         
        const stored = await this._storeInstallationEvidencePhoto(baseFolderId, photoPayload[i], i);
        if (stored) storedPhotos.push(stored);
      }

      const technicalName =
        user?.fullname || user?.name || user?.email || "Tecnico";
      const logisticsValidatorName =
        currentWorkflow?.logistics_validation?.validated_by_email ||
        currentWorkflow?.logistics_validation?.validated_by ||
        "Pendiente";
      const equipmentName = Array.isArray(purchase?.equipment)
        ? purchase.equipment.map((item) => item?.name || item?.label || item?.sku).filter(Boolean).join(", ")
        : null;

      const { buffer: fst14Buffer, generatedAt } = await generateFst14PdfBuffer({
        clientName: defaultClientName,
        clientAddress: defaultAddress,
        equipmentName: equipmentName || "Equipo",
        equipment: purchase.equipment || [],
        serialNumber: purchase?.extra?.serial_number || null,
        inspectionDate: payload.inspection_date || new Date().toISOString(),
        responsibleName: technicalName,
        logisticsValidatorName,
        dispatchRequiredDate: currentWorkflow?.dispatch_request?.required_date || null,
        guideReference:
          payload.guide_reference ||
          currentWorkflow?.logistics_validation?.guide_reference ||
          null,
        proformaReference:
          payload.proforma_reference ||
          currentWorkflow?.logistics_validation?.proforma_reference ||
          null,
        checklist: payload.checklist || {},
        findings: payload.findings || "",
        correctiveActions: payload.corrective_actions || "",
        logisticsChainNotes: payload.logistics_chain_notes || "",
        result: payload.result || "pass",
        photos: storedPhotos,
        isPreinstallation: true,
        isCu: Boolean(currentWorkflow?.cu_flow?.is_cu),
      });

      const fst14FileName = buildFst14FileName({
        clientName: defaultClientName,
        generatedAt: new Date(generatedAt),
      });
      const storedReport = await uploadBase64File(
        fst14FileName,
        fst14Buffer.toString("base64"),
        "application/pdf",
        reportFolder?.id || baseFolderId,
      );
      const reportFileId = storedReport?.id || null;
      if (!reportFileId) {
        throw createInstallationWorkflowError("No se pudo almacenar F.ST-14 en Drive", {
          status: 500,
          code: "FST14_REPORT_STORE_FAILED",
        });
      }
      const reportLink =
        storedReport?.webViewLink || (reportFileId ? driveLink(reportFileId) : null);

      nextWorkflow = buildVisualReceptionPatch({
        workflow: currentWorkflow,
        payload: {
          ...payload,
          photos: storedPhotos,
        },
        user,
        report: {
          file_id: reportFileId,
          link: reportLink,
          generated_at: generatedAt,
        },
      });

      await trackFst14WorkflowDocument({
        sourceType: "private_purchase",
        sourceId: String(purchaseId),
        requestId: purchase.inspection_request_id || null,
        driveFileId: reportFileId,
        driveFolderId: reportFolder?.id || baseFolderId || null,
        driveLink: reportLink,
        clientName: defaultClientName,
        equipmentName: equipmentName || null,
        user,
        metadata: {
          source_module: "private_purchases",
          private_purchase_id: purchaseId,
          result: nextWorkflow?.visual_reception?.result || null,
        },
      });
    } else if (normalizedAction === "complete_fst14_installation") {
      const canCompleteInstallation = this._hasAnyRoleToken(user, [
        "tecnico", "ing_servicio", "esp_app",
        "jefe_tecnico", "jefe_servicio", "jefe_servicio_tecnico",
      ]);
      if (!canCompleteInstallation) {
        throw createInstallationWorkflowError("Solo el equipo tecnico puede completar F.ST-14", {
          status: 403,
          code: "FORBIDDEN",
        });
      }
      if (currentWorkflow.visual_reception.status !== "completed") {
        throw createInstallationWorkflowError(
          "Debe completar la recepcion visual F.ST-14 antes de cerrar la instalacion",
          { status: 409, code: "FST14_PHASE1_REQUIRED" },
        );
      }
      const finalDeliveryActId =
        purchase.delivery_act_document_id || currentWorkflow.delivery_act?.final_file_id;
      if (!finalDeliveryActId) {
        throw createInstallationWorkflowError(
          "Debe cargar el F.ST-10 final firmado antes de completar F.ST-14",
          { status: 409, code: "FST10_FINAL_REQUIRED" },
        );
      }

      const baseFolderId = await this._ensureDriveFolder(
        purchaseId,
        purchase.client_snapshot,
        purchase.drive_folder_id,
      );
      const installationFolder = await ensureFolder("Instalación y entrega", baseFolderId);
      const reportFolder = await ensureFolder("F.ST-14", installationFolder?.id || baseFolderId);
      const technicalName = this._formatUserName(user) || user?.email || "Tecnico";
      const completedAt = new Date().toISOString();
      // Fotos subidas desde el formulario → carpeta F.ST-14; el informe las inserta como imagen.
      const photoFields = await uploadFst14Photos(payload, reportFolder?.id || baseFolderId);
      const { reception_photo: _rp, equipment_condition_photo: _ec, installed_equipment_photo: _ie, ...payloadFields } = payload;
      const completionPayload = { ...payloadFields, ...photoFields };
      const installationCompletion = {
        ...completionPayload,
        status: "completed",
        completed_at: completedAt,
        completed_by_name: technicalName,
      };
      const equipmentName = Array.isArray(purchase.equipment)
        ? purchase.equipment.map((item) => item?.equipment_name || item?.name || item?.label || item?.sku).filter(Boolean).join(", ")
        : "Equipo";
      const { buffer: finalBuffer, generatedAt } = await generateFst14PdfBuffer({
        clientName: defaultClientName,
        orderReference: purchase.delivery_act_number || null,
        equipmentName,
        equipment: purchase.equipment || [],
        inspectionDate: completedAt,
        responsibleName: technicalName,
        guideReference: currentWorkflow.logistics_validation?.guide_reference,
        proformaReference: currentWorkflow.logistics_validation?.proforma_reference,
        logisticsChainNotes: currentWorkflow.visual_reception?.logistics_chain_notes,
        checklist: currentWorkflow.visual_reception?.checklist || {},
        isCu: Boolean(currentWorkflow.cu_flow?.is_cu),
        installationCompletion,
      });
      const baseFileName = buildFst14FileName({
        clientName: defaultClientName,
        generatedAt: new Date(generatedAt),
      });
      const storedFinalReport = await uploadBase64File(
        baseFileName.replace(/\.pdf$/i, " - FINAL.pdf"),
        finalBuffer.toString("base64"),
        "application/pdf",
        reportFolder?.id || baseFolderId,
      );
      const finalReportFileId = storedFinalReport?.id || null;
      if (!finalReportFileId) {
        throw createInstallationWorkflowError("No se pudo almacenar el F.ST-14 final en Drive", {
          status: 500,
          code: "FST14_FINAL_REPORT_STORE_FAILED",
        });
      }
      const finalReportLink = storedFinalReport?.webViewLink || driveLink(finalReportFileId);
      nextWorkflow = buildInstallationCompletionPatch({
        workflow: {
          ...currentWorkflow,
          delivery_act: {
            ...currentWorkflow.delivery_act,
            final_file_id: finalDeliveryActId,
            final_link: currentWorkflow.delivery_act?.final_link || driveLink(finalDeliveryActId),
          },
        },
        payload: completionPayload,
        user,
        report: {
          file_id: finalReportFileId,
          link: finalReportLink,
          generated_at: generatedAt,
        },
      });
      await trackFst14WorkflowDocument({
        sourceType: "private_purchase",
        sourceId: String(purchaseId),
        requestId: purchase.inspection_request_id || null,
        driveFileId: finalReportFileId,
        driveFolderId: reportFolder?.id || baseFolderId || null,
        driveLink: finalReportLink,
        clientName: defaultClientName,
        equipmentName,
        user,
        metadata: {
          source_module: "private_purchases",
          private_purchase_id: purchaseId,
          phase: "installation_completion",
          delivery_act_document_id: finalDeliveryActId,
        },
      });
    } else if (normalizedAction === "verification_decision") {
      const canDecideVerification = this._hasAnyRoleToken(user, [
        "jefe_tecnico",
        "jefe_servicio",
        "jefe_servicio_tecnico",
      ]);
      if (!canDecideVerification) {
        throw createInstallationWorkflowError(
          "Solo jefatura tecnica puede decidir si aplica verificacion",
          {
            status: 403,
            code: "FORBIDDEN",
          },
        );
      }
      nextWorkflow = buildVerificationDecisionPatch({
        workflow: currentWorkflow,
        payload,
        user,
      });
    } else if (normalizedAction === "verification_remediation_review") {
      nextWorkflow = buildVerificationRemediationPatch({
        workflow: currentWorkflow,
        payload,
        user,
      });
    } else if (normalizedAction === "verification_attempt") {
      // Registra un intento del ciclo de verificacion F.ST-09 (solo aplica si
      // verification_decision.applies === true). appendVerificationAttempt ya
      // estaba implementado en installationWorkflow.service.js pero nunca se
      // conecto a ninguna accion -- no habia forma de registrar un intento.
      const canRegisterVerification = this._hasAnyRoleToken(user, [
        "tecnico", "ing_servicio",
        "jefe_tecnico",
        "jefe_servicio",
        "jefe_servicio_tecnico",
      ]);
      if (!canRegisterVerification) {
        throw createInstallationWorkflowError("Solo el equipo tecnico puede registrar la verificacion F.ST-09", {
          status: 403,
          code: "FORBIDDEN",
        });
      }

      let attemptFileId = payload.document_file_id || payload.file_id || null;
      let attemptFileLink = payload.document_link || payload.link || null;
      if (!attemptFileId && payload.file_base64 && payload.file_name) {
        const baseFolderId = await this._ensureDriveFolder(
          purchaseId,
          purchase.client_snapshot,
          purchase.drive_folder_id,
        );
        const installationFolder = await ensureFolder("Instalacion y entrega", baseFolderId);
        const verificationFolder = await ensureFolder("F.ST-09", installationFolder?.id || baseFolderId);
        const stored = await uploadBase64File(
          payload.file_name,
          String(payload.file_base64).includes(",")
            ? String(payload.file_base64).split(",")[1]
            : String(payload.file_base64),
          payload.mime_type || "application/pdf",
          verificationFolder?.id || baseFolderId,
        );
        attemptFileId = stored?.id || null;
        attemptFileLink = stored?.webViewLink || (attemptFileId ? driveLink(attemptFileId) : null);
      }

      nextWorkflow = appendVerificationAttempt({
        workflow: currentWorkflow,
        payload,
        user,
        document: { file_id: attemptFileId, link: attemptFileLink },
      });
    } else if (normalizedAction === "cu_provider_report") {
      let fileId = payload.provider_repair_report_file_id || payload.file_id || null;
      let link = payload.provider_repair_report_link || payload.link || null;
      if (!fileId && payload.file_base64 && payload.file_name) {
        const baseFolderId = await this._ensureDriveFolder(
          purchaseId,
          purchase.client_snapshot,
          purchase.drive_folder_id,
        );
        const cuFolder = await ensureFolder("CU Reportes proveedor", baseFolderId);
        const stored = await uploadBase64File(
          payload.file_name,
          String(payload.file_base64).includes(",")
            ? String(payload.file_base64).split(",")[1]
            : String(payload.file_base64),
          payload.mime_type || "application/pdf",
          cuFolder?.id || baseFolderId,
        );
        fileId = stored?.id || null;
        link = stored?.webViewLink || (fileId ? driveLink(fileId) : null);
      }
      nextWorkflow = buildCuProviderReportPatch({
        workflow: currentWorkflow,
        payload: {
          ...payload,
          provider_repair_report_file_id: fileId,
          provider_repair_report_link: link,
        },
        user,
      });
    } else {
      throw createInstallationWorkflowError("Accion de workflow de instalacion no soportada", {
        status: 400,
        code: "INSTALLATION_ACTION_INVALID",
        details: { action: normalizedAction },
      });
    }

    nextWorkflow = enrichInstallationWorkflowWithGate({
      workflow: nextWorkflow,
      siteReady: Boolean(this._parseSiteInspectionState(purchase).ready_for_installation),
      requiresSiteInspection: Boolean(purchase?.inspection_request_id || purchase?.inspection_scheduled_date),
    });

    const { rows: updatedRows } = await db.query(
      `UPDATE private_purchase_requests
          SET installation_workflow = $2::jsonb,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [purchaseId, JSON.stringify(nextWorkflow)],
    );

    const updated = updatedRows[0] || purchase;
    this._applySiteInspectionState(updated);
    this._applyInstallationWorkflowState(updated);
    return updated;
  }

  async _createDeliveryActLegalCopies({
    actaNumber,
    sourceFileId,
    destinationFolderId,
    user,
  }) {
    if (!sourceFileId || !destinationFolderId) {
      return {
        internal_copy_file_id: null,
        internal_copy_link: null,
        client_copy_file_id: null,
        client_copy_link: null,
      };
    }

    const makeCopy = async (name) => {
      try {
        const { data } = await drive.files.copy({
          fileId: sourceFileId,
          requestBody: {
            name,
            parents: [destinationFolderId],
          },
          supportsAllDrives: true,
        });
        return {
          file_id: data?.id || null,
          link: data?.webViewLink || (data?.id ? driveLink(data.id) : null),
        };
      } catch (error) {
        logger.warn({ error, sourceFileId, destinationFolderId, name }, "No se pudo crear copia legalizada de F.ST-10");
        return { file_id: null, link: null };
      }
    };

    const internalCopy = await makeCopy(`ACTA-ENTREGA-${actaNumber}-COPIA-INTERNA.pdf`);
    const clientCopy = await makeCopy(`ACTA-ENTREGA-${actaNumber}-COPIA-CLIENTE.pdf`);

    return {
      internal_copy_file_id: internalCopy.file_id,
      internal_copy_link: internalCopy.link,
      client_copy_file_id: clientCopy.file_id,
      client_copy_link: clientCopy.link,
      legalized_at: new Date().toISOString(),
      legalized_by: Number.isFinite(Number(user?.id)) ? Number(user.id) : null,
      legalized_by_email: user?.email || null,
    };
  }

  async uploadDeliveryGuides(purchaseId, { guides = [] } = {}, user) {
    const canExecute = this._hasAnyRoleToken(user, ['jefe_logistica', 'logistica', 'jefe_comercial', 'gerencia', 'acp_comercial']);
    if (!canExecute) {
      const error = new Error('Solo logistica puede subir guias de entrega');
      error.status = 403;
      error.code = 'ROLE_NOT_ALLOWED';
      throw error;
    }

    if (!Array.isArray(guides) || guides.length === 0) {
      const error = new Error('Debe adjuntar al menos una guia');
      error.status = 400;
      throw error;
    }

    const { rows } = await db.query(
      'SELECT delivery_guides_json, client_snapshot, drive_folder_id FROM private_purchase_requests WHERE id = $1',
      [purchaseId]
    );

    if (!rows.length) {
      throw new Error('Solicitud no encontrada');
    }

    const baseFolderId = await this._ensureDriveFolder(purchaseId, rows[0].client_snapshot, rows[0].drive_folder_id);
    const targetFolder = await ensureFolder('Guias de despacho', baseFolderId);

    const storedGuides = [];
    for (const guide of guides) {
      const fileName = guide?.file_name || guide?.name;
      let base64 = guide?.file_base64 || guide?.base64 || '';
      const mimeType = guide?.mime_type || guide?.mimeType || 'application/pdf';

      if (base64.includes(',')) {
        base64 = base64.split(',')[1] || '';
      }

      if (!fileName || !base64) {
        const error = new Error('Archivo de guia incompleto');
        error.status = 400;
        throw error;
      }

      const stored = await uploadBase64File(fileName, base64, mimeType, targetFolder?.id || baseFolderId);
      storedGuides.push({
        file_id: stored.id,
        file_name: fileName,
        uploaded_at: new Date().toISOString(),
        uploaded_by: user?.id || null
      });
    }

    const existingGuides = Array.isArray(rows[0].delivery_guides_json) ? rows[0].delivery_guides_json : [];
    const updatedGuides = existingGuides.concat(storedGuides);

    const { rows: updatedRows } = await db.query(
      `UPDATE private_purchase_requests
         SET delivery_guides_json = $1,
             delivery_guides_uploaded_at = NOW(),
             updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [JSON.stringify(updatedGuides), purchaseId]
    );

    return updatedRows[0];
  }

  /**
   * Listar todas las solicitudes con filtros opcionales
   */
  async listAll(user, filters = {}) {
    await ensurePrivateSiteInspectionColumns();
    await ensurePrivateInstallationWorkflowColumns();
    let whereClause = '1=1';
    let params = [];
    let paramIndex = 1;

    // Aplicar filtros básicos
    const normalizedStatusFilter = this._normalizeStatusFilter(filters.status);
    if (normalizedStatusFilter) {
      whereClause += ` AND status = $${paramIndex}`;
      params.push(normalizedStatusFilter);
      paramIndex++;
    }

    if (filters.offer_kind) {
      const normalizedFilterOfferKind = this._normalizeOfferKind(filters.offer_kind, { allowLegacyAlias: true });
      if (!normalizedFilterOfferKind) {
        return [];
      }
      whereClause += ` AND offer_kind = $${paramIndex}`;
      params.push(normalizedFilterOfferKind);
      paramIndex++;
    }

    if (filters.created_by) {
      whereClause += ` AND created_by = $${paramIndex}`;
      params.push(filters.created_by);
      paramIndex++;
    }

    // Aplicar filtros de fecha
    if (filters.date_from) {
      whereClause += ` AND created_at >= $${paramIndex}`;
      params.push(filters.date_from);
      paramIndex++;
    }

    if (filters.date_to) {
      whereClause += ` AND created_at <= $${paramIndex}`;
      params.push(filters.date_to);
      paramIndex++;
    }

    const query = `
      SELECT
        p.id,
        p.client_snapshot,
        p.equipment,
        p.status,
        p.offer_kind,
        p.business_case_id,
        p.client_request_id,
        p.client_approved_at,
        p.offer_valid_until,
        p.created_at,
        p.updated_at,
        p.created_by,
        p.created_by_email,
        p.notes,
        p.offer_document_id,
        p.offer_signed_document_id,
        p.offer_signed_uploaded_at,
        p.contract_document_id,
        p.contract_client_signed_document_id,
        p.contract_client_signed_uploaded_at,
        p.contract_signed_document_id,
        p.contract_signed_uploaded_at,
        p.manager_contract_decision,
        p.manager_contract_decision_at,
        p.manager_contract_decision_by,
        p.delivery_act_document_id,
        p.delivery_act_draft_document_id,
        p.delivery_act_logistics_signed_document_id,
        p.delivery_act_assigned_to_user_id,
        p.delivery_act_assigned_to_email,
        p.delivery_act_assigned_to_name,
        p.delivery_act_assigned_at,
        p.delivery_act_assigned_by,
        p.delivery_act_logistics_signed_at,
        p.delivery_act_logistics_signed_by,
        p.delivery_start_at,
        p.delivery_end_at,
        p.delivery_notes,
        p.delivery_guides_json,
        p.delivery_guides_uploaded_at,
        p.comodato_document_id,
        p.client_registered_at,
        p.provider_email,
        p.availability_request_notes,
        p.availability_email_sent_at,
        p.availability_email_file_id,
        p.provider_response,
        p.provider_response_at,
        p.reservation_email_sent_at,
        p.reservation_email_file_id,
        p.reservation_calendar_event_id,
        p.reservation_calendar_event_link,
        p.includes_starter_kit,
        p.operations_notes,
        p.estimated_arrival_at,
        p.estimated_arrival_updated_at,
        p.equipment_arrived_at,
        p.equipment_arrived_by,
        p.dispatch_items_json,
        p.dispatch_notes,
        p.inspection_request_id,
        p.inspection_acta_document_id,
        p.inspection_requested_at,
        p.inspection_min_date,
        p.inspection_max_date,
        p.inspection_proposed_date,
        p.inspection_proposed_notes,
        p.inspection_proposed_at,
        p.inspection_proposed_by,
        p.inspection_proposed_by_email,
        p.inspection_coordination_status,
        p.inspection_review_notes,
        p.inspection_reviewed_at,
        p.inspection_reviewed_by,
        p.inspection_reviewed_by_email,
        p.inspection_scheduled_date,
        p.inspection_coordination_notes,
        p.inspection_coordinated_at,
        p.inspection_coordinated_by,
        p.inspection_coordinated_by_email,
        p.site_inspection,
        p.site_inspection_status,
        p.site_inspection_result,
        p.site_inspection_follow_up_date,
        p.site_inspection_report_document_id,
        p.site_inspection_report_link,
        p.site_inspection_report_generated_at,
        p.site_inspection_ready_for_installation,
        p.site_inspection_requires_reinspection,
        p.site_inspection_updated_at,
        p.site_inspection_updated_by,
        p.site_inspection_updated_by_email,
        p.installation_workflow,
        COALESCE(u_creator.fullname, u_creator.name) AS created_by_name,
        COALESCE(u_manager.fullname, u_manager.name) AS manager_contract_decision_by_name
      FROM private_purchase_requests p
      LEFT JOIN users u_creator ON u_creator.id = p.created_by
      LEFT JOIN users u_manager ON u_manager.id = p.manager_contract_decision_by
      WHERE ${whereClause}
      ORDER BY p.created_at DESC
    `;

    const { rows } = await db.query(query, params);
    this._normalizeOfferKindsInRows(rows);
    this._attachSiteInspectionState(rows);
    this._attachInstallationWorkflowState(rows);
    await this._attachClientRequestSnapshot(rows);
    await this._attachChecklistState(rows);
    return rows;
  }

  /**
   * Obtener estadísticas por rol
   */
  async getStatsByRole(user, role) {
    let statusFilter = '';

    switch (role) {
      case 'comercial':
        statusFilter = `WHERE created_by = ${user.id}`;
        break;

      case 'backoffice_comercial':
        statusFilter = `WHERE status IN ('${PRIVATE_PURCHASE_STATES.PENDING_BACKOFFICE}', '${PRIVATE_PURCHASE_STATES.OFFER_SENT}', '${PRIVATE_PURCHASE_STATES.PENDING_MANAGER_SIGNATURE}', '${PRIVATE_PURCHASE_STATES.PENDING_CLIENT_SIGNATURE}', '${PRIVATE_PURCHASE_STATES.OFFER_SIGNED}', '${PRIVATE_PURCHASE_STATES.OFFER_REJECTED_BY_COMMERCIAL}', '${PRIVATE_PURCHASE_STATES.PRICE_IMPROVEMENT_REQUESTED}', '${PRIVATE_PURCHASE_STATES.CLIENT_REGISTERED}', '${PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_CLIENT_SIGNATURE}', '${PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL}', '${PRIVATE_PURCHASE_STATES.CONTRACT_REJECTED}')`;
        break;

      case 'gerencia_general':
        statusFilter = `WHERE status = '${PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL}'`;
        break;

      case 'jefe_operaciones':
        statusFilter = `WHERE status IN ('${PRIVATE_PURCHASE_STATES.CONTRACT_AVAILABLE}', '${PRIVATE_PURCHASE_STATES.DELIVERY_DATES_REQUESTED}', '${PRIVATE_PURCHASE_STATES.DELIVERY_DATES_SUBMITTED}', '${PRIVATE_PURCHASE_STATES.CALENDAR_EVENTS_CREATED}', '${PRIVATE_PURCHASE_STATES.WAITING_DISPATCH}', '${PRIVATE_PURCHASE_STATES.DISPATCH_READY}', '${PRIVATE_PURCHASE_STATES.DELIVERY_ACT_DRAFT_READY}', '${PRIVATE_PURCHASE_STATES.DELIVERY_ACT_TECH_ASSIGNED}', '${PRIVATE_PURCHASE_STATES.DELIVERY_ACT_LOGISTICS_SIGNED}', '${PRIVATE_PURCHASE_STATES.DELIVERY_ACT_GENERATED}')`;
        break;

      case 'jefe_logistica':
        statusFilter = `WHERE status IN ('${PRIVATE_PURCHASE_STATES.DELIVERY_DATES_SUBMITTED}', '${PRIVATE_PURCHASE_STATES.WAITING_DISPATCH}', '${PRIVATE_PURCHASE_STATES.DISPATCH_READY}', '${PRIVATE_PURCHASE_STATES.DELIVERY_ACT_DRAFT_READY}', '${PRIVATE_PURCHASE_STATES.DELIVERY_ACT_TECH_ASSIGNED}', '${PRIVATE_PURCHASE_STATES.DELIVERY_ACT_LOGISTICS_SIGNED}', '${PRIVATE_PURCHASE_STATES.DELIVERY_ACT_GENERATED}')`;
        break;
    }

    const query = `
      SELECT
        COUNT(*) as total,
        COUNT(CASE WHEN status = '${PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL}' THEN 1 END) as pending_approval,
        COUNT(CASE WHEN status = '${PRIVATE_PURCHASE_STATES.DELIVERY_DATES_REQUESTED}' THEN 1 END) as pending_delivery,
        COUNT(CASE WHEN status = '${PRIVATE_PURCHASE_STATES.WAITING_DISPATCH}' THEN 1 END) as preparing_dispatch,
        COUNT(CASE WHEN status = '${PRIVATE_PURCHASE_STATES.DISPATCH_READY}' THEN 1 END) as ready_for_delivery,
        COUNT(CASE WHEN created_at >= NOW() - INTERVAL '7 days' THEN 1 END) as last_week
      FROM private_purchase_requests
      ${statusFilter}
    `;

    const { rows } = await db.query(query);
    return rows[0];
  }

  /**
   * Consultar estado de aprobación de cliente
   */
  async checkClientApprovalStatus(clientData, purchase = {}) {
    const clientRequestId =
      purchase?.client_request_id ||
      clientData?.registered_client_id ||
      clientData?.client_request_id ||
      null;

    logger.debug('[CLIENT_APPROVAL_CHECK] Iniciando consulta de aprobacion para cliente:', {
      clientData,
      clientRequestId,
      hasName: !!clientData?.name,
      hasCommercialName: !!clientData?.commercial_name,
      hasRucCedula: !!clientData?.ruc_cedula,
      hasClientIdentifier: !!clientData?.client_identifier
    });

    if (clientRequestId) {
      logger.debug('[CLIENT_APPROVAL_CHECK] Buscando cliente aprobado por ID:', {
        clientRequestId
      });
      const { rows: clientRows } = await db.query(
        `SELECT id, status, commercial_name, ruc_cedula, created_at
           FROM client_requests
          WHERE id = $1
            AND status = 'approved'
          LIMIT 1`,
        [clientRequestId]
      );

      if (clientRows.length > 0) {
        const approvedClient = clientRows[0];
        logger.debug('[CLIENT_APPROVAL_CHECK] OK Cliente aprobado encontrado por ID:', {
          clientId: approvedClient.id,
          commercialName: approvedClient.commercial_name,
          rucCedula: approvedClient.ruc_cedula,
          approvedAt: approvedClient.created_at
        });
        return {
          isApproved: true,
          clientId: approvedClient.id,
          approvedAt: approvedClient.created_at,
          commercialName: approvedClient.commercial_name,
          rucCedula: approvedClient.ruc_cedula
        };
      }

      logger.debug('[CLIENT_APPROVAL_CHECK] ERROR Cliente no aprobado para ID:', {
        clientRequestId
      });
    }

    const nameValue = clientData?.commercial_name || clientData?.name || '';
    const rucValue = clientData?.ruc_cedula || clientData?.client_identifier || '';
    if (!nameValue && !rucValue) {
      logger.debug('[CLIENT_APPROVAL_CHECK] ERROR Datos del cliente incompletos');
      return { isApproved: false, message: 'Datos del cliente incompletos' };
    }

    try {
      const commercialName = nameValue;
      const rucCedula = rucValue;

      logger.debug('[CLIENT_APPROVAL_CHECK] Buscando cliente aprobado con:', {
        commercialName,
        rucCedula
      });

      const clientValidationQuery = `
        SELECT id, status, commercial_name, ruc_cedula, created_at
        FROM client_requests
        WHERE status = 'approved'
        AND (
          commercial_name = $1
          OR (ruc_cedula = $2 AND ruc_cedula IS NOT NULL)
        )
        ORDER BY created_at DESC
        LIMIT 1
      `;

      logger.debug('[CLIENT_APPROVAL_CHECK] Ejecutando query:', {
        query: clientValidationQuery,
        params: [commercialName, rucCedula]
      });

      const { rows } = await db.query(clientValidationQuery, [
        commercialName,
        rucCedula
      ]);

      logger.debug('[CLIENT_APPROVAL_CHECK] Resultado de query:', {
        rowsCount: rows.length,
        firstRow: rows[0] || null
      });

      if (rows.length > 0) {
        const approvedClient = rows[0];
        logger.debug('[CLIENT_APPROVAL_CHECK] OK Cliente aprobado encontrado:', {
          clientId: approvedClient.id,
          commercialName: approvedClient.commercial_name,
          rucCedula: approvedClient.ruc_cedula,
          approvedAt: approvedClient.created_at
        });

        return {
          isApproved: true,
          clientId: approvedClient.id,
          approvedAt: approvedClient.created_at,
          commercialName: approvedClient.commercial_name,
          rucCedula: approvedClient.ruc_cedula
        };
      }

      logger.debug('[CLIENT_APPROVAL_CHECK] ERROR Cliente no encontrado como aprobado');
      return {
        isApproved: false,
        message: 'Cliente pendiente de aprobacion por backoffice'
      };
    } catch (error) {
      logger.error('[CLIENT_APPROVAL_CHECK] ERROR Error consultando aprobacion:', error);
      return {
        isApproved: false,
        message: 'Error consultando estado de aprobacion',
        error: error.message
      };
    }
  }

  async _autoResolveClientRegistration(rows = [], user) {
    if (!Array.isArray(rows) || rows.length === 0) return rows;

    const targets = rows.filter((row) =>
      !row.client_registered_at &&
      (row.status === PRIVATE_PURCHASE_STATES.OFFER_SIGNED ||
        row.status === PRIVATE_PURCHASE_STATES.CLIENT_REGISTRATION_REQUESTED)
    );

    for (const row of targets) {
      try {
        const approval = await this.checkClientApprovalStatus(row.client_snapshot || {}, row);
        if (approval?.isApproved) {
          const updated = await this.updateClientRegistration(row.id, approval.clientId, user);
          Object.assign(row, updated);
          continue;
        }

        if (row.status !== PRIVATE_PURCHASE_STATES.CLIENT_REGISTRATION_REQUESTED) {
          await this.transitionState(
            row.id,
            PRIVATE_PURCHASE_STATES.CLIENT_REGISTRATION_REQUESTED,
            user,
            'Cliente no registrado, solicitar registro'
          );
          row.status = PRIVATE_PURCHASE_STATES.CLIENT_REGISTRATION_REQUESTED;
        }
      } catch (error) {
        logger.warn('[FLOW_PRIVADA][BE][CLIENT_SYNC][WARN]', {
          purchaseId: row.id,
          error: error.message
        });
      }
    }

    return rows;
  }

  _formatUserName(user) {
    return user?.fullname || user?.name || user?.email || 'Usuario';
  }

  _normalizeObservations(input) {
    if (Array.isArray(input)) {
      return input.map((entry) => String(entry || '').trim()).filter(Boolean).slice(0, 3);
    }
    if (!input) return [];
    return String(input)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 3);
  }

  _toSafeInt(value) {
    if (value === undefined || value === null) return null;
    const digits = String(value).trim().replace(/[^\d-]/g, '');
    if (digits === '') return null;
    const num = Number(digits);
    if (!Number.isFinite(num) || num > 2147483647 || num < -2147483648) {
      return null;
    }
    return num;
  }

  _getSnapshotSources(snapshot) {
    return [
      snapshot,
      snapshot?.client_data,
      snapshot?.client_request,
      snapshot?.client,
      snapshot?.data
    ];
  }

  _resolveSnapshotValue(snapshot, keys = []) {
    const sources = this._getSnapshotSources(snapshot);
    for (const key of keys) {
      for (const source of sources) {
        const value = source?.[key];
        if (value !== undefined && value !== null && String(value).trim() !== '') {
          return value;
        }
      }
    }
    return '';
  }

  async _getClientRequestData(clientRequestId) {
    if (!clientRequestId) return null;
    const { rows } = await db.query(
      `SELECT
          id,
          commercial_name,
          ruc_cedula,
          establishment_name,
          establishment_address,
          establishment_phone,
          shipping_contact_name,
          shipping_address,
          shipping_phone,
          shipping_delivery_hours
       FROM client_requests
       WHERE id = $1`,
      [clientRequestId]
    );
    return rows[0] || null;
  }

  async _attachClientRequestSnapshot(rows = []) {
    const list = Array.isArray(rows) ? rows : [rows];
    const ids = [];

    for (const row of list) {
      const snapshot = row?.client_snapshot || {};
      const clientRequestId =
        row?.client_request_id ||
        snapshot?.registered_client_id ||
        snapshot?.client_request_id ||
        null;
      const numericId = Number(clientRequestId);
      if (Number.isFinite(numericId)) {
        ids.push(numericId);
      }
    }

    if (!ids.length) return rows;

    const { rows: clientRows } = await db.query(
      `SELECT
          id,
          status,
          approved_at,
          commercial_name,
          ruc_cedula,
          client_email,
          establishment_name,
          establishment_address,
          establishment_phone,
          establishment_cellphone,
          shipping_contact_name,
          shipping_address,
          shipping_phone,
          shipping_delivery_hours
       FROM client_requests
       WHERE id = ANY($1::int[])`,
      [Array.from(new Set(ids))]
    );

    const clientMap = new Map(clientRows.map((row) => [row.id, row]));

    for (const row of list) {
      const snapshot = row?.client_snapshot || {};
      const clientRequestId =
        row?.client_request_id ||
        snapshot?.registered_client_id ||
        snapshot?.client_request_id ||
        null;
      const numericId = Number(clientRequestId);
      if (!Number.isFinite(numericId)) continue;
      const clientData = clientMap.get(numericId);
      if (!clientData) continue;
      row.client_snapshot = {
        ...snapshot,
        client_request: clientData
      };
    }

    return rows;
  }

  _extractClientRequestIdFromRow(row = {}) {
    const snapshot = row?.client_snapshot || {};
    const candidate =
      row?.client_request_id ||
      snapshot?.registered_client_id ||
      snapshot?.client_request_id ||
      snapshot?.client_request?.id ||
      null;
    const numeric = Number(candidate);
    return Number.isFinite(numeric) ? numeric : null;
  }

  _getChecklistActionByStatus(row = {}) {
    const status = String(row?.status || "");
    const isComodato = row?.offer_kind === "comodato";

    switch (status) {
      case PRIVATE_PURCHASE_STATES.PENDING_BACKOFFICE:
        return {
          action: "request_acp_availability",
          action_label: "Solicitar disponibilidad al ACP",
          requirements: ["client_data_complete", "equipment_defined"],
        };
      case PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_REQUESTED:
        return {
          action: "register_provider_response",
          action_label: "Registrar respuesta del proveedor",
          requirements: ["availability_email_sent", "provider_response_registered"],
        };
      case PRIVATE_PURCHASE_STATES.ACP_AVAILABILITY_CONFIRMED:
        return {
          action: "send_offer",
          action_label: "Enviar oferta al cliente",
          requirements: isComodato
            ? ["provider_response_registered", "business_case_created"]
            : ["provider_response_registered"],
        };
      case PRIVATE_PURCHASE_STATES.OFFER_SENT:
      case PRIVATE_PURCHASE_STATES.PENDING_CLIENT_SIGNATURE:
        return {
          action: "upload_signed_offer",
          action_label: "Subir oferta firmada del cliente",
          requirements: ["offer_uploaded", "signed_offer_uploaded"],
        };
      case PRIVATE_PURCHASE_STATES.OFFER_SIGNED:
        return {
          action: "request_client_registration",
          action_label: "Solicitar registro del cliente",
          requirements: ["signed_offer_uploaded"],
        };
      case PRIVATE_PURCHASE_STATES.CLIENT_REGISTRATION_REQUESTED:
        return {
          action: "wait_client_registration",
          action_label: "Esperar aprobación del registro del cliente",
          requirements: ["client_registered"],
        };
      case PRIVATE_PURCHASE_STATES.CLIENT_REGISTERED:
        return {
          action: "auto_inspection_creation",
          action_label: "Generación automática de inspección",
          requirements: ["client_registered", "inspection_requested", "inspection_window_defined"],
        };
      case PRIVATE_PURCHASE_STATES.INSPECTION_REQUESTED:
        return {
          action: "coordinate_inspection_then_upload_contract",
          action_label: "Coordinar inspección y subir contrato borrador",
          requirements: [
            "inspection_requested",
            "inspection_window_defined",
            "inspection_date_coordinated",
            "contract_draft_uploaded",
          ],
        };
      case PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_CLIENT_SIGNATURE:
        return {
          action: "upload_client_signed_contract",
          action_label: "Subir contrato firmado por cliente",
          requirements: ["contract_draft_uploaded", "contract_client_signed_uploaded"],
        };
      case PRIVATE_PURCHASE_STATES.PENDING_CONTRACT_APPROVAL:
        return {
          action: "manager_review",
          action_label: "Revisión de gerencia",
          requirements: [
            "client_registered",
            "inspection_act_uploaded",
            "lopdp_approved",
            "client_id_uploaded",
            "provider_response_registered",
            "offer_uploaded",
            "signed_offer_uploaded",
            "contract_draft_uploaded",
            "contract_client_signed_uploaded",
          ],
        };
      case PRIVATE_PURCHASE_STATES.CONTRACT_REJECTED:
        return {
          action: "resubmit_to_manager",
          action_label: "Completar documentos y reenviar a gerencia",
          requirements: [
            "client_registered",
            "inspection_act_uploaded",
            "lopdp_approved",
            "client_id_uploaded",
            "provider_response_registered",
            "offer_uploaded",
            "signed_offer_uploaded",
            "contract_draft_uploaded",
            "contract_client_signed_uploaded",
          ],
        };
      case PRIVATE_PURCHASE_STATES.CONTRACT_AVAILABLE:
        return {
          action: "request_delivery_dates",
          action_label: "Solicitar fechas de entrega",
          requirements: ["inspection_site_compliant", "equipment_arrived"],
        };
      case PRIVATE_PURCHASE_STATES.DELIVERY_DATES_REQUESTED:
        return {
          action: "submit_delivery_dates",
          action_label: "Registrar fechas de entrega",
          requirements: ["inspection_site_compliant", "equipment_arrived", "delivery_dates_submitted"],
        };
      default:
        return null;
    }
  }

  _isChecklistItemComplete(row = {}, clientRequest = {}, key = "") {
    const snapshot = row?.client_snapshot || {};
    switch (key) {
      case "client_data_complete": {
        const clientName =
          snapshot?.commercial_name ||
          snapshot?.name ||
          snapshot?.client_name ||
          "";
        return Boolean(String(clientName).trim());
      }
      case "equipment_defined":
        return Array.isArray(row?.equipment) && row.equipment.length > 0;
      case "availability_email_sent":
        return Boolean(row?.availability_email_sent_at);
      case "provider_response_registered":
        return Boolean(row?.provider_response_at);
      case "business_case_created":
        return Boolean(row?.business_case_id);
      case "offer_uploaded":
        return Boolean(row?.offer_document_id);
      case "signed_offer_uploaded":
        return Boolean(row?.offer_signed_document_id);
      case "client_registered":
        return Boolean(row?.client_registered_at || snapshot?.registered_client_id);
      case "inspection_requested":
        return Boolean(row?.inspection_request_id || row?.inspection_requested_at);
      case "inspection_act_uploaded":
        return Boolean(row?.inspection_acta_document_id);
      case "inspection_window_defined":
        return Boolean(row?.inspection_min_date && row?.inspection_max_date);
      case "inspection_date_coordinated":
        return Boolean(row?.inspection_scheduled_date);
      case "inspection_site_compliant":
        return Boolean(this._parseSiteInspectionState(row).ready_for_installation);
      case "lopdp_approved": {
        const lopdpStatus = String(clientRequest?.lopdp_consent_status || "").toLowerCase();
        return Boolean(
          lopdpStatus === "granted" ||
          clientRequest?.consent_record_file_id ||
          clientRequest?.consent_evidence_file_id ||
          row?.client_approved_at
        );
      }
      case "client_id_uploaded":
        return String(clientRequest?.client_sector || "").toLowerCase() === "publico"
          ? true
          : Boolean(clientRequest?.id_file_id || snapshot?.id_file_id);
      case "contract_draft_uploaded":
        return Boolean(row?.contract_document_id);
      case "contract_client_signed_uploaded":
        return Boolean(row?.contract_client_signed_document_id);
      case "equipment_arrived":
        return Boolean(row?.equipment_arrived_at);
      case "delivery_dates_submitted":
        return Boolean(row?.delivery_start_at && row?.delivery_end_at);
      default:
        return false;
    }
  }

  _buildChecklistState(row = {}, clientRequest = {}) {
    const actionDef = this._getChecklistActionByStatus(row);
    if (!actionDef) {
      return {
        action: null,
        action_label: null,
        requirements: [],
        pending: [],
        items: [],
      };
    }

    const requirements = Array.isArray(actionDef.requirements) ? actionDef.requirements : [];
    const items = requirements.map((key) => ({
      key,
      label: PRIVATE_CHECKLIST_ITEM_LABELS[key] || key,
      auto: true,
      checked: this._isChecklistItemComplete(row, clientRequest, key),
    }));
    const pending = items.filter((item) => !item.checked).map((item) => item.key);

    return {
      action: actionDef.action,
      action_label: actionDef.action_label,
      requirements,
      pending,
      items,
    };
  }

  async _attachChecklistState(rows = []) {
    const list = Array.isArray(rows) ? rows : [rows];
    if (!list.length) return rows;

    const clientRequestIds = Array.from(
      new Set(
        list
          .map((row) => this._extractClientRequestIdFromRow(row))
          .filter((id) => Number.isFinite(id))
      )
    );

    const clientRequestMap = new Map();
    if (clientRequestIds.length > 0) {
      const { rows: clientRows } = await db.query(
        `SELECT
            id,
            operating_permit_status,
            operating_permit_file_id,
            id_file_id,
            consent_record_file_id,
            consent_evidence_file_id,
            lopdp_consent_status
         FROM client_requests
         WHERE id = ANY($1::int[])`,
        [clientRequestIds]
      );
      clientRows.forEach((item) => {
        clientRequestMap.set(item.id, item);
      });
    }

    for (const row of list) {
      const clientRequestId = this._extractClientRequestIdFromRow(row);
      const clientRequest = clientRequestId ? clientRequestMap.get(clientRequestId) || {} : {};
      row.checklist_state = this._buildChecklistState(row, clientRequest);
    }

    return rows;
  }

  async _generateDeliveryActNumber() {
    const { rows } = await db.query("SELECT nextval('private_purchase_delivery_act_seq') AS seq");
    const seq = rows[0]?.seq || 1;
    const year = new Date().getFullYear();
    return `${year}-SPI-${String(seq).padStart(4, '0')}`;
  }

  async _generateDeliveryActDocument({
    purchaseId,
    purchase,
    actaNumber,
    observations,
    dispatchItems,
    dispatchedBy,
    dispatchedAt,
    deliveredBy,
    deliveredAt,
    isDraft
  }) {
    const baseSnapshot = purchase?.client_snapshot || {};
    const clientRequestId =
      purchase?.client_request_id ||
      baseSnapshot?.registered_client_id ||
      baseSnapshot?.client_request_id ||
      null;
    const clientRequest = await this._getClientRequestData(clientRequestId);
    const clientSnapshot = clientRequest
      ? { ...baseSnapshot, client_request: clientRequest }
      : baseSnapshot;
    const clientName = this._resolveSnapshotValue(clientSnapshot, [
      'commercial_name',
      'legal_person_business_name',
      'client_name',
      'name'
    ]) || 'Cliente';
    const clientId = this._resolveSnapshotValue(clientSnapshot, [
      'ruc_cedula',
      'client_identifier',
      'ruc',
      'cedula',
      'identification'
    ]);
    const clientAddress = this._resolveSnapshotValue(clientSnapshot, [
      'address',
      'shipping_address',
      'establishment_address'
    ]);
    const clientPhone = this._resolveSnapshotValue(clientSnapshot, [
      'phone',
      'cellphone',
      'shipping_phone',
      'shipping_cellphone'
    ]);

    const deliveryDate =
      deliveredAt ||
      purchase?.delivery_start_at ||
      purchase?.delivery_end_at ||
      null;

    const baseFolderId = await this._ensureDriveFolder(
      purchaseId,
      purchase?.client_snapshot,
      purchase?.drive_folder_id
    );
    const targetFolder = await ensureFolder('Acta de entrega', baseFolderId);
    return renderFst10Draft({
      actaNumber,
      folderId: targetFolder?.id || baseFolderId,
      client: { name: clientName, identification: clientId, address: clientAddress, phone: clientPhone },
      deliveryDate,
      items: dispatchItems,
      observations,
      dispatchedBy,
      dispatchedAt,
      deliveredBy,
      deliveredAt,
    });
  }

  _toDateOnly(value) {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString().split('T')[0];
  }

  _getSpanishMonthName(date) {
    const names = [
      'Enero',
      'Febrero',
      'Marzo',
      'Abril',
      'Mayo',
      'Junio',
      'Julio',
      'Agosto',
      'Septiembre',
      'Octubre',
      'Noviembre',
      'Diciembre'
    ];
    return names[date.getUTCMonth()] || 'Enero';
  }

  async _schedulePreventiveMaintenance({ purchase, baseDate, scheduledBy }) {
    const equipmentList = Array.isArray(purchase?.equipment) ? purchase.equipment : [];
    if (!equipmentList.length) {
      logger.warn('[FLOW_PRIVADA][BE][MAINTENANCE] Sin equipos para programar mantenimientos', {
        purchaseId: purchase?.id
      });
      return { created: 0, skipped: equipmentList.length };
    }

    const base = baseDate instanceof Date ? baseDate : new Date(baseDate || Date.now());
    if (Number.isNaN(base.getTime())) {
      logger.warn('[FLOW_PRIVADA][BE][MAINTENANCE] Fecha base invalida para mantenimiento', {
        purchaseId: purchase?.id,
        baseDate
      });
      return { created: 0, skipped: equipmentList.length };
    }

    const sixMonths = new Date(base.getTime());
    sixMonths.setUTCMonth(sixMonths.getUTCMonth() + 6);
    const yearAhead = new Date(base.getTime());
    yearAhead.setUTCFullYear(yearAhead.getUTCFullYear() + 1);

    const sixMonthsDate = this._toDateOnly(sixMonths);
    const yearDate = this._toDateOnly(yearAhead);
    const yearMonthName = this._getSpanishMonthName(yearAhead);

    let created = 0;
    let skipped = 0;

    for (const item of equipmentList) {
      const equipmentId = Number(item?.id);
      if (!Number.isFinite(equipmentId)) {
        skipped += 1;
        logger.warn('[FLOW_PRIVADA][BE][MAINTENANCE] Equipo sin id valido, se omite', {
          purchaseId: purchase?.id,
          equipment: item
        });
        continue;
      }

      if (sixMonthsDate) {
        const { rows: existing } = await db.query(
          `SELECT id_mantenimiento
             FROM servicio.cronograma_mantenimientos
            WHERE id_equipo = $1
              AND fecha_programada = $2
              AND LOWER(tipo) = 'preventivo'
            LIMIT 1`,
          [equipmentId, sixMonthsDate]
        );

        if (existing.length === 0) {
          await db.query(
            `INSERT INTO servicio.cronograma_mantenimientos
             (id_equipo, tipo, responsable, fecha_programada, estado, observaciones, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              equipmentId,
              'Preventivo',
              scheduledBy?.name || scheduledBy?.email || 'Sin asignar',
              sixMonthsDate,
              'Pendiente',
              `Generado automaticamente por compra privada ${purchase?.id || ''}`.trim(),
              scheduledBy?.id || null
            ]
          );
          created += 1;
        } else {
          skipped += 1;
        }
      }

      if (yearDate) {
        const { rows: annualExisting } = await db.query(
          `SELECT id_mant_anual
             FROM servicio.cronograma_mantenimientos_anuales
            WHERE id_equipo = $1
              AND fecha_programada = $2
            LIMIT 1`,
          [equipmentId, yearDate]
        );

        if (annualExisting.length === 0) {
          await db.query(
            `INSERT INTO servicio.cronograma_mantenimientos_anuales
             (id_equipo, mes, responsable, fecha_programada, estado, comentarios)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              equipmentId,
              yearMonthName,
              scheduledBy?.name || scheduledBy?.email || 'Sin asignar',
              yearDate,
              'Pendiente',
              `Generado automaticamente por compra privada ${purchase?.id || ''}`.trim()
            ]
          );
          created += 1;
        } else {
          skipped += 1;
        }
      }
    }

    return { created, skipped };
  }

  async _getUsersByRole(role) {
    try {
      const { rows } = await db.query(
        'SELECT id, email, fullname FROM users WHERE role = $1 AND active = true',
        [role]
      );
      return rows;
    } catch (error) {
      logger.warn('[PRIVATE_PURCHASE] Error obteniendo usuarios por rol:', error.message);
      return [];
    }
  }

  // ----------------------------------------------------------
  // WORKFLOW ALIGNMENT — supply_control_type
  // ----------------------------------------------------------

  _deriveSupplyControlType(offerKind, hasCommercialDeliverables = false) {
    const kind = String(offerKind || '').trim().toLowerCase();
    if (kind === 'comodato') return 'bc_maximums';
    if (['venta', 'alquiler', 'alquiler_transferencia_dominio'].includes(kind)) {
      return hasCommercialDeliverables ? 'commercial_deliverables' : 'none';
    }
    return 'pending';
  }

  async setSupplyControlType(purchaseId, user, { controlType, hasCommercialDeliverables = false } = {}) {
    const { rows } = await db.query(
      `SELECT id, offer_kind, supply_control_type, status, created_by FROM private_purchase_requests WHERE id = $1 LIMIT 1`,
      [purchaseId]
    );
    if (!rows.length) {
      const err = new Error('Solicitud de compra privada no encontrada');
      err.status = 404;
      err.code = 'PRIVATE_PURCHASE_NOT_FOUND';
      throw err;
    }
    const row = rows[0];

    const derived = controlType
      ? String(controlType).trim()
      : this._deriveSupplyControlType(row.offer_kind, hasCommercialDeliverables);

    const allowed = ['bc_maximums', 'commercial_deliverables', 'none', 'open_orders'];
    if (!allowed.includes(derived)) {
      const err = new Error(`supply_control_type inválido: ${derived}. Valores: ${allowed.join(', ')}`);
      err.status = 400;
      err.code = 'INVALID_SUPPLY_CONTROL_TYPE';
      throw err;
    }

    const { rows: updated } = await db.query(
      `UPDATE private_purchase_requests
          SET supply_control_type = $1, updated_at = NOW()
        WHERE id = $2
        RETURNING id, offer_kind, supply_control_type, status`,
      [derived, purchaseId]
    );

    // open_orders: auto-create ceiling with 4 predefined lines (no max)
    if (derived === 'open_orders') {
      try {
        const { createOpenOrderCeiling } = require('../delivery-requests/deliveryRequests.service');
        await createOpenOrderCeiling(purchaseId);
      } catch (ceilingErr) {
        logger.warn({ ceilingErr, purchaseId }, '[PRIVATE_PURCHASE] No se pudo crear open_order ceiling');
      }
    }

    const typeLabels = {
      bc_maximums:             'Máximos del BC',
      commercial_deliverables: 'Entregables comerciales',
      open_orders:             'Pedidos abiertos (reactivos/calibradores/controles/materiales)',
      none:                    'Sin control de insumos',
    };

    try {
      await notificationManager.sendNotification({
        userId: row.created_by,
        customTitle: 'Control de insumos activado',
        customMessage: `La solicitud quedó en modo "${typeLabels[derived] || derived}".`,
        type: 'info',
        source: 'private_purchase_supply_control',
        priority: 1,
        data: { purchase_id: purchaseId, supply_control_type: derived },
        email: true,
        chat: false,
      });
    } catch (notifyErr) {
      logger.warn({ notifyErr, purchaseId }, '[PRIVATE_PURCHASE] No se pudo notificar activación de control de insumos');
    }

    return updated[0];
  }

  // ----------------------------------------------------------
  // WORKFLOW ALIGNMENT — serial_status
  // ----------------------------------------------------------

  async registerSerial(purchaseId, user, { serialNumber, unitId = null } = {}) {
    const { rows } = await db.query(
      `SELECT id, serial_status, status, created_by, client_snapshot, equipment FROM private_purchase_requests WHERE id = $1 LIMIT 1`,
      [purchaseId]
    );
    if (!rows.length) {
      const err = new Error('Solicitud de compra privada no encontrada');
      err.status = 404;
      err.code = 'PRIVATE_PURCHASE_NOT_FOUND';
      throw err;
    }
    const row = rows[0];

    if (row.serial_status !== 'received_pending_serial') {
      const err = new Error(
        `El serial solo se registra cuando el equipo ha sido recibido físicamente. Estado actual: ${row.serial_status || 'not_applicable_yet'}`
      );
      err.status = 409;
      err.code = 'SERIAL_NOT_ALLOWED_YET';
      err.details = {
        current_serial_status: row.serial_status || 'not_applicable_yet',
        required_serial_status: 'received_pending_serial',
        hint: 'Primero registra la llegada física del equipo (mark-equipment-arrived).',
      };
      throw err;
    }

    if (!serialNumber || !String(serialNumber).trim()) {
      const err = new Error('El número de serie es obligatorio');
      err.status = 400;
      err.code = 'SERIAL_NUMBER_REQUIRED';
      throw err;
    }

    const { rows: updated } = await db.query(
      `UPDATE private_purchase_requests
          SET serial_status = 'serial_registered',
              extra = COALESCE(extra, '{}'::jsonb) || jsonb_build_object(
                'serial_number', $1::text,
                'serial_registered_at', NOW()::text,
                'serial_registered_by', $2::integer,
                'unit_id', $3::text
              ),
              updated_at = NOW()
        WHERE id = $4
        RETURNING id, serial_status, extra, status`,
      [
        String(serialNumber).trim(),
        user?.id || null,
        unitId ? String(unitId) : null,
        purchaseId,
      ]
    );

    try {
      await notificationManager.sendNotification({
        userId: row.created_by,
        customTitle: 'Número de serie registrado',
        customMessage: `Serie ${serialNumber} registrada para la solicitud de compra privada.`,
        type: 'success',
        source: 'private_purchase_serial',
        priority: 1,
        data: { purchase_id: purchaseId, serial_number: serialNumber },
        email: true,
        chat: false,
      });
    } catch (notifyErr) {
      logger.warn({ notifyErr, purchaseId }, '[PRIVATE_PURCHASE] No se pudo notificar registro de serial');
    }

    return updated[0];
  }

  // ----------------------------------------------------------
  // WORKFLOW ALIGNMENT — notificación supply bloqueado
  // ----------------------------------------------------------

  async notifySupplyBlocked(purchaseId, { itemName, maxQuantity, sentQty, requestedBy } = {}) {
    try {
      const { rows } = await db.query(
        `SELECT created_by FROM private_purchase_requests WHERE id = $1 LIMIT 1`,
        [purchaseId]
      );
      const userIds = [rows[0]?.created_by, requestedBy].filter(Boolean);
      await Promise.all(userIds.map((userId) =>
        notificationManager.sendNotification({
          userId,
          customTitle: 'Solicitud de insumo bloqueada',
          customMessage: `No se puede solicitar "${itemName}": saldo agotado. Máximo: ${maxQuantity}, Enviado: ${sentQty}.`,
          type: 'warning',
          source: 'private_purchase_supply_blocked',
          priority: 2,
          data: { purchase_id: purchaseId, item_name: itemName, max_quantity: maxQuantity, sent_qty: sentQty },
          email: true,
          chat: true,
        })
      ));
    } catch (err) {
      logger.warn({ err, purchaseId }, '[PRIVATE_PURCHASE] No se pudo notificar bloqueo de insumo');
    }
  }

  /**
   * Devuelve la carga de inspecciones por técnico para una fecha concreta.
   * Usado por el planificador del Jefe Técnico para saber cuántas visitas
   * tiene asignadas cada técnico en el día seleccionado.
   *
   * @param {string} date  — ISO date string (YYYY-MM-DD)
   * @returns {Array<{ technician_id, technician_name, technician_email, count, purchases }>}
   */
  async getTechnicianInspectionLoad(date) {
    await ensurePrivateExtraColumn();
    const dateKey = String(date || '').slice(0, 10);
    if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return { by_technician: [], technicians: [], total_public_unassigned: 0, date: '' };

    // ── 1. Todos los usuarios técnicos activos ────────────────────────────
    const { rows: allTechs } = await db.query(
      `SELECT id, email, fullname, name, role
         FROM users
        WHERE active = true
          AND lower(role) IN ('tecnico', 'ing_servicio', 'jefe_tecnico', 'jefe_servicio', 'jefe_servicio_tecnico')
        ORDER BY
          CASE WHEN lower(role) IN ('jefe_tecnico', 'jefe_servicio', 'jefe_servicio_tecnico') THEN 0 ELSE 1 END,
          fullname NULLS LAST, email ASC`,
    );

    // ── 2. Inspecciones privadas programadas ese día ──────────────────────
    // Usamos status::text para evitar errores de enum con valores desconocidos.
    const { rows: privateRows } = await db.query(
      `SELECT
          (extra->>'inspection_assigned_technician_id')::int  AS technician_id,
          id::text                                            AS purchase_id,
          client_snapshot->>'commercial_name'                 AS client_name
       FROM private_purchase_requests
       WHERE inspection_scheduled_date::date = $1::date
         AND status::text NOT IN ('delivered_signed', 'rejected')
         AND extra->>'inspection_assigned_technician_id' IS NOT NULL`,
      [dateKey],
    );

    // ── 3. Compras públicas sin técnico asignado ese día ──────────────────
    const { rows: publicRows } = await db.query(
      `SELECT COUNT(*)::int AS total_public
       FROM equipment_purchase_requests
       WHERE inspection_scheduled_date::date = $1::date
         AND (status IS NULL OR status::text NOT IN ('completed', 'cancelled', 'delivered'))`,
      [dateKey],
    ).catch(() => ({ rows: [{ total_public: 0 }] }));

    // ── 4. Construir mapa de carga por técnico ────────────────────────────
    const loadMap = {};
    for (const row of privateRows) {
      const key = String(row.technician_id || 'unknown');
      if (!loadMap[key]) loadMap[key] = { count: 0, purchases: [] };
      loadMap[key].count++;
      loadMap[key].purchases.push({ id: row.purchase_id, client: row.client_name });
    }

    // ── 5. Unificar: todos los técnicos con su carga (0 si no tienen) ─────
    const by_technician = allTechs.map((tech) => {
      const load = loadMap[String(tech.id)] || { count: 0, purchases: [] };
      return {
        technician_id:    tech.id,
        technician_name:  tech.fullname || tech.name || tech.email,
        technician_email: tech.email,
        role:             tech.role,
        count:            load.count,
        purchases:        load.purchases,
      };
    });

    return {
      // by_technician: todos los técnicos con carga del día (0 si no tienen)
      by_technician,
      // technicians: misma lista, formato compatible con el selector del PlanModal
      technicians: allTechs.map((t) => ({
        id:       t.id,
        email:    t.email,
        role:     t.role,
        fullname: t.fullname || t.name || t.email,
        name:     t.fullname || t.name || t.email,
      })),
      total_public_unassigned: publicRows[0]?.total_public || 0,
      date: dateKey,
    };
  }

}

module.exports = new PrivatePurchasesService();
