/**
 * Service: Requests
 * -----------------
 * Maneja creación, consulta y actualización de solicitudes (requests)
 * con integración Drive + Docs + Auditoría y validación dinámica AJV.
 */

const db = require("../../config/db");
const logger = require("../../config/logger");
const { v4: uuidv4 } = require("uuid");
const { drive, docs } = require("../../config/google");
const QRCode = require("qrcode");
const { Readable } = require("stream");
const PDFKitDocument = require("pdfkit");
const { PDFDocument: PdfLibDocument, StandardFonts } = require("pdf-lib");
const path = require("path");
const fs = require("fs");
const { securePdfForm } = require("../../utils/pdfFormSecurity");
const {
  copyTemplate,
  replaceTags,
  uploadBase64File,
  ensureFolder,
  exportPdf,
  drive: driveInstance,
} = require("../../utils/drive");
const { resolveExternalDriveIntegrity } = require("../../utils/documentHash");
const { resolveRequestDriveFolders, padId } = require("../../utils/drivePaths");
const { logAction } = require("../../utils/audit");
const { sendMail } = require("../../utils/mailer");
const { createClientFolder, moveClientFolderToApproved } = require("../../utils/driveClientManager");
const notificationManager = require("../notifications/notificationManager");
const crypto = require("crypto");
const { enqueueIntegrationEvent } = require("../integrations/integrationOutbox.service");
const { isCrmSyncEnabled } = require("../../config/crmDb");
const Ajv = require("ajv");
const addFormats = require("ajv-formats");
const { captureSerial, cambiarEstadoUnidad, assignUnidad, normalizeDetalleValue } = require("../inventario/inventario.service");
const requestSchemas = require("./requestSchemas");
const {
  normalizeInspectionResult,
  normalizeFst07Checklist,
  assertFollowUpDateConsistency,
  createSiteInspectionError,
  normalizeDateOnlyInput,
} = require("../servicio/siteInspectionRules.service");
const { resolveFst07Report, resolveSignedFst07Upload } = require("../servicio/fst07Pdf.service");
const { toRows: toFst07Rows } = require("../servicio/fst07Template.service");
const { trackFst07WorkflowDocument } = require("../servicio/fst07.service");

const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3001").replace(
  /\$\/$/, ""
);
const CONSENT_EMAIL_TOKEN_TTL_MINUTES = parseInt(
  process.env.CONSENT_EMAIL_TOKEN_TTL_MINUTES || "30",
  10
);
const CONSENT_EMAIL_TOKEN_TTL_MS = Math.max(5, CONSENT_EMAIL_TOKEN_TTL_MINUTES || 15) * 60 * 1000;
const REQUEST_TYPE_LABELS = {
  "F.ST-20": "Solicitud de inspección de ambiente",
  "F.ST-21": "Solicitud de retiro de equipo",
  "F.ST-22": "Registro de nuevo cliente",
  "F.VE-02": "Solicitud de credito",
};

const CLIENT_APPROVAL_TEMPLATE_ID = process.env.DOC_TEMPLATE_CLIENT_APPROVAL;
const DEFAULT_SOLICITUD_TEMPLATE = process.env.DOC_TEMPLATE_SOLICITUD || null;

const DEFAULT_REQUEST_TYPES = [
  { code: "F.ST-19", title: "Proceso de compra" },
  { code: "F.ST-20", title: "Solicitud de inspección de ambiente" },
  { code: "F.ST-21", title: "Solicitud de retiro de equipo" },
  { code: "F.ST-22", title: "Registro de nuevo cliente" },
  { code: "F.VE-02", title: "Solicitud de credito" },
];

const SOLICITUD_TEMPLATE_MAP = {
  "F.ST-19": process.env.DOC_TEMPLATE_SOLICITUD_1 || null,
  "F.ST-20": process.env.DOC_TEMPLATE_SOLICITUD_2 || null,
  "F.ST-21": process.env.DOC_TEMPLATE_SOLICITUD_3 || null,
  "F.VE-02": process.env.DOC_TEMPLATE_SOLICITUD_CREDITO || "175eA-ItqJaeOY9pv6T04txXyscGib5_ubti-yYyy6Bw",
};

const CREDIT_REQUEST_TEMPLATE_FIELDS = [
  "asesor_comercial",
  "fecha_solicitud",
  "razon_social",
  "ruc_id",
  "telefono_contacto",
  "correo_electronico",
  "cupo_credito_sugerido",
  "plazo_pago_acordado",
  "activos",
  "pasivos",
  "patrimonio",
  "ingresos_negocio",
  "egresos_negocio",
  "ingresos_relacion_dependencia",
  "gastos_familiares",
  "otros_ingresos",
  "prestamos_obligaciones",
  "total_ingresos",
  "total_egresos",
  "justificacion_otros_ingresos",
  "utilidad_perdida_neta",
  "banco_1",
  "banco_2",
  "cuenta_corriente_1",
  "cuenta_corriente_2",
  "cuenta_ahorros_1",
  "cuenta_ahorros_2",
  "proveedor_1",
  "proveedor_2",
  "contacto_proveedor_1",
  "contacto_proveedor_2",
  "telefono_proveedor_1",
  "telefono_proveedor_2",
  "ref_personal_nombre_1",
  "ref_personal_nombre_2",
  "ref_personal_parentesco_1",
  "ref_personal_parentesco_2",
  "ref_personal_telefono_1",
  "ref_personal_telefono_2",
  "nombre_responsable_cobros",
  "direccion_fisica",
  "ciudad",
  "provincia",
  "telefono_fijo",
  "telefono_celular",
  "ruc_ci_firmante",
  "monto_sugerido_jefe_comercial",
  "validacion_referencias",
  "decision_solicitud",
  "monto_credito_autorizado",
  "plazo_credito_autorizado",
  "fecha_resolucion",
  "observaciones_validacion",
];

function getSolicitudTemplateId(typeCode) {
  const normalized = String(typeCode || "").toUpperCase();
  return SOLICITUD_TEMPLATE_MAP[normalized] || DEFAULT_SOLICITUD_TEMPLATE;
}

// 🧩 Validación dinámica con logs extendidos
// Nota: removeAdditional "all" elimina propiedades válidas cuando se usan
// esquemas compuestos (allOf/if-then). Usamos "failing" para limpiar sólo
// las propiedades que realmente incumplen la validación sin despojar el
// payload completo.
const ajv = new Ajv({
  allErrors: true,
  removeAdditional: "failing",
  useDefaults: true,
  coerceTypes: true,
});
addFormats(ajv);
ajv.addSchema(requestSchemas.newClient, 'newClient');

const CLIENT_FILE_LABELS = {
  id_file: "Documento de identificación del cliente (PDF)",
  ruc_file: "RUC en PDF",
  legal_rep_appointment_file: "Nombramiento del representante legal (PDF)",
  bpadt_certification_file: "Certificación BPADT (PDF)",
  operating_permit_file: "Permiso de funcionamiento (PDF)",
  consent_evidence_file: "Evidencia del consentimiento LOPDP",
  approval_letter: "Oficio de aprobación",
};

async function ensureClientRequestFileColumns() {
  await db.query(`
    ALTER TABLE client_requests
      ADD COLUMN IF NOT EXISTS bpadt_certification_file_id VARCHAR(255);
  `);
  await db.query(`
    ALTER TABLE client_requests
      ADD COLUMN IF NOT EXISTS external_source TEXT,
      ADD COLUMN IF NOT EXISTS external_id TEXT,
      ADD COLUMN IF NOT EXISTS external_updated_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ;
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_client_requests_external_source
      ON client_requests (external_source);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_client_requests_external_identity
      ON client_requests (external_source, external_id)
      WHERE external_source IS NOT NULL AND external_id IS NOT NULL;
  `);
  await db.query(`
    ALTER TABLE client_requests
      ADD COLUMN IF NOT EXISTS participates_public_procurement BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS public_process_codes TEXT;
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS client_request_quality_checks (
      id SERIAL PRIMARY KEY,
      client_request_id INTEGER NOT NULL REFERENCES client_requests(id) ON DELETE CASCADE,
      item_key VARCHAR(80) NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'pending',
      notes TEXT,
      validated_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      validated_by_email TEXT,
      validated_by_role TEXT,
      validated_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (client_request_id, item_key)
    );
  `);
}

const QUALITY_REVIEW_ROLES = new Set(["calidad", "jefe_calidad"]);
const QUALITY_CHECK_STATUS = new Set(["pending", "valid", "inconsistent", "not_applicable"]);

function normalizeRole(role = "") {
  return String(role || "").trim().toLowerCase();
}

function getUserRoles(user = {}) {
  return [
    user?.role,
    user?.scope,
    user?.role_name,
    ...(Array.isArray(user?.roles) ? user.roles : []),
    ...(Array.isArray(user?.scopes) ? user.scopes : []),
    ...(Array.isArray(user?.extra_roles) ? user.extra_roles : []),
  ]
    .map(normalizeRole)
    .filter(Boolean);
}

function isQualityReviewer(role = "") {
  return QUALITY_REVIEW_ROLES.has(normalizeRole(role));
}

function isSubDistributorRequest(request = {}) {
  return String(request?.client_type || "").toLowerCase() === "sub_distribuidor";
}

function getSubDistributorChecklistItems(request = {}) {
  const participates = request?.participates_public_procurement === true
    || String(request?.participates_public_procurement || "").toLowerCase() === "true";
  return [
    { key: "ruc_file", label: "RUC", required: true, kind: "file", field: "ruc_file_id" },
    { key: "legal_rep_appointment_file", label: "Nombramiento", required: true, kind: "file", field: "legal_rep_appointment_file_id" },
    { key: "id_file", label: "Cédula del representante legal", required: true, kind: "file", field: "id_file_id" },
    { key: "bpadt_certification_file", label: "Certificación BPADT", required: true, kind: "file", field: "bpadt_certification_file_id" },
    { key: "operating_permit_file", label: "Permiso de funcionamiento", required: true, kind: "file", field: "operating_permit_file_id" },
    { key: "public_process_codes", label: "Códigos de proceso", required: participates, kind: "field", field: "public_process_codes" },
  ];
}

async function getClientRequestQualityChecks(clientRequestId, client = db) {
  await ensureClientRequestFileColumns();
  const { rows } = await client.query(
    `
      SELECT id, client_request_id, item_key, status, notes, validated_by_user_id,
             validated_by_email, validated_by_role, validated_at, updated_at
      FROM client_request_quality_checks
      WHERE client_request_id = $1
    `,
    [clientRequestId],
  );
  return rows || [];
}

function buildQualityChecklistState(request = {}, qualityChecks = []) {
  if (!isSubDistributorRequest(request)) {
    return {
      enabled: false,
      items: [],
      summary: {
        required_total: 0,
        required_reviewed: 0,
        required_pending: 0,
        has_inconsistent: false,
        can_backoffice_approve: true,
      },
    };
  }

  const byKey = new Map((qualityChecks || []).map((row) => [row.item_key, row]));
  const items = getSubDistributorChecklistItems(request).map((item) => {
    const existing = byKey.get(item.key);
    const hasEvidence = item.kind === "file"
      ? Boolean(request[item.field])
      : Boolean(String(request[item.field] || "").trim());
    const fallbackStatus = item.required ? "pending" : "not_applicable";
    const status = existing?.status || fallbackStatus;
    return {
      key: item.key,
      label: item.label,
      required: item.required,
      status,
      notes: existing?.notes || "",
      validated_at: existing?.validated_at || null,
      validated_by_email: existing?.validated_by_email || null,
      validated_by_role: existing?.validated_by_role || null,
      has_evidence: hasEvidence,
      evidence_file_id: item.kind === "file" ? request[item.field] || null : null,
      evidence_link: item.kind === "file" && request[item.field] ? buildDriveLink(request[item.field]) : null,
      evidence_value: item.kind === "field" ? String(request[item.field] || "").trim() : null,
    };
  });

  const requiredItems = items.filter((item) => item.required);
  const requiredReviewed = requiredItems.filter((item) => item.status === "valid" || item.status === "inconsistent").length;
  const requiredPending = requiredItems.length - requiredReviewed;
  const hasInconsistent = requiredItems.some((item) => item.status === "inconsistent");

  return {
    enabled: true,
    items,
    summary: {
      required_total: requiredItems.length,
      required_reviewed: requiredReviewed,
      required_pending: requiredPending,
      has_inconsistent: hasInconsistent,
      can_backoffice_approve: requiredPending === 0 && !hasInconsistent,
    },
  };
}

const parseRecipients = (value = "") =>
  value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

const REQUEST_NOTIFICATION_EMAILS = parseRecipients(
  process.env.REQUEST_NOTIFICATION_EMAILS || process.env.BACKOFFICE_NOTIFICATION_EMAILS || process.env.SMTP_FROM || "",
);

const uniqueRecipients = (...emails) => {
  const recipients = emails.flat().filter(Boolean);
  return [...new Set(recipients.map((e) => e.trim().toLowerCase()))];
};

async function getBackofficeCommercialUsers() {
  try {
    const { rows } = await db.query(
      "SELECT id, email FROM users WHERE LOWER(role) = 'backoffice_comercial'",
    );
    return rows || [];
  } catch (error) {
    logger.warn({ error }, "No se pudieron obtener usuarios backoffice_comercial");
    return [];
  }
}

async function getSingleUserByRole(role) {
  if (!role) return null;
  try {
    const { rows } = await db.query(
      "SELECT id, email, fullname, name, role FROM users WHERE LOWER(role) = LOWER($1) ORDER BY id ASC LIMIT 1",
      [role],
    );
    return rows[0] || null;
  } catch (error) {
    logger.warn({ error, role }, "No se pudo obtener usuario por rol");
    return null;
  }
}

async function getSingleUserByRoles(roles = []) {
  for (const role of roles) {
    const user = await getSingleUserByRole(role);
    if (user) return user;
  }
  return null;
}

async function getUsersByRoles(roles = []) {
  if (!roles.length) return [];
  try {
    const normalized = roles.map((role) => String(role || "").toLowerCase());
    const { rows } = await db.query(
      "SELECT id, email, fullname, name, role FROM users WHERE LOWER(role) = ANY($1)",
      [normalized],
    );
    return rows || [];
  } catch (error) {
    logger.warn({ error, roles }, "No se pudieron obtener usuarios por roles");
    return [];
  }
}

async function getUserByEmail(email) {
  const normalized = (email || "").trim().toLowerCase();
  if (!normalized) return null;
  try {
    const { rows } = await db.query(
      "SELECT id, email, fullname, name, role FROM users WHERE LOWER(email) = $1 LIMIT 1",
      [normalized],
    );
    return rows[0] || null;
  } catch (error) {
    logger.warn({ error, email }, "No se pudo obtener usuario por email");
    return null;
  }
}

function getFallbackNotificationEmail() {
  return REQUEST_NOTIFICATION_EMAILS[0] || null;
}

async function ensureClientAssignmentsInfra() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS client_assignments (
      id SERIAL PRIMARY KEY,
      client_request_id INTEGER NOT NULL REFERENCES client_requests(id) ON DELETE CASCADE,
      assigned_to_email TEXT NOT NULL,
      assigned_by_email TEXT,
      assignment_type VARCHAR(20) NOT NULL DEFAULT 'manual',
      is_temporary BOOLEAN NOT NULL DEFAULT FALSE,
      starts_at TIMESTAMPTZ DEFAULT NOW(),
      ends_at TIMESTAMPTZ,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      reason TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(client_request_id, assigned_to_email),
      CONSTRAINT client_assignments_assignment_type_check
        CHECK (assignment_type IN ('owner', 'manual', 'temporary'))
    );
  `);

  await db.query(`
    ALTER TABLE client_assignments
      ADD COLUMN IF NOT EXISTS assignment_type VARCHAR(20) NOT NULL DEFAULT 'manual',
      ADD COLUMN IF NOT EXISTS is_temporary BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ DEFAULT NOW(),
      ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS reason TEXT;
  `);

  await db.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'client_assignments_assignment_type_check'
      ) THEN
        ALTER TABLE client_assignments
          ADD CONSTRAINT client_assignments_assignment_type_check
          CHECK (assignment_type IN ('owner', 'manual', 'temporary'));
      END IF;
    END $$;
  `);
}

async function ensureOwnerClientAssignment({ clientRequestId, ownerEmail, actorEmail, startsAt }) {
  const normalizedOwner = (ownerEmail || "").trim().toLowerCase();
  if (!normalizedOwner) return;

  await ensureClientAssignmentsInfra();
  await db.query(
    `
      INSERT INTO client_assignments (
        client_request_id,
        assigned_to_email,
        assigned_by_email,
        assignment_type,
        is_temporary,
        starts_at,
        is_active,
        reason
      )
      VALUES ($1, $2, $3, 'owner', FALSE, $4, TRUE, 'Asignacion automatica al comercial creador')
      ON CONFLICT (client_request_id, assigned_to_email) DO NOTHING
    `,
    [
      clientRequestId,
      normalizedOwner,
      (actorEmail || normalizedOwner).trim().toLowerCase(),
      startsAt || new Date().toISOString(),
    ],
  );
}

function getRequestApproverRoles(typeCode) {
  const normalized = String(typeCode || "").toUpperCase();
  if (normalized === "F.ST-22") return ["backoffice_comercial"];
  if (normalized === "F.VE-02") return ["jefe_financiero"];
  if (["F.ST-20", "F.ST-21"].includes(normalized)) {
    return [
      "jefe_servicio",
      "jefe_servicio_tecnico",
      "jefe_de_servicio_tecnico",
      "jefe_tecnico",
      "jefe_de_tecnico",
      "servicio_tecnico",
      "ing_servicio",
    ];
  }
  return [];
}

function buildDriveLink(fileId) {
  return `https://drive.google.com/file/d/${fileId}/view`;
}

function getClientRequestAttachments(request = {}) {
  const attachments = [
    { key: "id_file", field: "id_file_id", label: CLIENT_FILE_LABELS.id_file },
    { key: "ruc_file", field: "ruc_file_id", label: CLIENT_FILE_LABELS.ruc_file },
    {
      key: "legal_rep_appointment_file",
      field: "legal_rep_appointment_file_id",
      label: CLIENT_FILE_LABELS.legal_rep_appointment_file,
    },
    { key: "bpadt_certification_file", field: "bpadt_certification_file_id", label: CLIENT_FILE_LABELS.bpadt_certification_file },
    { key: "operating_permit_file", field: "operating_permit_file_id", label: CLIENT_FILE_LABELS.operating_permit_file },
    { key: "consent_evidence_file", field: "consent_evidence_file_id", label: CLIENT_FILE_LABELS.consent_evidence_file },
    { key: "approval_letter", field: "approval_letter_file_id", label: CLIENT_FILE_LABELS.approval_letter },
    { key: "consent_record", field: "consent_record_file_id", label: "Registro de consentimiento" },
  ];

  return attachments
    .map((attachment) => {
      const fileId = request[attachment.field];
      if (!fileId) return null;
      return {
        ...attachment,
        file_id: fileId,
        link: buildDriveLink(fileId),
      };
    })
    .filter(Boolean);
}

async function getBackofficeCommercialEmails() {
  const users = await getBackofficeCommercialUsers();
  return (users || []).map((u) => u.email).filter(Boolean);
}

function buildConsentDeclarationText({ request, token }) {
  const clientName = request.commercial_name || request.legal_person_business_name || "Cliente";
  const cedula = request.ruc_cedula || "N/A";
  const purpose = request.client_type === "persona_juridica" ? "registro administrativo y cumplimiento contractual" : "gestión administrativa del cliente";
  const today = new Date();
  const formattedDate = formatDate(today);
  const formattedTime = today.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });
  const tokenId = token?.id || token?.token_id || "N/A";
  const codeMasked = token?.code_last_four ? `****${token.code_last_four}` : "****";
  const sealCode =
    tokenId && request?.id
      ? crypto
          .createHash("sha256")
          .update(`${tokenId}:${request.id}:${formattedDate}`)
          .digest("hex")
          .slice(0, 16)
          .toUpperCase()
      : "N/A";

  return `
DECLARACIÓN DE CONSENTIMIENTO INFORMADO PARA TRATAMIENTO DE DATOS PERSONALES

Yo, ${clientName}, portador(a) de la cédula ${cedula}, declaro que he sido informado(a) de forma clara, precisa, suficiente y accesible, conforme a los artículos 11 y 12 de la LOPDP, sobre los siguientes aspectos relacionados con el tratamiento de mis datos personales por parte de FAMPROJECT CIA. LTDA.:

Finalidades del tratamiento:
Mis datos personales serán tratados exclusivamente para los fines relacionados con ${purpose}, gestión administrativa, cumplimiento de obligaciones contractuales y/o prestación de servicios solicitados.

Responsable del tratamiento:
FAMPROJECT CIA. LTDA., RUC 0591760730001.
Delegado de Protección de Datos: Ing. Rafael Ortiz
Correo oficial para ejercer derechos: soporte-ti@fam-project.com

Datos que serán tratados:
Los datos proporcionados voluntariamente y necesarios para los fines mencionados, tales como identificación, contacto, información contractual o técnica estrictamente vinculada al trámite o servicio requerido.

Derechos del titular (ARCO-P):
Conforme a los arts. 18 al 25 de la LOPDP, conozco que puedo ejercer mis derechos de acceso, rectificación, actualización, eliminación, oposición, portabilidad y suspensión, dirigiendo una solicitud al correo arriba indicado.

Tiempo de conservación:
Mis datos serán conservados únicamente por el tiempo necesario para cumplir la finalidad declarada y obligaciones legales aplicables.

Seguridad y confidencialidad:
Soy informado(a) de que FAMPROJECT implementa medidas de seguridad técnicas, organizativas y administrativas conforme a los arts. 31 y 32, garantizando la protección y confidencialidad de mis datos.

Carácter libre del consentimiento:
Declaro que otorgo este consentimiento de forma libre, voluntaria, específica, inequívoca e informada, sin presión ni condicionamiento alguno, y que puedo revocarlo en cualquier momento, sin efectos retroactivos, conforme lo establece la ley.

Firma digital:
Este documento se firma digitalmente mediante el token de validación ${tokenId} (código verificado ${codeMasked}) y se encuentra registrado con fecha ${formattedDate} a las ${formattedTime}.

Finalmente, AUTORIZO el tratamiento de mis datos personales bajo las condiciones detalladas en este documento, en cumplimiento de la Ley Orgánica de Protección de Datos Personales del Ecuador.

Firma del titular: ________________________
Nombre: ${clientName}
Cédula: ${cedula}
Fecha: ${formattedDate}
Sello oficial de validación: ${sealCode}
Rubrica digital (token auditado): ${tokenId || "N/A"}
`;
}

function buildConsentQrPayload({ request, token }) {
  if (!token?.id) return null;
  const clientName = request.commercial_name || request.legal_person_business_name || "cliente";
  const info = {
    token: token.id,
    request: request.id,
    client: clientName,
  };
  return JSON.stringify(info);
}

async function shareDriveFilePublic(fileId) {
  if (!fileId) return;
  try {
    await drive.permissions.create({
      fileId,
      supportsAllDrives: true,
      requestBody: {
        role: "reader",
        type: "anyone",
      },
    });
  } catch (error) {
    if (error.code && error.code === 409) {
      return;
    }
    logger.warn({ err: error, fileId }, "No se pudo compartir el QR públicamente");
  }
}

function bufferToStream(buffer) {
  const readable = new Readable();
  readable._read = () => {};
  readable.push(buffer);
  readable.push(null);
  return readable;
}

async function generateConsentDeclarationDocument({ request, token }) {
  if (!request?.drive_folder_id || !docs) return null;
  const docName = `Registro consentimiento - ${request.commercial_name || "Cliente"} - ${padId(request.id)}`;
  let created;
  try {
    ({ data: created } = await drive.files.create({
      requestBody: {
        name: docName,
        mimeType: "application/vnd.google-apps.document",
        parents: [request.drive_folder_id],
      },
      supportsAllDrives: true,
      supportsTeamDrives: true,
      fields: "id, webViewLink",
    }));
    logger.info(
      { requestId: request.id, folderId: request.drive_folder_id, documentId: created.id },
      "Documento de consentimiento generado"
    );
  } catch (error) {
    logger.warn(
      { err: error, requestId: request.id, folderId: request.drive_folder_id },
      "No se pudo crear el documento de consentimiento (carpeta no encontrada o acceso denegado)"
    );
    return null;
  }

  const text = buildConsentDeclarationText({ request, token });
  await docs.documents.batchUpdate({
    documentId: created.id,
    requestBody: {
      requests: [
        {
          insertText: {
            text,
            location: { index: 1 },
          },
        },
      ],
    },
  }).catch((error) => {
    logger.error(
      { err: error, requestId: request.id, documentId: created.id },
      "No se pudo insertar el texto del consentimiento",
    );
  });

  const qrPayload = buildConsentQrPayload({ request, token });
  if (qrPayload) {
    try {
      const qrBuffer = await QRCode.toBuffer(qrPayload, { type: "png", width: 150 });
      const qrFileName = `QR - ${request.commercial_name || request.legal_person_business_name || "Cliente"} - ${padId(
        request.id,
      )}`;
      const qrFile = await uploadBase64File(
        qrFileName,
        qrBuffer.toString("base64"),
        "image/png",
        request.drive_folder_id,
      );
      await shareDriveFilePublic(qrFile.id);
      const qrUri =
        qrFile?.webContentLink ||
        qrFile?.webViewLink ||
        (qrFile?.id ? buildDriveLink(qrFile.id) : null);
      if (qrUri) {
        await docs.documents
          .batchUpdate({
            documentId: created.id,
            requestBody: {
              requests: [
                {
                  insertInlineImage: {
                    uri: qrUri,
                    location: { index: text.length + 1 },
                    objectSize: {
                      height: { magnitude: 100, unit: "PT" },
                      width: { magnitude: 100, unit: "PT" },
                    },
                  },
                },
              ],
            },
          })
          .catch((error) => {
            logger.error(
              { err: error, requestId: request.id, documentId: created.id },
              "No se pudo insertar el QR de consentimiento",
            );
          });
        logger.info(
          { requestId: request.id, qrFileId: qrFile.id, qrUri },
          "QR de consentimiento generado y almacenado",
        );
      }
    } catch (error) {
      logger.warn({ err: error, requestId: request.id }, "No se pudo generar el QR de consentimiento");
    }
  }

  const pdf = await exportPdf(created.id, request.drive_folder_id, `${docName}.pdf`);
  logger.info(
    { requestId: request.id, pdfFileId: pdf?.id, folderId: request.drive_folder_id },
    "Registro de consentimiento exportado a PDF",
  );
  await drive.files.delete({ fileId: created.id, supportsAllDrives: true });

  await logAction({
    user_id: null,
    module: "client_requests",
    action: "generate_consent_record",
    entity: "client_requests",
    entity_id: request.id,
    details: { file_id: pdf?.id || null },
  });

  return pdf;
}

const FORM_VARIANT_META = {
  inspection: {
    label: "Solicitud de Inspección de Ambiente",
  },
  retiro: {
    label: "Solicitud de Retiro de Equipo",
  },
  compra: {
    label: "Proceso de Compra",
  },
  cliente: {
    label: "Ficha de Cliente",
  },
};

const INSPECTION_FORM_PDF_PATH = path.resolve(
  __dirname,
  "../../data/plantillas/F.ST-20_V01_SOLICITUD DE INSPECCION DE AMBIENTE.pdf",
);

function buildHttpError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const CLIENT_STATUS_LABELS = {
  approved: "ya está registrado como cliente",
  pending_approval: "ya tiene una solicitud pendiente de aprobación",
  pending_consent: "ya tiene una solicitud pendiente de consentimiento",
  rejected: "tiene una solicitud rechazada; corrígela desde tus solicitudes en lugar de crear una nueva",
};

// ruc_cedula es UNIQUE en client_requests: avisar antes de que el INSERT/UPDATE falle con 500.
async function findExistingClientByRuc(rucCedula, excludeId = null) {
  const ruc = String(rucCedula || "").trim();
  if (!ruc) return { exists: false };
  const { rows } = await db.query(
    `SELECT id, status, created_by,
            COALESCE(NULLIF(commercial_name, ''), NULLIF(legal_person_business_name, ''),
                     NULLIF(TRIM(CONCAT(natural_person_firstname, ' ', natural_person_lastname)), '')) AS name
       FROM client_requests
      WHERE ruc_cedula = $1 AND ($2::int IS NULL OR id <> $2)
      LIMIT 1`,
    [ruc, excludeId],
  );
  const row = rows[0];
  if (!row) return { exists: false };
  const label = CLIENT_STATUS_LABELS[row.status] || "ya está registrado";
  return {
    exists: true,
    id: row.id,
    status: row.status,
    name: row.name || null,
    message: `El RUC/cédula ${ruc}${row.name ? ` (${row.name})` : ""} ${label}.${
      row.status === "approved" ? " Si necesitas trabajarlo, pide a Backoffice que te lo asigne." : ""
    }`,
  };
}

async function assertRucAvailable(rucCedula, excludeId = null) {
  const existing = await findExistingClientByRuc(rucCedula, excludeId);
  if (existing.exists) {
    const error = buildHttpError(existing.message, 409);
    error.details = { existing_client_request_id: existing.id, status: existing.status };
    throw error;
  }
}

function hashConsentEmailCode(tokenId, code) {
  return crypto.createHash("sha256").update(`${tokenId}:${code}`).digest("hex");
}

function maskConsentCode(lastFour) {
  if (!lastFour) return "código OTP";
  const lastDigits = String(lastFour).slice(-4);
  return `****${lastDigits}`;
}

async function getConsentTokenById(tokenId) {
  if (!tokenId) return null;
  const { rows } = await db.query(
    "SELECT * FROM client_request_consent_tokens WHERE id = $1",
    [tokenId],
  );
  return rows[0] || null;
}

async function sendConsentEmailToken({ user, client_email, recipient_email, client_name }) {
  const normalizedEmail = (recipient_email || client_email || "").trim().toLowerCase();
  if (!normalizedEmail) {
    throw buildHttpError("Debes ingresar el correo del cliente antes de enviar el código.");
  }
  const friendlyName = (client_name || "").trim();
  const tokenId = uuidv4();
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const codeHash = hashConsentEmailCode(tokenId, code);
  const expiresAt = new Date(Date.now() + CONSENT_EMAIL_TOKEN_TTL_MS);

  const insert = await db.query(
    `INSERT INTO client_request_consent_tokens
      (id, client_email, client_name, code_hash, code_last_four, status, expires_at, created_by_email, created_by_user_id)
     VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8)
     RETURNING id, expires_at` ,
    [
      tokenId,
      normalizedEmail,
      friendlyName || null,
      codeHash,
      code.slice(-4),
      expiresAt,
      user?.email || null,
      user?.id || null,
    ],
  );

  const html = `
    <h2>Autorización del tratamiento de datos</h2>
    <p>Hola${friendlyName ? ` ${friendlyName}` : ""},</p>
    <p>Estamos registrando tu ficha como cliente en SPI y necesitamos confirmar que autorizas el uso de tus datos conforme a la LOPDP.</p>
    <p>Comparte el siguiente código con tu asesor comercial para finalizar el proceso:</p>
    <p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${code}</p>
    <p>El código vence en ${Math.round(CONSENT_EMAIL_TOKEN_TTL_MS / 60000)} minutos. Compartirlo implica tu consentimiento expreso para el tratamiento descrito.</p>
    <p>Si no reconoces esta solicitud, ignora este correo.</p>
  `;

  // Un solo camino de envío -- antes se intentaba gmailService.sendEmail (OAuth del
  // usuario) y, ante cualquier error (incluyendo timeouts ambiguos donde Gmail ya
  // habia entregado el mensaje), se caia a sendMail como fallback, duplicando el
  // correo con el mismo codigo. sendMail ya tiene su propia cadena de fallback interna.
  await sendMail({
    to: normalizedEmail,
    subject: "Codigo de autorizacion para tratamiento de datos",
    html,
    senderName: user?.fullname || user?.name || user?.email || "SPI",
    replyTo: user?.email || undefined,
    from: user?.email || undefined,
    gmailUserId: user?.id || null,
  });

  return {
    token_id: insert.rows[0].id,
    expires_at: insert.rows[0].expires_at,
  };
}

async function verifyConsentEmailToken({ user, token_id, code }) {
  const tokenId = (token_id || "").trim();
  const submittedCode = (code || "").trim();
  if (!tokenId || !submittedCode) {
    throw buildHttpError("Debes ingresar el código enviado al correo del cliente.");
  }

  const token = await getConsentTokenById(tokenId);
  if (!token) {
    throw buildHttpError("No encontramos un código válido. Genera uno nuevo.", 404);
  }
  if (token.used_at) {
    throw buildHttpError("Este código ya fue utilizado en otra solicitud.", 409);
  }
  if (token.status === "expired") {
    throw buildHttpError("El código expiró. Solicita uno nuevo.");
  }

  const now = Date.now();
  if (token.expires_at && new Date(token.expires_at).getTime() < now) {
    await db.query(
      "UPDATE client_request_consent_tokens SET status = 'expired', updated_at = now() WHERE id = $1",
      [tokenId],
    );
    throw buildHttpError("El código expiró. Solicita uno nuevo.");
  }

  const hashedAttempt = hashConsentEmailCode(tokenId, submittedCode);
  if (hashedAttempt !== token.code_hash) {
    await db.query(
      "UPDATE client_request_consent_tokens SET attempts = attempts + 1, updated_at = now() WHERE id = $1",
      [tokenId],
    );
    throw buildHttpError("El código ingresado no coincide con el enviado al cliente.");
  }

  const { rows } = await db.query(
    `UPDATE client_request_consent_tokens
      SET status = 'verified',
    attempts = attempts + 1,
    verified_at = now(),
    verified_by_email = $2,
    verified_by_user_id = $3,
    updated_at = now()
     WHERE id = $1
     RETURNING id, verified_at, expires_at, client_email, client_name, code_last_four` ,
    [tokenId, user?.email || null, user?.id || null],
  );
  return rows[0];
}

async function assertVerifiedConsentEmailToken({ tokenId, email }) {
  const token = await getConsentTokenById(tokenId);
  if (!token) {
    throw buildHttpError("Debes validar el código de consentimiento antes de continuar.");
  }
  if (token.used_at) {
    throw buildHttpError("El código ingresado ya fue usado en otra solicitud.", 409);
  }
  if (token.status !== "verified" || !token.verified_at) {
    throw buildHttpError("El código aún no ha sido verificado en el formulario.");
  }
  if (token.expires_at && new Date(token.expires_at).getTime() < Date.now()) {
    await db.query(
      "UPDATE client_request_consent_tokens SET status = 'expired', updated_at = now() WHERE id = $1",
      [token.id],
    );
    throw buildHttpError("El código verificado expiró. Solicita uno nuevo.");
  }
  if (email && token.client_email && token.client_email.toLowerCase() !== email.trim().toLowerCase()) {
    throw buildHttpError("El código pertenece a otro correo. Genera uno nuevo para este cliente.");
  }
  return token;
}

async function markConsentEmailTokenAsUsed(tokenId, requestId) {
  if (!tokenId) return;
  await db.query(
    `UPDATE client_request_consent_tokens
      SET status = 'used', used_at = now(), used_request_id = $2, updated_at = now()
     WHERE id = $1`,
    [tokenId, requestId || null],
  );
}

async function recordConsentEvent({
  client_request_id,
  event_type,
  method,
  details = null,
  actor_email = null,
  actor_role = null,
  actor_name = null,
  ip = null,
  user_agent = null,
  evidence_file_id = null,
}) {
  if (!client_request_id || !event_type || !method) return;
  const query = `
    INSERT INTO client_request_consents
    (client_request_id, event_type, method, details, evidence_file_id, actor_email, actor_role, actor_name, ip, user_agent)
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
  `;
  await db.query(query, [
    client_request_id,
    event_type,
    method,
    details,
    evidence_file_id,
    actor_email,
    actor_role,
    actor_name,
    ip,
    user_agent,
  ]);
}

function formatDate(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" });
}

function getRequestLabel(code, fallback) {
  if (code && REQUEST_TYPE_LABELS[code]) return REQUEST_TYPE_LABELS[code];
  return fallback || code || "Solicitud";
}

function asText(value) {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return formatDate(value);
  return JSON.stringify(value);
}

// ================================================= ================
// 📄 Obtener tipo de solicitud por ID
// ================================================= ================
async function getRequestType(id) {
  const { rows } = await db.query("SELECT * FROM request_types WHERE id=$1", [id]);
  return rows[0];
}

async function ensureRequestTypes() {
  const upserts = DEFAULT_REQUEST_TYPES.map(({ code, title }) =>
    db.query(
      `INSERT INTO request_types (code, title)
       VALUES ($1, $2)
       ON CONFLICT (code) DO UPDATE SET title = excluded.title`,
      [code, title],
    ),
  );

  await Promise.all(upserts);
}

// ================================================= ================
// 🔎 Resolver request_type_id cuando viene como texto
// ================================================= ================
async function resolveRequestTypeId(input) {
  await ensureRequestTypes();
  if (!isNaN(Number(input))) return Number(input);
  const raw = String(input).trim().toLowerCase();
  const aliasToCode = {
    inspection: "F.ST-20",
    inspeccion: "F.ST-20",
    retiro: "F.ST-21",
    compra: "F.ST-19",
    cliente: "F.ST-22",
    credito: "F.VE-02",
    credit: "F.VE-02",
  };
  const codeHint = aliasToCode[raw] || input;
  let q = await db.query(
    `SELECT id FROM request_types WHERE code = $1`,
    [codeHint]
  );
  if (q.rows.length) return q.rows[0].id;
  q = await db.query(
    `SELECT id FROM request_types WHERE code ILIKE $1 OR title ILIKE $1 LIMIT 1`,
    [`%${codeHint}%`]
  );
  if (q.rows.length) return q.rows[0].id;
  throw new Error(
    `No se encontró tipo de solicitud correspondiente a '${input}'.Verifique la tabla request_types.`
  );
}

function resolveSchemaKey(code) {
  const normalized = String(code || "").toUpperCase();
  if (normalized === "F.ST-20") return "inspection";
  if (normalized === "F.ST-21") return "retiro";
  if (normalized === "F.ST-19") return "compra";
  if (normalized === "F.VE-02") return "credito";
  return "cliente";
}

function parseCurrencyLike(value) {
  if (value === undefined || value === null || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const normalized = String(value)
    .replace(/\s/g, "")
    .replace(/\$/g, "")
    .replace(/,/g, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundMoney(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.round(number * 100) / 100;
}

function normalizeCreditPayload(payload = {}) {
  const next = { ...payload };
  if (!next.fecha_solicitud) next.fecha_solicitud = formatDate(new Date());

  const totalIngresos = roundMoney(
    parseCurrencyLike(next.ingresos_negocio) +
    parseCurrencyLike(next.ingresos_relacion_dependencia) +
    parseCurrencyLike(next.otros_ingresos),
  );
  const totalEgresos = roundMoney(
    parseCurrencyLike(next.egresos_negocio) +
    parseCurrencyLike(next.gastos_familiares) +
    parseCurrencyLike(next.prestamos_obligaciones),
  );
  const patrimonio = roundMoney(parseCurrencyLike(next.activos) - parseCurrencyLike(next.pasivos));

  if (next.total_ingresos === undefined || next.total_ingresos === "") next.total_ingresos = totalIngresos;
  if (next.total_egresos === undefined || next.total_egresos === "") next.total_egresos = totalEgresos;
  if (next.patrimonio === undefined || next.patrimonio === "") next.patrimonio = patrimonio;
  if (next.utilidad_perdida_neta === undefined || next.utilidad_perdida_neta === "") {
    next.utilidad_perdida_neta = roundMoney(parseCurrencyLike(next.total_ingresos) - parseCurrencyLike(next.total_egresos));
  }

  return next;
}

function normalizeBooleanLike(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  const normalized = String(value).trim().toLowerCase();
  if (["true", "1", "si", "sí", "yes", "y"].includes(normalized)) return true;
  if (["false", "0", "no", "n"].includes(normalized)) return false;
  return fallback;
}

function normalizeValueBySchema(propertySchema = {}, value) {
  if (propertySchema.type === "boolean") {
    return normalizeBooleanLike(value, false);
  }
  if (value !== undefined && value !== null) return value;
  if (propertySchema.type === "array") return [];
  // Campos opcionales con enum (ej. "origen" en inspection: ausente en
  // solicitudes independientes, solo presente cuando el flujo lo fija
  // automaticamente) no deben rellenarse con "" -- "" nunca es un valor
  // valido del enum, asi que forzarlo rompia la validacion de ajv en toda
  // solicitud creada manualmente sin ese campo. Se deja el campo ausente.
  if (Array.isArray(propertySchema.enum)) return undefined;
  return "";
}

function buildCreditRequestReplacements(payload = {}, req = {}) {
  return CREDIT_REQUEST_TEMPLATE_FIELDS.reduce((acc, field) => {
    let value = payload[field];
    if (field === "asesor_comercial" && !value) value = req.requester_name;
    if (field === "fecha_solicitud" && !value) value = formatDate(req.created_at || new Date());
    acc[field] = asText(value);
    acc[`{{${field}}}`] = asText(value);
    return acc;
  }, {});
}

function normalizePayload(schemaKey, payload) {
  const schema = requestSchemas[schemaKey] || { properties: {} };
  const sourcePayload = schemaKey === "credito" ? normalizeCreditPayload(payload || {}) : (payload || {});
  const normalizedPayload = { ...sourcePayload };
  for (const key of Object.keys(schema.properties || {})) {
    if (key === "equipos") {
      if (Array.isArray(sourcePayload?.equipos)) {
        normalizedPayload.equipos = sourcePayload.equipos.map((e) => ({
          ...e,
          serial_pendiente: normalizeBooleanLike(e?.serial_pendiente, false),
        }));
      } else {
        normalizedPayload.equipos = [];
      }
    } else {
      const normalizedValue = normalizeValueBySchema(schema.properties[key], sourcePayload[key]);
      if (normalizedValue === undefined) {
        delete normalizedPayload[key];
      } else {
        normalizedPayload[key] = normalizedValue;
      }
    }
  }
  normalizedPayload.__form_variant = schemaKey;
  return { normalizedPayload, schema };
}

function getEquipmentEventLabel(typeCode) {
  if (typeCode === "F.ST-21") return "retiro_programado";
  if (typeCode === "F.ST-20") return "inspeccion_solicitada";
  return "solicitud_registrada";
}

function getEquipmentDefaultState(typeCode) {
  if (typeCode === "F.ST-20") return "en_evaluacion";
  if (typeCode === "F.ST-21") return "proceso_retiro";
  return null;
}

function buildEquipmentEntries(payload = {}) {
  const sourceEntries = Array.isArray(payload.equipos) ? payload.equipos : [];
  const normalized = sourceEntries
    .map((item) => ({
      unidad_id: item?.unidad_id || item?.equipo_id || null,
      serial: item?.serial ? String(item.serial).trim() : null,
      estado: item?.estado || item?.estado_equipo || null,
      cantidad: Number.isFinite(Number(item?.cantidad)) ? Number(item.cantidad) : item?.cantidad ?? null,
      serial_pendiente: normalizeBooleanLike(item?.serial_pendiente, false),
    }))
    .filter((entry) => entry.unidad_id || entry.serial);

  if (normalized.length) return normalized;

  const fallback = {
    unidad_id: payload.unidad_id || payload.equipo_id || null,
    serial: payload.serial ? String(payload.serial).trim() : null,
    estado: payload.estado_equipo || payload.estado || null,
    cantidad: Number.isFinite(Number(payload.cantidad)) ? Number(payload.cantidad) : payload.cantidad ?? null,
    serial_pendiente: normalizeBooleanLike(payload.serial_pendiente, false),
  };

  if (fallback.unidad_id || fallback.serial) {
    return [fallback];
  }

  return [];
}

function resolveClientIdFromPayload(payload = {}) {
  const candidate =
    payload.cliente_id ??
    payload.client_id ??
    payload.client_request_id ??
    payload.clientRequestId ??
    payload.client_request_uuid;
  if (candidate === undefined || candidate === null || candidate === "") return null;
  const normalized = Number(candidate);
  return Number.isFinite(normalized) ? Math.trunc(normalized) : null;
}

function buildEquipmentDetail(entry, baseEvent) {
  const parts = [];
  if (entry.estado) parts.push(`estado: ${entry.estado}`);
  if (entry.cantidad || entry.cantidad === 0) parts.push(`cantidad: ${entry.cantidad}`);
  if (entry.serial) parts.push(`serie: ${entry.serial}`);
  return parts.length ? `${baseEvent} (${parts.join("; ")})` : baseEvent;
}

async function logEquipmentHistory({ unidad_id, request_id, evento, detalle = null, cliente_id = null, sucursal_id = null, user_id = null }) {
  if (!unidad_id) return null;
  const normalizedDetalle = normalizeDetalleValue(detalle);
  await db.query(
    `INSERT INTO public.equipos_historial (unidad_id, evento, detalle, request_id, cliente_id, sucursal_id, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now())`,
    [unidad_id, evento, normalizedDetalle, request_id, cliente_id, sucursal_id, user_id],
  );
  return true;
}

// ================================================= ================
// 🧾 Crear solicitud principal con validación AJV + logs
// ================================================= ================
async function createRequest({
  requester_id,
  requester_email = null,
  requester_name = null,
  request_type_id,
  payload,
  files = [],
}) {
  if (!requester_id || !request_type_id) {
    throw new Error("Faltan parámetros obligatorios: requester_id o request_type_id");
  }
  const typeId = await resolveRequestTypeId(request_type_id);
  const version = 1;
  const request_group_id = uuidv4();
  const typeRow = await getRequestType(typeId);
  if (!typeRow) throw new Error("Tipo de solicitud no válido");

  const code = String(typeRow.code || "").toUpperCase();
  const schemaKey = resolveSchemaKey(code);

  const { normalizedPayload, schema } = normalizePayload(schemaKey, payload);
  const validate = ajv.compile(schema);
  const valid = validate(normalizedPayload || {});

  if (!valid) {
    const errors = validate.errors
      .map((e) => `${e.instancePath || e.keyword} ${e.message} `)
      .join(", ");
    const validationDetails = {
      request_type_id,
      schemaKey,
      payload: normalizedPayload,
      originalPayload: payload,
      errors: validate.errors,
    };
    logger.warn(validationDetails, "⚠️ Validación AJV fallida al crear solicitud");
    const err = new Error(`Datos de solicitud inválidos(${schemaKey}): ${errors} `);
    err.validationErrors = validate.errors;
    err.schemaKey = schemaKey;
    err.normalizedPayload = normalizedPayload;
    throw err;
  }

  let requesterRole = null;
  try {
    const { rows } = await db.query(
      "SELECT email, fullname, name, role FROM users WHERE id = $1 LIMIT 1",
      [requester_id]
    );
    if (rows[0]) {
      requester_email = requester_email || rows[0].email;
      requester_name = requester_name || rows[0].fullname || rows[0].name;
      requesterRole = rows[0].role || null;
    }
  } catch (userErr) {
    logger.warn({ userErr }, "No se pudo obtener datos del solicitante");
  }

  const isJefeComercial = (requesterRole || "").toLowerCase() === "jefe_comercial";
  if (schemaKey === "credito" && !normalizedPayload.asesor_comercial) {
    normalizedPayload.asesor_comercial = requester_name || requester_email || "";
  }

  logger.info(
    {
      requester_id,
      requester_email,
      request_type: code,
      cliente: normalizedPayload?.nombre_cliente,
    },
    "📄 Creando solicitud comercial"
  );
  const insert = await db.query(
    `INSERT INTO requests(request_group_id, requester_id, request_type_id, payload, status, version_number)`
    + `VALUES($1, $2, $3, $4, 'pendiente', $5) RETURNING * `,
    [request_group_id, requester_id, typeId, JSON.stringify(normalizedPayload), version]
  );
  const request = insert.rows[0];

  await db.query(
    `INSERT INTO request_versions(request_id, version_number, payload)`
    + `VALUES($1, $2, $3)`,
    [request.id, version, JSON.stringify(normalizedPayload)]
  );

  setImmediate(() => {
    syncEquipmentOnCreate({
      requestId: request.id,
      typeCode: code,
      payload: normalizedPayload,
    }).catch((err) => logger.warn({ err }, "No se pudo registrar equipo desde creación de solicitud"));
  });

  await logAction({
    user_id: requester_id,
    module: "requests",
    action: "create",
    entity: "requests",
    entity_id: request.id,
  });

  if (files?.length) {
    await saveAttachment({
      request_id: request.id,
      files,
      uploaded_by: requester_id,
    });
  }

  const shouldGenerateActa = isJefeComercial || ["F.ST-20", "F.ST-21", "F.VE-02"].includes(code);

  let doc = null;
  if (shouldGenerateActa) {
    try {
      doc = await generateActa(request.id, requester_id, schemaKey);
    } catch (e) {
      logger.error("❌ Error generando acta:", e);
    }
  }

  const requesterProfile = await resolveRequesterProfile({
    requester_id,
    requester_email,
    requester_name,
  });

  if (requesterProfile) {
    await notifyTechnicalApprovers({
      request,
      requester: requesterProfile,
      requestType: typeRow,
      payload: normalizedPayload,
      document: doc,
    });
  }

  return {
    message: "Solicitud creada correctamente",
    request,
    document: doc,
  };
}

async function getRequestContext(request_id) {
  const { rows } = await db.query(
    `SELECT r.id,
    r.payload,
    rt.code AS type_code,
      rt.title AS type_title,
        d.code AS department_code,
          d.name AS department_name
     FROM requests r
     JOIN request_types rt ON r.request_type_id = rt.id
     LEFT JOIN users u ON u.id = r.requester_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE r.id = $1`,
    [request_id]
  );
  const ctx = rows[0];
  if (ctx && typeof ctx.payload === "string") {
    try {
      ctx.payload = JSON.parse(ctx.payload);
    } catch {
      ctx.payload = {};
    }
  }
  return ctx;
}

function inferDepartmentFallback(typeCode) {
  if ((typeCode || "").toUpperCase().startsWith("F.ST")) return "Servicio Técnico";
  return null;
}

async function resolveRequestFolder(request_id, templateCode) {
  const ctx = await getRequestContext(request_id);
  if (!ctx) throw new Error(`No se encontró contexto para solicitud ${request_id} `);
  const payloadVariant = ctx.payload?.__form_variant;
  const templateHint = templateCode || payloadVariant || ctx.type_code;
  const inferredDepartment = inferDepartmentFallback(ctx.type_code);
  const departmentName = ctx.department_name || inferredDepartment || ctx.department_code;
  const departmentCode = ctx.department_code || inferredDepartment || ctx.department_name;

  try {
    const clientName = ctx.payload?.nombre_cliente || null;
    const folders = await resolveRequestDriveFolders({
      requestId: request_id,
      requestTypeCode: ctx.type_code,
      requestTypeTitle: ctx.type_title,
      departmentCode,
      departmentName,
      templateCode: templateHint,
      clientName, // ← Pasar nombre de cliente para carpetas identificables
    });
    return { ctx, folders };
  } catch (err) {
    logger.warn(
      "⚠️ No se pudo resolver la ruta en Drive para la solicitud %s (%s). Se usará la carpeta base.",
      request_id,
      err.message
    );
    const fallbackParent =
      process.env.DRIVE_REQUESTS_FOLDER_ID ||
      process.env.DRIVE_DOCS_FOLDER_ID ||
      process.env.DRIVE_FOLDER_ID ||
      process.env.DRIVE_ROOT_FOLDER_ID;
    if (!fallbackParent) throw err;
    const fallbackFolder = await ensureFolder(`REQ - ${padId(request_id)} `, fallbackParent);
    return {
      ctx,
      folders: {
        rootId: fallbackParent,
        departmentFolderId: fallbackParent,
        typeFolderId: fallbackParent,
        requestFolderId: fallbackFolder.id,
      },
    };
  }
}

async function saveAttachment({ request_id, files, uploaded_by, driveFolderId }) {
  const { folders } = await resolveRequestFolder(request_id);
  const parentFolder =
    folders.requestFolderId ||
    driveFolderId ||
    folders.typeFolderId ||
    folders.departmentFolderId ||
    folders.rootId;

  const uploadedFiles = [];
  for (const f of files || []) {
    const rawBuffer = f?.buffer;
    const existingBase64 = typeof f?.base64 === "string" ? f.base64 : null;
    let contentBuffer = null;
    let base64Content = null;

    // Si ya tenemos base64, usarlo directamente
    if (existingBase64) {
      base64Content = existingBase64.includes(",") 
        ? existingBase64.split(",").pop()?.trim() 
        : existingBase64;
    }
    // Si tenemos buffer, convertirlo a base64 una sola vez
    else if (rawBuffer && Buffer.isBuffer(rawBuffer)) {
      base64Content = rawBuffer.toString("base64");
    }
    else if (typeof rawBuffer === "object" && rawBuffer?.bytes && ArrayBuffer.isView(rawBuffer?.buffer)) {
      // Optimizado: evitar crear Buffer innecesario si ya tenemos bytes
      base64Content = Buffer.from(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength).toString("base64");
    }

    if (!base64Content) {
      logger.warn(
        {
          file: f?.name || f?.originalname,
          hasBuffer: !!rawBuffer,
          hasBase64: !!existingBase64,
        },
        "Ignorando archivo sin contenido para adjuntar"
      );
      continue;
    }

    const name = f.originalname || f.name || `archivo - ${Date.now()} `;
    const mime = f.mimetype || "application/octet-stream";
    const uploaded = await uploadBase64File(name, base64Content, mime, parentFolder);
    const { id, webViewLink, content_hash_sha256, hash_algorithm } = uploaded;
    
    uploadedFiles.push({ id, link: webViewLink });
    await db.query(
      `INSERT INTO request_attachments(request_id, drive_file_id, drive_link, mime_type, uploaded_by, title, content_hash_sha256, hash_algorithm)`
      + `VALUES($1, $2, $3, $4, $5, $6, $7, $8)`,
      [request_id, id, webViewLink, mime, uploaded_by, name, content_hash_sha256, hash_algorithm]
    );
  }

  await logAction({
    user_id: uploaded_by,
    module: "requests",
    action: "upload_attachment",
    entity: "requests",
    entity_id: request_id,
    details: { count: uploadedFiles.length },
  });

  return uploadedFiles;
}

async function resolveEquipmentDisplayData(equipos = []) {
  const normalizedEquipos = Array.isArray(equipos) ? equipos.slice(0, 4) : [];
  const unidadIds = [
    ...new Set(
      normalizedEquipos
        .map((entry) => Number(entry?.unidad_id))
        .filter((id) => Number.isFinite(id)),
    ),
  ];
  const details = {};

  if (unidadIds.length) {
    const { rows } = await db.query(
      `SELECT eu.id, eu.estado, eu.serial,
              em.nombre AS modelo_nombre, em.modelo, em.fabricante
         FROM public.equipos_unidad eu
         LEFT JOIN public.equipos_modelo em ON em.id = eu.modelo_id
        WHERE eu.id = ANY($1::int[])`,
      [unidadIds],
    );
    rows.forEach((row) => {
      details[row.id] = row;
    });
  }

  return normalizedEquipos.map((entry) => {
    const detail = details[Number(entry.unidad_id)] || {};
    const rawState = String(entry.estado || detail.estado || "").toLowerCase();
    const displayState = rawState === "cu" ? "CU" : "Nuevo";
    const displayName =
      entry.nombre_equipo ||
      detail.modelo_nombre ||
      detail.modelo ||
      detail.nombre ||
      entry.nombre ||
      entry.equipo_nombre ||
      "Equipo";
    return {
      ...entry,
      displayName,
      displayState,
    };
  });
}

function buildInspectionExtrasText(payload = {}) {
  const extras = [payload.accesorios, payload.anotaciones]
    .map((item) => asText(item).trim())
    .filter(Boolean);
  return extras.join(" | ");
}

async function generateInspectionFormPdf({
  request_id,
  uploaded_by,
  folderId,
  payload,
  req,
  equipos,
  docLabel,
  normalizedCode,
  paddedId,
  variantKey,
}) {
  if (!fs.existsSync(INSPECTION_FORM_PDF_PATH)) {
    throw new Error(`Plantilla de inspeccion no encontrada: ${INSPECTION_FORM_PDF_PATH}`);
  }

  const sourcePdfBytes = fs.readFileSync(INSPECTION_FORM_PDF_PATH);
  const pdfDoc = await PdfLibDocument.load(sourcePdfBytes);
  const form = pdfDoc.getForm();
  const baseFont = await pdfDoc.embedFont(StandardFonts.TimesRoman);

  const setTextField = (fieldName, value, { fontSize = 10 } = {}) => {
    const textField = form.getTextField(fieldName);
    try {
      textField.setFontSize(fontSize);
    } catch (error) {
      // Algunos campos de esta plantilla (ej. "cliente") no traen /DA
      // (default appearance) en el PDF fuente, y pdf-lib no puede fijar el
      // tamaño de fuente in-place en ese caso (regex sobre el DA existente).
      // Se sintetiza un /DA valido desde cero: el nombre de fuente ("Helv")
      // es solo un token, pdf-lib no lo resuelve contra recursos reales al
      // hornear la apariencia -- solo importa el tamaño numerico, que es lo
      // unico que getDefaultFontSize() lee. Sin esto, el campo se renderiza
      // con auto-size (mucho mas grande que el resto, ej. "cliente").
      try {
        textField.acroField.setDefaultAppearance(`/Helv ${fontSize} Tf 0 g`);
      } catch (fallbackError) {
        logger.warn({ fieldName, error: error.message, fallbackError: fallbackError.message }, "No se pudo fijar tamaño de fuente en campo F.ST-20, se usa el default");
      }
    }
    textField.setText(asText(value));
    textField.updateAppearances(baseFont);
  };

  const firstFourEquipments = Array.isArray(equipos) ? equipos.slice(0, 4) : [];
  const reqLisValue =
    typeof payload?.requiere_lis === "boolean"
      ? (payload.requiere_lis ? "Si" : "No")
      : asText(payload?.requiere_lis);

  setTextField("asesor", req?.requester_name || "");
  setTextField("fecha", formatDate(req?.created_at));
  setTextField("correo", req?.requester_email || "");
  setTextField("cliente", payload?.nombre_cliente || "");
  setTextField("dir_cliente", payload?.direccion_cliente || "");
  setTextField("pc_cliente", payload?.persona_contacto || "");
  setTextField("cp_cliente", payload?.celular_contacto || "");
  setTextField("fecha_ins", payload?.fecha_instalacion ? formatDate(payload.fecha_instalacion) : "");
  setTextField("req_lis", reqLisValue);
  setTextField("Acc_extras", buildInspectionExtrasText(payload));
  setTextField("obs", payload?.observaciones || "");

  for (let i = 0; i < 4; i += 1) {
    const equipment = firstFourEquipments[i];
    const name = equipment?.displayName || equipment?.nombre_equipo || "";
    const state = equipment?.displayState || equipment?.estado || "";
    setTextField(`equipo_${i + 1}`, name);
    setTextField(`e_equipo_${i + 1}`, state);
  }

  securePdfForm(form);
  const pdfBytes = await pdfDoc.save();
  const pdfName = `${docLabel} - ${normalizedCode}-${paddedId}.pdf`;
  const stored = await uploadBase64File(
    pdfName,
    Buffer.from(pdfBytes).toString("base64"),
    "application/pdf",
    folderId,
  );
  const pdfLink = stored?.webViewLink || (stored?.id ? buildDriveLink(stored.id) : null);

  await db.query(
    `INSERT INTO request_attachments (request_id, drive_file_id, drive_link, mime_type, uploaded_by, title)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [request_id, stored.id, pdfLink, "application/pdf", uploaded_by, pdfName],
  );

  await logAction({
    user_id: uploaded_by,
    module: "requests",
    action: "generate_acta_pdf_template",
    entity: "requests",
    entity_id: request_id,
    details: { template_file: path.basename(INSPECTION_FORM_PDF_PATH), variant: variantKey || "inspection" },
  });

  return {
    id: stored.id,
    link: pdfLink,
    pdfId: stored.id,
    pdfLink,
    name: pdfName,
    variant: variantKey,
    source: "local_pdf_template",
  };
}

async function generateActa(request_id, uploaded_by, options = {}) {
  let formVariant = null;
  if (typeof options === "string") formVariant = options;
  else if (options && typeof options === "object") formVariant = options.formVariant || options.variant || null;

  const { ctx, folders } = await resolveRequestFolder(request_id, formVariant);
  const folderId = folders.requestFolderId;

  const { rows } = await db.query(
    `SELECT r.*, rt.code AS type_code, rt.title AS type_title,
    u.fullname AS requester_name, u.email AS requester_email
     FROM requests r
     JOIN request_types rt ON r.request_type_id = rt.id
     LEFT JOIN users u ON u.id = r.requester_id
     WHERE r.id = $1`,
    [request_id]
  );

  const req = rows[0];
  if (!req) throw new Error("Solicitud no encontrada");
  const payloadRaw = typeof req.payload === "string" ? JSON.parse(req.payload) : req.payload || {};
  const typeCode = (req.type_code || "").trim().toUpperCase();
  const variantKey = (formVariant || payloadRaw.__form_variant || ctx.payload?.__form_variant || "").toLowerCase();
  const variantMeta = FORM_VARIANT_META[variantKey] || {};
  const paddedId = padId(request_id);
  const normalizedCode = typeCode || "ACTA";
  const pdfBaseName = `${normalizedCode} -${paddedId} `;
  const docLabel = variantMeta.label || req.type_title || "Acta";
  const payload = payloadRaw || {};
  const resolvedEquipments = await resolveEquipmentDisplayData(payload.equipos);
  const equipos = resolvedEquipments || [];

  const buildFallbackPdf = async () => {
    const fallbackName = `${docLabel} - ${pdfBaseName}.pdf`;
    const buffer = await new Promise((resolve, reject) => {
      const pdfDoc = new PDFKitDocument({ margin: 50 });
      const chunks = [];
      pdfDoc.on("data", (chunk) => chunks.push(chunk));
      pdfDoc.on("end", () => resolve(Buffer.concat(chunks)));
      pdfDoc.on("error", reject);

      const title = `${docLabel}`;
      pdfDoc.font("Times-Bold").fontSize(10).text(title, { underline: true });
      pdfDoc.moveDown();
      pdfDoc.font("Times-Roman").fontSize(10).text(`Solicitud: ${request_id}`);
      pdfDoc.text(`Cliente: ${payload.nombre_cliente || ""}`);
      pdfDoc.text(`Dirección: ${payload.direccion_cliente || ""}`);
      pdfDoc.text(`Contacto: ${payload.persona_contacto || ""}`);
      pdfDoc.text(`Teléfono: ${payload.celular_contacto || ""}`);
      const fechaInstalacionRaw = payload.fecha_instalacion || payload.fecha_retiro || payload.fecha_tentativa_visita || "";
      if (fechaInstalacionRaw) {
        pdfDoc.text(`Fecha instalación: ${formatDate(fechaInstalacionRaw)}`);
      }
      pdfDoc.moveDown();
      pdfDoc.text("Equipos:");
      if (equipos.length) {
        equipos.forEach((eq, idx) => {
          const name = eq.displayName || eq.nombre_equipo || "Equipo";
          const state = eq.displayState || eq.estado || "";
          pdfDoc.text(`• ${idx + 1}. ${name} ${state ? `(${state})` : ""}`);
        });
      } else {
        pdfDoc.text("Sin equipos registrados");
      }
      if (payload.observaciones) {
        pdfDoc.moveDown();
        pdfDoc.text(`Observaciones: ${payload.observaciones}`);
      }
      pdfDoc.end();
    });

    const stored = await uploadBase64File(
      fallbackName,
      buffer.toString("base64"),
      "application/pdf",
      folderId,
    );

    await db.query(
      `INSERT INTO request_attachments (request_id, drive_file_id, drive_link, mime_type, uploaded_by, title)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [request_id, stored.id, stored.webViewLink || null, "application/pdf", uploaded_by, fallbackName]
    );

    await logAction({ user_id: uploaded_by, module: "requests", action: "generate_acta_fallback", entity: "requests", entity_id: request_id });

    logger.warn(
      {
        request_id,
        template: null,
        pdf_id: stored.id,
      },
      "📄 Acta generada en Drive (fallback PDF)"
    );

    return {
      id: stored.id,
      link: stored.webViewLink || null,
      pdfId: stored.id,
      pdfLink: stored.webViewLink || null,
      name: fallbackName,
      variant: variantKey,
      fallback: true,
    };
  };

  if (typeCode === "F.ST-20") {
    return await generateInspectionFormPdf({
      request_id,
      uploaded_by,
      folderId,
      payload,
      req,
      equipos,
      docLabel,
      normalizedCode,
      paddedId,
      variantKey,
    });
  }

  const templateId = getSolicitudTemplateId(typeCode);
  if (!templateId) {
    logger.warn(
      { request_id, typeCode },
      "No se encontró plantilla de acta, usando PDF de respaldo"
    );
    return await buildFallbackPdf();
  }

  try {
    const docName = `${docLabel} - ${pdfBaseName} `;
    const doc = await copyTemplate(templateId, docName, folderId);
    const equipmentTags = {};
    for (let i = 0; i < 4; i += 1) {
      const equipo = equipos[i];
      const nameTag = `<<N_Equipo${i + 1}>>`;
      const stateTag = `<<E_Equipo${i + 1}>>`;

      if (equipo) {
        equipmentTags[nameTag] = asText(equipo.displayName);
        equipmentTags[stateTag] = asText(equipo.displayState);
      } else {
        equipmentTags[nameTag] = "";
        equipmentTags[stateTag] = "";
      }
    }

    const fechaInstalacionRaw = payload.fecha_instalacion || payload.fecha_retiro || payload.fecha_tentativa_visita || "";
    const creditRequestReplacements = typeCode === "F.VE-02"
      ? buildCreditRequestReplacements(payload, req)
      : {};
    const replacements = {
      ID_SOLICITUD: asText(request_id),
      NOMBRE_CLIENTE: asText(payload.nombre_cliente),
      DIRECCION_CLIENTE: asText(payload.direccion_cliente),
      PERSONA_CONTACTO: asText(payload.persona_contacto),
      CELULAR_CONTACTO: asText(payload.celular_contacto),
      FECHA_INSTALACION: asText(fechaInstalacionRaw),
      EQUIPOS: equipos.map((e) => `${asText(e.displayName)} (${asText(e.displayState)})`).join(", "),
      ACCESORIOS: asText(payload.accesorios),
      ANOTACIONES: asText(payload.anotaciones),
      OBSERVACIONES: asText(payload.observaciones),
      SOLICITANTE: asText(req.requester_name),
      FECHA: formatDate(req.created_at) || new Date().toLocaleDateString("es-EC"),
      "<<Solicitante>>": asText(req.requester_name),
      "<<Fecha>>": formatDate(req.created_at),
      "<<Email>>": asText(payload.email_cliente || req.requester_email),
      "<<Cliente>>": asText(payload.nombre_cliente),
      "<<Direccion>>": asText(payload.direccion_cliente),
      "<<Contacto>>": asText(payload.persona_contacto),
      "<<Celular>>": asText(payload.celular_contacto),
      "<<F_Instalacion>>": fechaInstalacionRaw ? formatDate(fechaInstalacionRaw) : "",
      "<<Accesorios>>": asText(payload.accesorios),
      "<<Observaciones>>": asText(payload.observaciones || payload.anotaciones),
      "<<LIS>>": typeof payload.requiere_lis === "boolean" ? (payload.requiere_lis ? "Sí" : "No") : asText(payload.requiere_lis),
      ...equipmentTags,
      ...creditRequestReplacements,
    };

    await replaceTags(doc.id, replacements);

    const pdf = await exportPdf(doc.id, folderId, pdfBaseName);
    const docLink = `https://drive.google.com/file/d/${doc.id}/view`;
    const pdfLink = pdf?.webViewLink || (pdf ? `https://drive.google.com/file/d/${pdf.id}/view` : null);
    const attachmentTitle = `${docLabel} (${pdfBaseName}`;

    if (pdf) {
      await db.query(
        `INSERT INTO request_attachments (request_id, drive_file_id, drive_link, mime_type, uploaded_by, title) VALUES ($1,$2,$3,$4,$5,$6)`,
        [request_id, pdf.id, pdfLink, "application/pdf", uploaded_by, attachmentTitle]
      );
    } else {
      await db.query(
        `INSERT INTO request_attachments (request_id, drive_file_id, drive_link, mime_type, uploaded_by, title) VALUES ($1,$2,$3,$4,$5,$6)`,
        [request_id, doc.id, docLink, "application/vnd.google-apps.document", uploaded_by, attachmentTitle]
      );
    }

    if (pdf) await drive.files.delete({ fileId: doc.id, supportsAllDrives: true });

    await logAction({ user_id: uploaded_by, module: "requests", action: "generate_acta", entity: "requests", entity_id: request_id });

    logger.info(
      {
        request_id,
        template: templateId,
        doc_id: doc.id,
        pdf_id: pdf?.id || null,
      },
      "📄 Acta generada en Drive"
    );

    return { id: pdf?.id || doc.id, link: pdfLink || docLink, docId: doc.id, docLink, pdfId: pdf?.id || null, pdfLink: pdfLink || null, name: pdfBaseName, variant: variantKey };
  } catch (error) {
    logger.error({ err: error, request_id }, "Error generando acta con plantilla, usando fallback");
    return await buildFallbackPdf();
  }
}

async function generateClientApprovalLetter({ request, approvedBy }) {
  if (!CLIENT_APPROVAL_TEMPLATE_ID) return null;
  if (!request?.drive_folder_id) return null;

  const paddedId = padId(request.id);
  const clientName = request.commercial_name || request.legal_person_business_name || "Cliente";
  const docBaseName = `Oficio de aprobación - ${clientName} - ${paddedId}`;

  try {
    const doc = await copyTemplate(CLIENT_APPROVAL_TEMPLATE_ID, docBaseName, request.drive_folder_id);
    const approvedAt = request.approved_at ? new Date(request.approved_at) : new Date();
    const approverName = approvedBy?.fullname || approvedBy?.name || approvedBy?.email || "Equipo de SPI";

    await replaceTags(doc.id, {
      CLIENTE: clientName,
      RUC: request.ruc_cedula || "",
      SOLICITUD: String(request.id),
      FECHA: formatDate(approvedAt),
      HORA: approvedAt.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" }),
      APROBADOR: approverName,
      CORREO_APROBADOR: approvedBy?.email || "",
      ESTADO: "Aprobada",
      FECHA_SOLICITUD: formatDate(request.created_at),
    });

    const pdf = await exportPdf(doc.id, request.drive_folder_id, `${docBaseName}.pdf`);
    await drive.files.delete({ fileId: doc.id, supportsAllDrives: true });

    await logAction({
      user_id: approvedBy?.id || null,
      module: "client_requests",
      action: "generate_approval_letter",
      entity: "client_requests",
      entity_id: request.id,
      details: { file_id: pdf?.id || null },
    });

    return pdf;
  } catch (error) {
    logger.error({ err: error }, "Error generando oficio de aprobación");
    return null;
  }
}

async function addDriveAttachment({ request_id, drive_file_id, title, mime_type = "application/pdf" }) {
  if (!drive_file_id) return null;
  const drive_link = buildDriveLink(drive_file_id);
  const { rows } = await db.query(
    `INSERT INTO request_attachments (request_id, drive_file_id, drive_link, mime_type, uploaded_by, title)
     VALUES ($1, $2, $3, $4, NULL, $5)
     RETURNING *`,
    [request_id, drive_file_id, drive_link, mime_type, title || "Documento adjunto"],
  );

  const newDoc = rows[0];

  // Resolver integridad en segundo plano para adjuntos existentes
  if (newDoc && drive_file_id) {
    resolveExternalDriveIntegrity(drive_file_id, driveInstance)
      .then(async (result) => {
        if (result) {
          await db.query(
            `UPDATE request_attachments SET content_hash_sha256 = $1, hash_algorithm = $2 WHERE id = $3`,
            [result.hash, result.algorithm, newDoc.id],
          );
          logger.info({ fileId: drive_file_id }, "Integridad resuelta para adjunto de solicitud");
        }
      })
      .catch((err) => logger.warn({ err }, "Error asíncrono resolviendo integridad de adjunto"));
  }

  await logAction({
    module: "requests",
    action: "attach_existing_file",
    entity: "requests",
    entity_id: request_id,
    details: { drive_file_id, title },
  });

  return rows[0];
}

async function getRequestFull(id) {
  const { rows } = await db.query(
    `SELECT r.*, u.email AS requester_email, rt.title AS type_title, rt.code AS type_code
     FROM requests r
     LEFT JOIN users u ON u.id=r.requester_id
     LEFT JOIN request_types rt ON rt.id=r.request_type_id
     WHERE r.id=$1`,
    [id]
  );
  const request = rows[0];
  if (!request) return null;
  request.type_title = getRequestLabel(request.type_code, request.type_title);
  const attachments = (await db.query("SELECT * FROM request_attachments WHERE request_id=$1", [id])).rows;
  const documents = attachments.filter((a) => a.mime_type === "application/vnd.google-apps.document");
  return { request, attachments, documents };
}

function assertCreditDecisionPayload({ action, payload = {} }) {
  const normalizedAction = String(action || "").trim().toLowerCase();
  if (!["approve", "reject"].includes(normalizedAction)) {
    throw buildHttpError("Accion invalida. Usa approve o reject.", 400);
  }

  const required = normalizedAction === "approve"
    ? [
      "monto_sugerido_jefe_comercial",
      "validacion_referencias",
      "monto_credito_autorizado",
      "plazo_credito_autorizado",
    ]
    : ["validacion_referencias", "observaciones_validacion"];

  const missing = required.filter((key) => {
    const value = payload[key];
    return value === undefined || value === null || String(value).trim() === "";
  });

  if (missing.length) {
    throw buildHttpError(`Faltan campos internos para resolver la solicitud: ${missing.join(", ")}`, 400);
  }
}

async function processCreditRequestDecision({ id, user, action, payload = {} }) {
  const normalizedAction = String(action || "").trim().toLowerCase();
  assertCreditDecisionPayload({ action: normalizedAction, payload });

  const { rows } = await db.query(
    `SELECT r.*, rt.code AS type_code, rt.title AS type_title, u.email AS requester_email, u.fullname AS requester_name
       FROM requests r
       JOIN request_types rt ON rt.id = r.request_type_id
       LEFT JOIN users u ON u.id = r.requester_id
      WHERE r.id = $1
      LIMIT 1`,
    [id],
  );
  const request = rows[0];
  if (!request) throw buildHttpError("Solicitud no encontrada", 404);
  if (String(request.type_code || "").toUpperCase() !== "F.VE-02") {
    throw buildHttpError("Esta accion solo aplica a solicitudes de credito F.VE-02", 400);
  }

  const currentStatus = String(request.status || "").toLowerCase();
  if (["aprobado", "rechazado", "cancelado", "cancelled", "approved", "rejected"].includes(currentStatus)) {
    throw buildHttpError(`La solicitud ya fue resuelta (estado: ${request.status}).`, 409);
  }

  const currentPayload = typeof request.payload === "string"
    ? JSON.parse(request.payload || "{}")
    : request.payload || {};
  const now = new Date();
  const internalPayload = {
    monto_sugerido_jefe_comercial: payload.monto_sugerido_jefe_comercial ?? "",
    validacion_referencias: payload.validacion_referencias ?? "",
    decision_solicitud: normalizedAction === "approve" ? "APROBADA" : "NEGADA",
    monto_credito_autorizado: normalizedAction === "approve" ? payload.monto_credito_autorizado ?? "" : "",
    plazo_credito_autorizado: normalizedAction === "approve" ? payload.plazo_credito_autorizado ?? "" : "",
    fecha_resolucion: payload.fecha_resolucion || formatDate(now),
    observaciones_validacion: payload.observaciones_validacion || "",
  };
  const nextPayload = normalizeCreditPayload({ ...currentPayload, ...internalPayload });
  const nextStatus = normalizedAction === "approve" ? "aprobado" : "rechazado";

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const updatedResult = await client.query(
      `UPDATE requests
          SET payload = $1,
              status = $2,
              updated_at = now()
        WHERE id = $3
        RETURNING *`,
      [JSON.stringify(nextPayload), nextStatus, id],
    );
    await client.query(
      `INSERT INTO request_approvals (request_id, approver_id, used, action, comments, acted_at)
       VALUES ($1, $2, TRUE, $3, $4, now())`,
      [
        id,
        user?.id || null,
        normalizedAction === "approve" ? "approve" : "reject",
        nextPayload.observaciones_validacion || nextPayload.validacion_referencias || null,
      ],
    );
    await client.query("COMMIT");

    const updated = updatedResult.rows[0];
    let document = null;
    try {
      document = await generateActa(id, user?.id || request.requester_id, "credito");
    } catch (error) {
      logger.error({ error, requestId: id }, "No se pudo regenerar la solicitud de credito con decision financiera");
    }

    setImmediate(async () => {
      try {
        if (request.requester_id) {
          const notify = nextStatus === "aprobado"
            ? notificationManager.notifyRequestApproved
            : notificationManager.notifyRequestRejected;
          await notify.call(notificationManager, request.requester_id, id, {
            request_type: request.type_code,
            acted_at: now.toISOString(),
          });
        }
      } catch (error) {
        logger.warn({ error, requestId: id }, "No se pudo notificar decision de credito");
      }
    });

    return {
      request: { ...updated, payload: nextPayload, type_code: request.type_code, type_title: request.type_title },
      document,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function listRequests({ page = 1, pageSize = 50, status, q, type, requester_id }) {
  const offset = (page - 1) * pageSize;
  const fromAndJoins = `
    FROM requests r
    LEFT JOIN users u ON u.id = r.requester_id
    LEFT JOIN request_types rt ON rt.id = r.request_type_id
    LEFT JOIN LATERAL (
      SELECT comments AS rejection_reason, acted_at AS rejected_at
      FROM request_approvals ra
      WHERE ra.request_id = r.id AND ra.action = 'reject'
      ORDER BY ra.acted_at DESC
      LIMIT 1
    ) last_reject ON TRUE
    -- F.ST-20: tecnico asignado y fecha coordinada viven en el cronograma; la bandeja de servicio los muestra.
    LEFT JOIN LATERAL (
      SELECT a.user_id, a.activity_date, COALESCE(au.fullname, au.name, au.email) AS user_name
        FROM servicio.cronograma_actividades_tecnicas a
        LEFT JOIN users au ON au.id = a.user_id
       WHERE rt.code = 'F.ST-20' AND a.source_type = 'solicitud_inspeccion' AND a.source_id = r.id::text
       ORDER BY a.id DESC
       LIMIT 1
    ) insp ON TRUE
  `;
  let whereClauses = "WHERE 1=1";
  const params = [];
  let paramIndex = 1;

  if (type) {
    try {
      const typeId = await resolveRequestTypeId(type);
      whereClauses += ` AND r.request_type_id = $${paramIndex++}`;
      params.push(typeId);
    } catch (e) {
      // Si el tipo no existe, retornamos lista vacía o ignoramos.
      // Retornar vacío es más correcto para un filtro fallido.
      return { rows: [], total: 0 };
    }
  }

  if (requester_id) {
    whereClauses += ` AND r.requester_id = $${paramIndex++}`;
    params.push(requester_id);
  }

  if (status) {
    whereClauses += ` AND r.status = $${paramIndex++}`;
    params.push(status);
  }
  if (q) {
    whereClauses += ` AND (LOWER(rt.title) LIKE $${paramIndex} OR LOWER(u.email) LIKE $${paramIndex} OR CAST(r.id AS TEXT) LIKE $${paramIndex})`;
    params.push(`%${q.toLowerCase()}%`);
    paramIndex++;
  }
  const dataParams = [...params, pageSize, offset];
  const dataQuery = `
    SELECT r.*, u.email AS requester_email, rt.title AS type_title, rt.code AS type_code,
      last_reject.rejection_reason, last_reject.rejected_at,
      -- F.ST-20: tecnico asignado (vive en el cronograma), para que la bandeja sepa quien registra el resultado.
      insp.user_id AS inspection_assigned_user_id,
      insp.user_name AS inspection_assigned_user_name,
      to_char(insp.activity_date, 'YYYY-MM-DD') AS inspection_scheduled_date,
      COUNT(*) OVER() AS total_count
    ${fromAndJoins}
    ${whereClauses}
    ORDER BY r.created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}
  `;
  const { rows } = await db.query(dataQuery, dataParams);
  const total = rows.length > 0 ? parseInt(rows[0].total_count, 10) : 0;
  const mappedRows = rows.map(({ total_count, ...row }) => ({
    ...row,
    type_title: getRequestLabel(row.type_code, row.type_title),
  }));
  return { count: total, rows: mappedRows };
}

async function syncEquipmentOnCreate({ requestId, typeCode, payload }) {
  const entries = buildEquipmentEntries(payload || {});
  if (!entries.length) return null;
  const clientesId = resolveClientIdFromPayload(payload);
  const evento = getEquipmentEventLabel(typeCode);

  await Promise.all(
    entries.map(async (entry) => {
      if (!entry.unidad_id) return null;

      if (entry.serial) {
        try {
          await captureSerial({
            unidad_id: entry.unidad_id,
            serial: entry.serial,
            request_id: requestId,
            cliente_id: clientesId,
            detalle: `Serial registrado desde solicitud ${typeCode || ""}`,
            user_id: null,
          });
        } catch (error) {
          logger.warn({ error, unit: entry.unidad_id }, "No se pudo guardar el serial al crear solicitud");
        }
      }

      if (clientesId) {
        try {
          await assignUnidad({
            unidad_id: entry.unidad_id,
            cliente_id: clientesId,
            detalle: `Asignacion por solicitud ${REQUEST_TYPE_LABELS[typeCode] || "solicitud"}`,
            user_id: null,
          });
        } catch (error) {
          logger.warn(
            { error, unidad_id: entry.unidad_id, cliente_id: clientesId },
            "No se pudo asignar la unidad al cliente desde la solicitud"
          );
        }
      }

      const detalle = buildEquipmentDetail(entry, evento);
      await logEquipmentHistory({
        unidad_id: entry.unidad_id,
        request_id: requestId,
        evento,
        detalle,
        cliente_id: clientesId,
        user_id: null,
      });
      return true;
    }),
  );

  return true;
}

async function syncEquipmentFromRequest({ requestId, status, client = db }) {
  const normalizedStatus = (status || "").toLowerCase();
  if (!requestId || !normalizedStatus.includes("aprob")) return null;

  const { rows } = await client.query(
    `SELECT r.payload, rt.code AS type_code
       FROM requests r
       JOIN request_types rt ON rt.id = r.request_type_id
      WHERE r.id = $1
      LIMIT 1`,
    [requestId],
  );

  const row = rows[0];
  if (!row) return null;

  const payload = typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload || {};
  const entries = buildEquipmentEntries(payload);
  if (!entries.length) return null;

  const evento = getEquipmentEventLabel(row.type_code);
  const estadoFinal = getEquipmentDefaultState(row.type_code);

  await Promise.all(
    entries.map(async (entry) => {
      if (!entry.unidad_id) return null;

      if (entry.serial) {
        try {
          await captureSerial({
            unidad_id: entry.unidad_id,
            serial: entry.serial,
            request_id: requestId,
            detalle: `Actualizado por solicitud ${row.type_code || ""} aprobada`,
            user_id: null,
          });
        } catch (error) {
          logger.warn({ error, unidad_id: entry.unidad_id }, "No se pudo registrar serial desde la solicitud aprobada");
        }
      }

      const estado = entry.estado || estadoFinal;
      if (!estado) return null;

      try {
        await cambiarEstadoUnidad({
          unidad_id: entry.unidad_id,
          estado,
          detalle: buildEquipmentDetail(entry, evento),
          request_id: requestId,
          user_id: null,
        });
      } catch (err) {
        logger.warn(
          { err, unidad_id: entry.unidad_id },
          "No se pudo actualizar estado del equipo desde solicitud",
        );
      }

      return true;
    }),
  );

  return true;
}

async function updateRequestStatus(id, status, client = db) {
  const { rows } = await client.query(
    `UPDATE requests SET status=$1, updated_at=now() WHERE id=$2 RETURNING *`,
    [status, id]
  );
  const updated = rows[0];
  if (updated) {
    // La notificacion de aprobado/rechazado la envia quien decide la solicitud
    // (approvals.service.js, o el modulo especifico del tipo de solicitud) con
    // el contenido correcto para ese proceso. Aqui solo se sincroniza el equipo
    // para no duplicar el correo con una version generica sin cliente/detalle.
    setImmediate(() => {
      syncEquipmentFromRequest({ requestId: updated.id, status: updated.status, client });
    });
  }
  return updated;
}

// Estados terminales: una vez ahi, markRequestCompleted no debe pisarlos
// (ej. no "completar" una solicitud que ya fue rechazada o cancelada).
const TERMINAL_REQUEST_STATUSES = new Set([
  "completado", "rechazado", "rejected", "cancelado", "cancelled",
]);

/**
 * Cierra el ciclo de vida de una solicitud (F.ST-20/F.ST-21/etc) cuando su
 * cumplimiento real ya se registro en el flujo de origen (F.ST-07 conforme,
 * retiro cerrado, ...). Idempotente y no pisa estados terminales existentes.
 */
async function markRequestCompleted(requestId, { actorUser, resultMeta = {} } = {}) {
  if (!requestId) return null;

  const { rows } = await db.query(`SELECT id, status FROM requests WHERE id = $1 LIMIT 1`, [requestId]);
  const current = rows[0];
  if (!current) return null;
  if (TERMINAL_REQUEST_STATUSES.has(String(current.status || "").toLowerCase())) {
    return current;
  }

  const updated = await updateRequestStatus(requestId, "completado");

  try {
    await logAction({
      user_id: actorUser?.id || null,
      module: "requests",
      action: "complete",
      entity: "requests",
      entity_id: requestId,
      details: resultMeta,
    });
  } catch (auditErr) {
    logger.warn({ auditErr }, "No se pudo registrar auditoría al completar solicitud");
  }

  return updated;
}

// Actividad coordinada de la F.ST-20 independiente; solo la jefatura de servicio o el tecnico asignado actuan sobre ella.
async function assertCanRegisterIndependentInspection(requestId, user) {
  const { rows: activityRows } = await db.query(
    `SELECT activity_date, user_id, (SELECT COALESCE(fullname, name, email) FROM public.users WHERE id = a.user_id) AS user_name
       FROM servicio.cronograma_actividades_tecnicas a
      WHERE source_type = 'solicitud_inspeccion' AND source_id = $1
      ORDER BY id DESC
      LIMIT 1`,
    [String(requestId)],
  );
  const activity = activityRows[0];
  if (!activity?.activity_date) {
    throw createSiteInspectionError("Primero se debe aprobar y asignar tecnico y fecha de inspeccion", {
      status: 409,
      code: "SITE_INSPECTION_NOT_COORDINATED",
    });
  }
  // Registra la jefatura de servicio o el tecnico asignado en el cronograma.
  const userRoles = [user?.role, ...(Array.isArray(user?.roles) ? user.roles : [])]
    .flatMap((value) => String(value || "").toLowerCase().split(/[,\s]+/))
    .filter(Boolean);
  const isServiceChief = ["jefe_tecnico", "jefe_servicio", "jefe_servicio_tecnico", "admin", "administrador"].some((r) => userRoles.includes(r));
  if (!isServiceChief && Number(activity.user_id) !== Number(user?.id)) {
    throw createSiteInspectionError("Solo el jefe de servicio o el tecnico asignado pueden registrar el resultado", {
      status: 403,
      code: "SITE_INSPECTION_FORBIDDEN",
    });
  }
  return activity;
}

// F.ST-07 para F.ST-20 "independientes": la solicitud vive nativa en
// `requests` (sin tabla intermedia como BC/compras), y la coordinacion
// (tecnico + fecha) ya quedo guardada como actividad en
// servicio.cronograma_actividades_tecnicas (source_type='solicitud_inspeccion')
// al aprobar -- se reusa esa fila en vez de duplicar el dato en el payload.
async function registerIndependentInspectionResult(requestId, body = {}, user = null, signedFile = null) {
  const { rows: reqRows } = await db.query(
    `SELECT r.id, r.status, r.payload, r.requester_id, rt.code AS type_code
       FROM requests r
       LEFT JOIN request_types rt ON rt.id = r.request_type_id
      WHERE r.id = $1
      LIMIT 1`,
    [requestId],
  );
  const request = reqRows[0];
  if (!request) {
    throw createSiteInspectionError("Solicitud no encontrada", { status: 404, code: "REQUEST_NOT_FOUND" });
  }
  if (request.type_code !== "F.ST-20") {
    throw createSiteInspectionError("Esta solicitud no es una inspeccion de ambiente", { status: 400, code: "REQUEST_TYPE_MISMATCH" });
  }

  const activity = await assertCanRegisterIndependentInspection(requestId, user);

  const normalizedResult = normalizeInspectionResult(body?.result);
  if (!normalizedResult) {
    throw createSiteInspectionError("Debes indicar un resultado valido para la inspeccion en sitio", {
      status: 400,
      code: "SITE_INSPECTION_RESULT_REQUIRED",
    });
  }
  const isSignedUpload = Boolean(signedFile?.buffer?.length);
  const normalizedChecklist = normalizeFst07Checklist(body?.checklist || {}, { strict: !isSignedUpload });
  const clientSignerName = String(body?.client_signer_name || "").trim();
  if (!clientSignerName && !isSignedUpload) {
    throw createSiteInspectionError("Debes registrar el nombre de quien firma por parte del cliente", {
      status: 400,
      code: "CLIENT_SIGNATURE_REQUIRED",
    });
  }
  const normalizedFollowUpDate = assertFollowUpDateConsistency({
    result: normalizedResult,
    followUpDate: body?.follow_up_date,
    scheduledDate: activity.activity_date,
  });

  const payload = typeof request.payload === "string" ? JSON.parse(request.payload) : request.payload || {};
  const clientName = payload?.nombre_cliente || "Cliente";
  const equipmentName = Array.isArray(payload?.equipos)
    ? payload.equipos.map((item) => item?.nombre_equipo).filter(Boolean).join(", ")
    : "";

  const report = await resolveFst07Report({
    signedFile,
    clientName,
    equipmentName: equipmentName || "Equipo no especificado",
    scheduledDate: activity.activity_date,
    responsibleName: activity.user_name || "",
    result: normalizedResult,
    checklist: normalizedChecklist,
    observations: body?.observations,
    recommendations: body?.recommendations,
    followUpDate: normalizedFollowUpDate,
    isReinspection: Boolean(body?.is_reinspection) || payload?.inspection_result === "non_compliant",
    additionalRequirements: body?.additional_requirements,
    clientSignerName,
  });

  const { folders } = await resolveRequestFolder(requestId);
  const parentFolder = folders.requestFolderId || folders.typeFolderId || folders.departmentFolderId || folders.rootId;
  const stored = await uploadBase64File(report.fileName, report.buffer.toString("base64"), report.mimeType, parentFolder);
  if (!stored?.id) {
    throw createSiteInspectionError("No se pudo almacenar el documento F.ST-07 en Drive", {
      status: 500,
      code: "SITE_INSPECTION_REPORT_FAILED",
    });
  }

  await db.query(
    `INSERT INTO request_attachments(request_id, drive_file_id, drive_link, mime_type, uploaded_by, title)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [requestId, stored.id, stored.webViewLink || null, report.mimeType, user?.id || null, report.signed ? "F.ST-07 Inspección de Ambiente (firmado)" : "F.ST-07 Inspección de Ambiente"],
  );

  const nowIso = new Date().toISOString();
  const nextPayload = {
    ...payload,
    inspection_result: normalizedResult,
    inspection_follow_up_date: normalizedResult === "non_compliant" ? normalizedFollowUpDate : null,
    inspection_checklist: normalizedChecklist,
    inspection_observations: String(body?.observations || "").trim() || null,
    inspection_recommendations: String(body?.recommendations || "").trim() || null,
    inspection_additional_requirements: toFst07Rows(body?.additional_requirements),
    inspection_client_signer_name: clientSignerName || null,
    inspection_report_signed_upload: report.signed,
    // Conforme generado por el sistema: queda abierto hasta subir el F.ST-07 firmado por el cliente.
    inspection_client_signature_pending: normalizedResult === "compliant" && !report.signed,
    inspection_report_file_id: stored.id,
    inspection_report_link: stored.webViewLink || null,
    inspection_result_registered_by: user?.email || null,
    inspection_result_registered_at: nowIso,
    inspection_visits: [
      ...(Array.isArray(payload?.inspection_visits) ? payload.inspection_visits : []),
      {
        inspection_date: activity.activity_date instanceof Date
          ? activity.activity_date.toISOString().slice(0, 10)
          : normalizeDateOnlyInput(activity.activity_date) || null,
        result: normalizedResult,
        follow_up_date: normalizedResult === "non_compliant" ? normalizedFollowUpDate : null,
        report_file_id: stored.id,
        report_link: stored.webViewLink || null,
        registered_by: user?.email || null,
        registered_at: nowIso,
      },
    ],
  };
  await db.query(`UPDATE requests SET payload = $1::jsonb, updated_at = now() WHERE id = $2`, [
    JSON.stringify(nextPayload),
    requestId,
  ]);

  if (normalizedResult === "non_compliant" && normalizedFollowUpDate) {
    await db.query(
      `UPDATE servicio.cronograma_actividades_tecnicas
          SET activity_date = $1, status = 'programado', updated_at = now()
        WHERE source_type = 'solicitud_inspeccion' AND source_id = $2`,
      [normalizedFollowUpDate, String(requestId)],
    );
  } else if (normalizedResult === "compliant") {
    await db.query(
      `UPDATE servicio.cronograma_actividades_tecnicas
          SET status = 'completado', updated_at = now()
        WHERE source_type = 'solicitud_inspeccion' AND source_id = $1
          AND COALESCE(lower(status), 'programado') IN ('programado', 'confirmado', 'en_proceso')`,
      [String(requestId)],
    );
    if (report.signed) {
      await markRequestCompleted(requestId, {
        actorUser: user,
        resultMeta: { source: "independent_site_inspection", result: normalizedResult },
      });
    }
  }

  await trackFst07WorkflowDocument({
    sourceType: "commercial_request",
    sourceId: String(requestId),
    requestId,
    driveFileId: stored.id,
    driveFolderId: parentFolder,
    driveLink: stored.webViewLink || null,
    result: normalizedResult,
    followUpDate: normalizedFollowUpDate,
    isReinspection: Boolean(body?.is_reinspection),
    clientSignaturePending: nextPayload.inspection_client_signature_pending,
    clientName,
    equipmentName: equipmentName || null,
    user,
    metadata: { source_module: "requests", request_id: requestId },
  });

  const resultLabel = normalizedResult === "compliant" ? "conforme" : "no conforme";
  const subjectLabel = `F.ST-20 - ${clientName} - Inspección ${resultLabel}`;
  try {
    if (request.requester_id) {
      await notificationManager.sendNotification({
        userId: request.requester_id,
        customTitle: `Inspección de ambiente ${resultLabel}`,
        customMessage:
          normalizedResult === "compliant"
            ? `La inspección de ambiente para ${clientName} fue registrada como conforme.`
            : `La inspección de ambiente para ${clientName} fue registrada como no conforme. Se agendó reinspección para ${normalizedFollowUpDate}.`,
        type: normalizedResult === "compliant" ? "success" : "alert",
        source: "requests.site_inspection.result",
        priority: normalizedResult === "compliant" ? 0 : 2,
        email: true,
        data: { email_subject: subjectLabel },
        meta: { request_id: requestId, result: normalizedResult },
      });
    }
    if (normalizedResult === "non_compliant") {
      const approverRoles = getRequestApproverRoles("F.ST-20");
      const approverUsers = approverRoles.length ? await getUsersByRoles(approverRoles) : [];
      await Promise.all(
        approverUsers.map((approverUser) =>
          notificationManager.sendNotification({
            userId: approverUser.id,
            customTitle: "Reinspección de ambiente requerida",
            customMessage: `La inspección de ambiente para ${clientName} resultó no conforme. Reinspección agendada para ${normalizedFollowUpDate}.`,
            type: "alert",
            source: "requests.site_inspection.result",
            priority: 2,
            email: true,
            data: { email_subject: subjectLabel },
            meta: { request_id: requestId, result: normalizedResult },
          }),
        ),
      );
    }
  } catch (notifyError) {
    logger.warn({ notifyError, requestId }, "No se pudo notificar el resultado de la inspeccion");
  }

  return { result: normalizedResult, payload: nextPayload };
}

// Sube el F.ST-07 firmado por el cliente sobre un resultado ya registrado. Si era conforme, cierra la F.ST-20.
async function uploadSignedInspectionReport(requestId, user = null, signedFile = null) {
  const { rows } = await db.query(
    `SELECT r.id, r.payload, rt.code AS type_code
       FROM requests r
       LEFT JOIN request_types rt ON rt.id = r.request_type_id
      WHERE r.id = $1
      LIMIT 1`,
    [requestId],
  );
  const request = rows[0];
  if (!request) throw createSiteInspectionError("Solicitud no encontrada", { status: 404, code: "REQUEST_NOT_FOUND" });
  if (request.type_code !== "F.ST-20") {
    throw createSiteInspectionError("Esta solicitud no es una inspeccion de ambiente", { status: 400, code: "REQUEST_TYPE_MISMATCH" });
  }
  const payload = typeof request.payload === "string" ? JSON.parse(request.payload) : request.payload || {};
  if (!payload.inspection_result || !payload.inspection_report_file_id) {
    throw createSiteInspectionError("Primero registra el resultado del F.ST-07", { status: 409, code: "SITE_INSPECTION_RESULT_MISSING" });
  }
  await assertCanRegisterIndependentInspection(requestId, user);

  const clientName = payload?.nombre_cliente || "Cliente";
  const report = await resolveSignedFst07Upload({ signedFile, clientName });
  const { folders } = await resolveRequestFolder(requestId);
  const parentFolder = folders.requestFolderId || folders.typeFolderId || folders.departmentFolderId || folders.rootId;
  const stored = await uploadBase64File(report.fileName, report.buffer.toString("base64"), report.mimeType, parentFolder);
  if (!stored?.id) {
    throw createSiteInspectionError("No se pudo almacenar el F.ST-07 firmado en Drive", { status: 500, code: "SITE_INSPECTION_REPORT_FAILED" });
  }
  await db.query(
    `INSERT INTO request_attachments(request_id, drive_file_id, drive_link, mime_type, uploaded_by, title)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [requestId, stored.id, stored.webViewLink || null, report.mimeType, user?.id || null, "F.ST-07 Inspección de Ambiente (firmado por el cliente)"],
  );

  const nextPayload = {
    ...payload,
    inspection_client_signature_pending: false,
    inspection_report_signed_upload: true,
    client_signed_report_file_id: stored.id,
    client_signed_report_link: stored.webViewLink || null,
    client_signed_at: new Date().toISOString(),
    client_signed_by_email: user?.email || null,
  };
  await db.query(`UPDATE requests SET payload = $1::jsonb, updated_at = now() WHERE id = $2`, [JSON.stringify(nextPayload), requestId]);

  if (payload.inspection_result === "compliant") {
    await markRequestCompleted(requestId, {
      actorUser: user,
      resultMeta: { source: "independent_site_inspection", result: "compliant", client_signed: true },
    });
  }
  await trackFst07WorkflowDocument({
    sourceType: "commercial_request",
    sourceId: String(requestId),
    requestId,
    driveFileId: stored.id,
    driveFolderId: parentFolder,
    driveLink: stored.webViewLink || null,
    result: payload.inspection_result,
    followUpDate: payload.inspection_follow_up_date || null,
    clientName,
    user,
    metadata: { source_module: "requests", request_id: requestId, client_signed: true },
  });
  return { payload: nextPayload };
}

async function resolveRequesterProfile({ requester_id, requester_email, requester_name }) {
  let profile = { email: requester_email || null, fullname: requester_name || null };
  if (!profile.email || !profile.fullname) {
    const { rows } = await db.query("SELECT email, fullname FROM users WHERE id=$1 LIMIT 1", [requester_id]);
    if (rows[0]) {
      profile = { email: profile.email || rows[0].email, fullname: profile.fullname || rows[0].fullname };
    }
  }
  if (!profile.fullname) profile.fullname = profile.email || `Usuario #${requester_id}`;
  return profile;
}

async function notifyTechnicalApprovers({ request, requester, requestType, payload, document }) {
  const requesterName = requester?.fullname || requester?.name || requester?.email || "Usuario SPI";
  const requesterEmail = requester?.email || null;
  const requestTitle = getRequestLabel(requestType?.code, requestType?.title);
  const approverRoles = getRequestApproverRoles(requestType?.code);
  const approverUsers = approverRoles.length ? await getUsersByRoles(approverRoles) : [];
  const approverEmails = approverUsers.map((user) => user.email).filter(Boolean);
  const fallbackEmail = getFallbackNotificationEmail();
  const dashboardLink = ["F.VE-02"].includes(String(requestType?.code || "").toUpperCase())
    ? `${FRONTEND_URL}/dashboard/comercial/solicitudes`
    : `${FRONTEND_URL}/dashboard/servicio-tecnico`;
  const detailLink = `${dashboardLink}?request=${request.id}`;
  const summaryItems = [];
  if (payload?.nombre_cliente) summaryItems.push(`<li><b>Cliente:</b> ${asText(payload.nombre_cliente)}</li>`);
  if (payload?.persona_contacto) summaryItems.push(`<li><b>Contacto:</b> ${asText(payload.persona_contacto)}</li>`);
  if (payload?.celular_contacto) summaryItems.push(`<li><b>Teléfono:</b> ${asText(payload.celular_contacto)}</li>`);
  if (payload?.direccion_cliente) summaryItems.push(`<li><b>Dirección:</b> ${asText(payload.direccion_cliente)}</li>`);
  const notes = payload?.anotaciones || payload?.observaciones;
  if (notes) summaryItems.push(`<li><b>Notas:</b> ${asText(notes)}</li>`);
  const summaryBlock = summaryItems.length ? `<ul>${summaryItems.join("")}</ul>` : "<p>No se registraron detalles adicionales.</p>";
  const documentSection = document?.link ? `<p>Documento generado: <a href="${document.link}" target="_blank" rel="noopener">${document.name || "Abrir documento"}</a></p>` : "";

  const summaryText = summaryItems.length
    ? summaryItems
      .map((item) => item.replace(/<[^>]+>/g, ""))
      .map((text) => `• ${text}`)
      .join("\n")
    : "• Sin detalles adicionales";

  const requestCode = requestType?.code || "";
  const clientLabel = payload?.nombre_cliente ? asText(payload.nombre_cliente) : null;
  const emailSubject = `Solicitud pendiente de aprobación${requestCode ? ` ${requestCode}` : ""} - ${clientLabel || requestTitle}`;

  const documentLine = document?.link ? `• Documento generado: ${document.link}` : null;
  const lines = [
    `*Solicitud pendiente de aprobación* (${requestCode || requestTitle})`,
    `*Tipo:* ${requestTitle}`,
    `*Solicitante:* ${requesterName}${requesterEmail ? ` (${requesterEmail})` : ""}`,
    summaryText,
    documentLine,
    `*Revisar en SPI:* ${detailLink}`,
  ].filter(Boolean);

  const recipients = uniqueRecipients(approverEmails, requesterEmail, fallbackEmail);

  if (recipients.length) {
    await sendMail({
      to: recipients,
      subject: emailSubject,
      html: `
        <h2>Solicitud pendiente de aprobación</h2>
        <p><strong>Tipo:</strong> ${requestTitle}</p>
        <p><strong>Solicitante:</strong> ${requesterName}${requesterEmail ? ` (${requesterEmail})` : ""}</p>
        ${summaryBlock}
        ${documentSection || ""}
        <p>Revisa y gestiona la solicitud en SPI: <a href="${detailLink}" target="_blank" rel="noopener">${detailLink}</a></p>
      `,
      text: lines.map((line) => line.replace(/<[^>]+>/g, "")).join("\n"),
      gmailUserId: requester?.id || null,
      replyTo: requesterEmail || undefined,
      from: requesterEmail || undefined,
    });
  }

  const notificationPayload = {
    customTitle: "Solicitud pendiente de aprobación",
    customMessage: `Solicitud #${request.id} (${requestTitle}) enviada por ${requesterName}.`,
    type: "task",
    source: "requests",
    priority: 1,
    email: false,
    meta: {
      request_id: request.id,
      request_type: requestType?.code || null,
      requester_email: requesterEmail,
    },
  };

  if (approverUsers.length) {
    await Promise.all(
      approverUsers.map((approverUser) =>
        notificationManager.sendNotification({
          ...notificationPayload,
          userId: approverUser.id,
        })
      )
    );
  }

  if (request?.requester_id) {
    await notificationManager.sendNotification({
      ...notificationPayload,
      userId: request.requester_id,
      customTitle: "Solicitud enviada",
      customMessage: `Tu solicitud #${request.id} fue enviada para revisión.`,
      priority: 0,
    });
  }
}

async function cancelRequest({ id, user_id }) {
  const { rows } = await db.query(
    `SELECT id, status FROM requests WHERE id = $1 LIMIT 1`,
    [id],
  );

  const request = rows[0];
  if (!request) throw new Error("Solicitud no encontrada");

  const currentStatus = (request.status || "").toLowerCase();
  if (["aprobado", "approved", "cancelado", "cancelled"].includes(currentStatus)) {
    throw new Error("La solicitud ya no puede cancelarse");
  }

  await db.query(
    `UPDATE requests SET status = 'cancelado', updated_at = now() WHERE id = $1`,
    [id],
  );

  await logAction({
    user_id,
    module: "requests",
    action: "cancel",
    entity: "requests",
    entity_id: id,
  });

  return true;
}

async function resubmit({ id, user_id, payload }) {
  const { rows } = await db.query(
    `SELECT r.*, rt.code AS type_code
       FROM requests r
       LEFT JOIN request_types rt ON rt.id = r.request_type_id
      WHERE r.id = $1
      LIMIT 1`,
    [id],
  );

  const request = rows[0];
  if (!request) throw new Error("Solicitud no encontrada");

  const status = (request.status || "").toLowerCase();
  if (!status.includes("rechaz") && !status.includes("cancel")) {
    throw new Error("Solo puedes reenviar solicitudes rechazadas o canceladas");
  }

  const schemaKey = resolveSchemaKey(request.type_code);
  const { normalizedPayload, schema } = normalizePayload(schemaKey, payload || {});
  const validate = ajv.compile(schema);
  const valid = validate(normalizedPayload || {});
  if (!valid) {
    const errors = validate.errors
      .map((e) => `${e.instancePath || e.keyword} ${e.message} `)
      .join(", ");
    const err = new Error(`Datos de solicitud inválidos(${schemaKey}): ${errors} `);
    err.validationErrors = validate.errors;
    throw err;
  }

  const nextVersion = (request.version_number || 1) + 1;
  const client = await db.getClient();

  try {
    await client.query("BEGIN");

    await client.query(
      `UPDATE requests
          SET status = 'pendiente',
              payload = $1,
              version_number = $2,
              updated_at = now()
        WHERE id = $3`,
      [JSON.stringify(normalizedPayload), nextVersion, id],
    );

    await client.query(
      `INSERT INTO request_versions(request_id, version_number, payload)
       VALUES($1, $2, $3)`,
      [id, nextVersion, JSON.stringify(normalizedPayload)],
    );

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  await logAction({
    user_id,
    module: "requests",
    action: "resubmit",
    entity: "requests",
    entity_id: id,
    details: normalizedPayload,
  });

  return { id, status: "pendiente", version_number: nextVersion, payload: normalizedPayload };
}

/*
 * ============================================================ 
 * === Flujo de Creación de Nuevos Clientes
 * ============================================================ 
 */

async function createClientRequest(user, rawData = {}, rawFiles = {}) {
  await ensureClientRequestFileColumns();

  const data = Object.fromEntries(
    Object.entries(rawData || {}).map(([key, value]) => [
      key,
      typeof value === "string" ? value.trim() : value,
    ]),
  );
  ["has_specific_delivery_schedule", "participates_public_procurement"].forEach((field) => {
    if (data[field] === "true") data[field] = true;
    if (data[field] === "false") data[field] = false;
  });

  const booleanFields = [
    "data_processing_consent",
    "has_specific_delivery_schedule",
    "participates_public_procurement",
  ];
  booleanFields.forEach((field) => {
    if (data[field] === "true") data[field] = true;
    if (data[field] === "false") data[field] = false;
  });

  const validate = ajv.getSchema('newClient');
  if (!validate(data)) {
    // El handler global de errores (app.js) solo reenvia err.details/err.meta al
    // frontend -- err.validationErrors (usado por otros validadores de este mismo
    // archivo) se perdia en silencio, dejando "details: null" sin decir que campo fallo.
    const errors = (validate.errors || [])
      .map((e) => `${e.instancePath || e.keyword} ${e.message}`)
      .join(", ");
    logger.warn({ errors: validate.errors, data }, "⚠️ Validación AJV fallida al crear solicitud de cliente");
    const error = new Error(`Datos de solicitud inválidos: ${errors}`);
    error.validationErrors = validate.errors;
    error.details = validate.errors;
    error.status = 400;
    throw error;
  }

  const consentCaptureMethod = (data.consent_capture_method || "email_link").toLowerCase();
  const consentCaptureDetails = data.consent_capture_details?.trim() || null;

  const normalizedFiles = rawFiles && typeof rawFiles === "object" ? rawFiles : {};
  const hasFile = (field) => Array.isArray(normalizedFiles[field]) && normalizedFiles[field].length > 0;
  const isPublicSector = String(data.client_sector || "privado").toLowerCase() === "publico";
  const normalizedClientType = String(data.client_type || "").toLowerCase();
  const requiredFileFields = [];
  if (!isPublicSector) {
    requiredFileFields.push("id_file");
  }
  if (!isPublicSector && normalizedClientType === "persona_juridica") {
    requiredFileFields.push("legal_rep_appointment_file");
  }
  if (!isPublicSector && normalizedClientType === "sub_distribuidor") {
    requiredFileFields.push(
      "ruc_file",
      "legal_rep_appointment_file",
      "bpadt_certification_file",
      "operating_permit_file",
    );
  }
  if (!isPublicSector && consentCaptureMethod === "signed_document") {
    requiredFileFields.push("consent_evidence_file");
  }
  const uniqueRequiredFiles = [...new Set(requiredFileFields)];
  const missingFiles = uniqueRequiredFiles.filter((field) => !hasFile(field));
  if (missingFiles.length) {
    const readable = missingFiles
      .map((field) => CLIENT_FILE_LABELS[field] || field)
      .join(", ");
    const error = new Error(`Faltan archivos obligatorios: ${readable}`);
    error.status = 400;
    error.details = { missingFiles };
    throw error;
  }

  const { commercial_name, client_email } = data;
  const rucCedula = data.ruc_cedula || null;
  await assertRucAvailable(rucCedula);
  const consentRecipientEmail = data.consent_recipient_email || client_email;
  const consentEmailTokenId = data.consent_email_token_id?.trim() || null;
  let verifiedConsentToken = null;
  if (consentCaptureMethod === "email_link") {
    if (!consentEmailTokenId) {
      throw buildHttpError("Debes validar el código enviado al cliente antes de crear la solicitud.");
    }
    verifiedConsentToken = await assertVerifiedConsentEmailToken({
      tokenId: consentEmailTokenId,
      email: consentRecipientEmail,
    });
  }
  const storedConsentCaptureDetails =
    consentCaptureMethod === "email_link" && verifiedConsentToken
      ? "Consentimiento confirmado mediante código OTP"
      : consentCaptureDetails;
  const driveFolderId = await createClientFolder(commercial_name);

  const fileIds = {};
  const fileUploadPromises = Object.entries(normalizedFiles).map(async ([fieldName, fileArray]) => {
    if (!Array.isArray(fileArray) || !fileArray.length) return;
    const file = fileArray[0];
    if (!file) return;
    const uploadedFile = await uploadBase64File(
      file.originalname,
      file.buffer.toString("base64"),
      file.mimetype,
      driveFolderId,
    );
    const dbFieldName = `${fieldName}_id`;
    fileIds[dbFieldName] = uploadedFile.id;
  });
  await Promise.all(fileUploadPromises);

  const lopdp_token = crypto.randomBytes(32).toString("hex");
  const dbClient = await db.getClient();
  try {
    await dbClient.query("BEGIN");
    const hasVerifiedToken = Boolean(verifiedConsentToken);
    const shouldAutoApproveConsent =
      consentCaptureMethod !== "email_link" ? true : hasVerifiedToken;
    const consentStatus = shouldAutoApproveConsent ? "granted" : "pending";
    const requestStatus = shouldAutoApproveConsent ? "pending_approval" : "pending_consent";
    const lopdpConsentAt = shouldAutoApproveConsent
      ? verifiedConsentToken?.verified_at
        ? new Date(verifiedConsentToken.verified_at)
        : new Date()
      : null;
    const lopdpConsentMethod = shouldAutoApproveConsent ? consentCaptureMethod : null;
    const lopdpConsentDetails = shouldAutoApproveConsent
      ? verifiedConsentToken
        ? `Consentimiento confirmado con ${maskConsentCode(
          verifiedConsentToken.code_last_four,
        )} enviado a ${consentRecipientEmail || client_email}`
        : consentCaptureDetails || "Consentimiento registrado manualmente"
      : null;

    const columns = [
      "created_by", "status", "lopdp_token", "client_email", "consent_recipient_email", "client_type", "data_processing_consent",
      "lopdp_consent_status", "consent_capture_method", "consent_capture_details",
      "legal_person_business_name", "nationality", "natural_person_firstname",
      "natural_person_lastname", "commercial_name", "establishment_name", "ruc_cedula",
      "client_sector",
      "establishment_province", "establishment_city", "establishment_address",
      "establishment_reference", "establishment_phone", "establishment_cellphone",
      "legal_rep_name", "legal_rep_position", "legal_rep_id_document", "legal_rep_cellphone",
      "legal_rep_email", "shipping_contact_name", "shipping_address", "shipping_city",
      "shipping_province", "shipping_reference", "shipping_phone", "shipping_cellphone",
      "shipping_delivery_hours", "operating_permit_status", "participates_public_procurement", "public_process_codes", "drive_folder_id",
      "legal_rep_appointment_file_id", "ruc_file_id", "id_file_id", "bpadt_certification_file_id", "operating_permit_file_id",
      "consent_evidence_file_id", "lopdp_consent_method", "lopdp_consent_details", "lopdp_consent_at",
      "lopdp_consent_ip", "lopdp_consent_user_agent", "consent_email_token_id"
    ];
    const values = columns.map((col, i) => `$${i + 1}`);
    const query = `INSERT INTO client_requests (${columns.join(", ")}) VALUES (${values.join(", ")}) RETURNING *`;
    const dbValues = [
      user.email, requestStatus, lopdp_token, client_email, consentRecipientEmail || client_email, data.client_type, data.data_processing_consent === true,
      consentStatus, consentCaptureMethod, storedConsentCaptureDetails,
      data.legal_person_business_name || null, data.nationality || null, data.natural_person_firstname || null,
      data.natural_person_lastname || null, commercial_name, data.establishment_name || null, rucCedula,
      data.client_sector || "privado",
      data.establishment_province, data.establishment_city, data.establishment_address,
      data.establishment_reference || null, data.establishment_phone || null, data.establishment_cellphone || null,
      data.legal_rep_name || null, data.legal_rep_position || null, data.legal_rep_id_document || null, data.legal_rep_cellphone || null,
      data.legal_rep_email || null, data.shipping_contact_name, data.shipping_address, data.shipping_city,
      data.shipping_province, data.shipping_reference || null, data.shipping_phone || null, data.shipping_cellphone || null,
      data.shipping_delivery_hours || null, data.operating_permit_status || null, data.participates_public_procurement === true, data.public_process_codes || null, driveFolderId,
      fileIds.legal_rep_appointment_file_id || null, fileIds.ruc_file_id || null, fileIds.id_file_id || null, fileIds.bpadt_certification_file_id || null, fileIds.operating_permit_file_id || null,
      fileIds.consent_evidence_file_id || null, lopdpConsentMethod, lopdpConsentDetails,
      lopdpConsentAt, null, null, consentEmailTokenId || null
    ];
    const { rows } = await dbClient.query(query, dbValues);
    const newRequest = rows[0];
    await dbClient.query("COMMIT");

    if (consentCaptureMethod === "email_link" && hasVerifiedToken) {
      await markConsentEmailTokenAsUsed(consentEmailTokenId, newRequest.id);
      await recordConsentEvent({
        client_request_id: newRequest.id,
        event_type: "granted",
        method: "email_link",
        details: `Consentimiento confirmado con ${maskConsentCode(
          verifiedConsentToken?.code_last_four,
        )} enviado a ${consentRecipientEmail || client_email}`,
        actor_email: user.email,
        actor_role: user.role,
        actor_name: user.fullname || user.name || null,
      });
    } else if (consentCaptureMethod === "email_link") {
      const consentLink = `${FRONTEND_URL}/auth/consent/${lopdp_token}`;
      await sendMail({
        to: consentRecipientEmail || client_email,
        subject: "Autorización para el Tratamiento de Datos Personales",
        html: `<h2>Confirmación de Uso de Datos</h2><p>Hola,</p><p>Se ha iniciado un proceso de registro como cliente en nuestro sistema. Para continuar, necesitamos tu autorización para el tratamiento de tus datos personales según la normativa vigente.</p><p>Por favor, haz clic en el siguiente enlace para confirmar tu autorización:</p><p><a href="${consentLink}" target="_blank">Autorizar y continuar</a></p><p>Si no has solicitado este registro, puedes ignorar este correo.</p>`,
        gmailUserId: user?.id || null,
      });

      await recordConsentEvent({
        client_request_id: newRequest.id,
        event_type: "request_sent",
        method: "email_link",
        details: `Correo enviado a ${consentRecipientEmail || client_email}`,
        actor_email: user.email,
        actor_role: user.role,
        actor_name: user.fullname || user.name || null,
      });
    } else {
      await recordConsentEvent({
        client_request_id: newRequest.id,
        event_type: "granted",
        method: consentCaptureMethod,
        details: consentCaptureDetails || "Consentimiento registrado manualmente",
        actor_email: user.email,
        actor_role: user.role,
        actor_name: user.fullname || user.name || null,
        evidence_file_id: fileIds.consent_evidence_file_id || null,
      });
    }

    if (consentCaptureMethod === "email_link" && hasVerifiedToken) {
      const consentRecord = await generateConsentDeclarationDocument({
        request: newRequest,
        token: verifiedConsentToken,
      });
      if (consentRecord?.id) {
        await dbClient.query(
          "UPDATE client_requests SET consent_record_file_id = $1 WHERE id = $2",
          [consentRecord.id, newRequest.id],
        );
        newRequest.consent_record_file_id = consentRecord.id;
      }
    }

    const backofficeUser = await getSingleUserByRole("backoffice_comercial");
    const backofficeEmail = backofficeUser?.email || getFallbackNotificationEmail();
    const recipients = uniqueRecipients(backofficeEmail, user.email);
    const detailLink = `${FRONTEND_URL}/dashboard/backoffice-comercial?request=${newRequest.id}`;
    await sendMail({
      to: recipients,
      subject: `Nueva solicitud de cliente F.ST-22 - ${commercial_name} pendiente de revisión`,
      html: `
        <h2>Nueva solicitud de cliente</h2>
        <p><strong>Cliente:</strong> ${commercial_name}</p>
        <p><strong>Tipo:</strong> ${data.client_type}</p>
        <p><strong>Solicitante:</strong> ${user.email}</p>
        <p>Revisar y aprobar/rechazar en el dashboard de Backoffice:</p>
        <p><a href="${detailLink}" target="_blank" rel="noopener">Abrir en SPI</a></p>
      `,
      text: `Nueva solicitud de cliente F.ST-22 - ${commercial_name}\nCliente: ${commercial_name}\nTipo: ${data.client_type}\nSolicitante: ${user.email}\nRevisar en SPI: ${detailLink}`,
      gmailUserId: user?.id || null,
      replyTo: user?.email || undefined,
      from: user?.email || undefined,
    });

    try {
      if (backofficeUser?.id) {
        await notificationManager.sendNotification({
          userId: backofficeUser.id,
          customTitle: "Nueva solicitud de cliente",
          customMessage: `Tienes una solicitud pendiente (#${newRequest.id}) de ${commercial_name}.`,
          type: "task",
          source: "client_requests",
          priority: 1,
          email: false,
          meta: {
            request_id: newRequest.id,
            client_name: commercial_name,
            created_by: user.email,
          },
        });
      }
      if (user?.id) {
        await notificationManager.sendNotification({
          userId: user.id,
          customTitle: "Solicitud de cliente enviada",
          customMessage: `Tu solicitud #${newRequest.id} fue enviada a Backoffice para revisión.`,
          type: "info",
          source: "client_requests",
          priority: 0,
          email: false,
          meta: { request_id: newRequest.id, client_name: commercial_name },
        });
      }
    } catch (notifyError) {
      logger.warn({ notifyError, requestId: newRequest.id }, "Error enviando notificaciones de cliente");
    }
    // Hook CRM: sincronizar como Lead/Prospecto en EspoCRM
    if (isCrmSyncEnabled()) {
      try {
        await enqueueIntegrationEvent({
          eventType: "crm.prospect.upsert",
          payload: {
            id:                          newRequest.id,
            ruc_cedula:                  newRequest.ruc_cedula,
            commercial_name:             newRequest.commercial_name,
            legal_person_business_name:  newRequest.legal_person_business_name,
            natural_person_firstname:    newRequest.natural_person_firstname,
            natural_person_lastname:     newRequest.natural_person_lastname,
            client_type:                 newRequest.client_type,
            client_email:                newRequest.client_email,
            legal_rep_email:             newRequest.legal_rep_email,
            establishment_city:          newRequest.establishment_city,
            establishment_province:      newRequest.establishment_province,
            shipping_city:               newRequest.shipping_city,
            shipping_province:           newRequest.shipping_province,
            assigned_advisor_email:      newRequest.assigned_advisor_email || user.email,
          },
          idempotencyKey: `crm.prospect.${newRequest.id}`,
          correlationId:  String(newRequest.id),
        });
      } catch (crmErr) {
        logger.warn({ request_id: newRequest.id, error: crmErr?.message }, "[CRM_SYNC] Error encolando prospecto");
      }
    }

    return newRequest;
  } catch (error) {
    await dbClient.query("ROLLBACK");
    logger.error("Error creando la solicitud de cliente:", error);
    throw error;
  } finally {
    dbClient.release();
  }
}

async function listClientRequests({ page = 1, pageSize = 25, status, q, createdBy }) {
  const offset = (page - 1) * pageSize;
  const params = [];
  let whereClause = "WHERE 1=1";
  if (status && status !== "all") {
    params.push(status);
    whereClause += ` AND status = $${params.length}`;
  }
  if (createdBy) {
    params.push(createdBy);
    whereClause += ` AND created_by = $${params.length}`;
  }
  if (q) {
    params.push(`%${q.toLowerCase()}%`);
    const qIndex = params.length;
    whereClause += ` AND (LOWER(commercial_name) LIKE $${qIndex} OR LOWER(ruc_cedula) LIKE $${qIndex} OR CAST(id AS TEXT) LIKE $${qIndex})`;
  }
  const dataQuery = `SELECT id, commercial_name, ruc_cedula, created_by, status, created_at, rejection_reason, COUNT(*) OVER() AS total_count FROM client_requests ${whereClause} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
  const { rows: rawRows } = await db.query(dataQuery, [...params, pageSize, offset]);
  const total = rawRows.length > 0 ? parseInt(rawRows[0].total_count, 10) : 0;
  const rows = rawRows.map(({ total_count, ...row }) => row);
  return { count: total, rows, page, pageSize };
}

async function getClientRequestSummary({ createdBy } = {}) {
  const params = [];
  let whereClause = "WHERE 1=1";
  if (createdBy) {
    params.push(createdBy);
    whereClause += ` AND created_by = $${params.length}`;
  }

  const query = `
    SELECT status, COUNT(*)::int AS count
    FROM client_requests
    ${whereClause}
    GROUP BY status
  `;

  const { rows } = await db.query(query, params);
  const summary = { total: 0 };
  rows.forEach((row) => {
    const statusKey = (row.status || "sin_estado").toString();
    const count = parseInt(row.count, 10) || 0;
    summary[statusKey] = count;
    summary.total += count;
  });

  return summary;
}

async function getClientRequestById(id, user) {
  await ensureClientRequestFileColumns();
  if (!id || !user) throw new Error("ID de solicitud y usuario son obligatorios.");
  const { rows } = await db.query(
    `SELECT cr.*, COALESCE(
        (
          SELECT json_agg(row_to_json(history))
          FROM (
            SELECT id, event_type, method, details, evidence_file_id, actor_email, actor_role,
                   actor_name, ip, user_agent, created_at
            FROM client_request_consents
            WHERE client_request_id = cr.id
            ORDER BY created_at
          ) history
        ), '[]'::json
      ) AS consent_history
     FROM client_requests cr
     WHERE cr.id = $1`,
    [id]
  );
  const request = rows[0];
  if (!request) {
    const error = new Error("Solicitud no encontrada.");
    error.status = 404;
    throw error;
  }
  const allowedRoles = ["backoffice_comercial", "gerencia", "calidad", "jefe_calidad"];
  const userRoles = getUserRoles(user);
  const isAllowed = userRoles.some((role) => allowedRoles.includes(role)) || request.created_by === user.email;
  if (!isAllowed) {
    const error = new Error("Acceso denegado a esta solicitud.");
    error.status = 403;
    throw error;
  }
  const qualityChecks = await getClientRequestQualityChecks(request.id);
  const qualityChecklist = buildQualityChecklistState(request, qualityChecks);
  return {
    ...request,
    attachments: getClientRequestAttachments(request),
    quality_checklist: qualityChecklist,
  };
}

async function updateClientRequestQualityChecklist({ id, user, item_key, status, notes }) {
  await ensureClientRequestFileColumns();
  const userRoles = getUserRoles(user);
  const reviewerRole = userRoles.find((role) => isQualityReviewer(role));
  if (!reviewerRole) {
    const error = new Error("Solo calidad puede validar el checklist de esta solicitud.");
    error.status = 403;
    throw error;
  }
  const normalizedStatus = String(status || "").trim().toLowerCase();
  if (!QUALITY_CHECK_STATUS.has(normalizedStatus)) {
    const error = new Error("Estado de checklist inválido.");
    error.status = 400;
    throw error;
  }
  const normalizedKey = String(item_key || "").trim();
  if (!normalizedKey) {
    const error = new Error("Debes enviar el item_key del checklist.");
    error.status = 400;
    throw error;
  }

  const { rows } = await db.query("SELECT * FROM client_requests WHERE id = $1 LIMIT 1", [id]);
  const request = rows[0];
  if (!request) {
    const error = new Error("Solicitud no encontrada.");
    error.status = 404;
    throw error;
  }
  if (!isSubDistributorRequest(request)) {
    const error = new Error("El checklist de calidad aplica solo para clientes sub distribuidor.");
    error.status = 400;
    throw error;
  }

  const itemDefinition = getSubDistributorChecklistItems(request).find((entry) => entry.key === normalizedKey);
  if (!itemDefinition) {
    const error = new Error("Item de checklist no reconocido para esta solicitud.");
    error.status = 400;
    throw error;
  }
  if (itemDefinition.required && normalizedStatus === "not_applicable") {
    const error = new Error("No puedes marcar como N/A un item obligatorio.");
    error.status = 400;
    throw error;
  }

  await db.query(
    `
      INSERT INTO client_request_quality_checks (
        client_request_id, item_key, status, notes,
        validated_by_user_id, validated_by_email, validated_by_role, validated_at, updated_at
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW())
      ON CONFLICT (client_request_id, item_key)
      DO UPDATE SET
        status = EXCLUDED.status,
        notes = EXCLUDED.notes,
        validated_by_user_id = EXCLUDED.validated_by_user_id,
        validated_by_email = EXCLUDED.validated_by_email,
        validated_by_role = EXCLUDED.validated_by_role,
        validated_at = NOW(),
        updated_at = NOW()
    `,
    [
      id,
      normalizedKey,
      normalizedStatus,
      notes ? String(notes).trim() : null,
      user?.id || null,
      user?.email || null,
      reviewerRole,
    ],
  );

  const qualityChecks = await getClientRequestQualityChecks(id);
  return buildQualityChecklistState(request, qualityChecks);
}

async function processClientRequest({ id, user, action, rejection_reason }) {
  const { rows } = await db.query("SELECT * FROM client_requests WHERE id = $1", [id]);
  const request = rows[0];
  if (!request) {
    const error = new Error("Solicitud no encontrada.");
    error.status = 404;
    throw error;
  }
  if (request.status !== 'pending_approval' && request.status !== 'pending_consent') {
    const error = new Error(`La solicitud ya ha sido procesada (estado: ${request.status}).`);
    error.status = 400;
    throw error;
  }
  const newStatus = action === 'approve' ? 'approved' : 'rejected';
  if (newStatus === 'approved' && request.lopdp_consent_status !== 'granted') {
    const error = new Error("No se puede aprobar una solicitud sin el consentimiento LOPDP del cliente.");
    error.status = 400;
    throw error;
  }
  if (newStatus === "approved" && isSubDistributorRequest(request)) {
    const qualityChecks = await getClientRequestQualityChecks(request.id);
    const qualityChecklist = buildQualityChecklistState(request, qualityChecks);
    if (qualityChecklist.summary.required_pending > 0) {
      const error = new Error("Calidad debe validar todo el checklist antes de aprobar.");
      error.status = 400;
      throw error;
    }
    if (qualityChecklist.summary.has_inconsistent) {
      const error = new Error("La solicitud tiene inconsistencias marcadas por calidad. Solo se puede rechazar.");
      error.status = 400;
      throw error;
    }
  }
  const approvalStatus = newStatus === 'approved' ? 'aprobado' : 'rechazado';
  const approvedBy = newStatus === 'approved' ? user?.id || null : null;
  const approvedAt = newStatus === 'approved' ? new Date() : null;
  const { rows: updatedRows } = await db.query(
    `
      UPDATE client_requests
         SET status = $1,
             approval_status = $2,
             rejection_reason = $3,
             approved_by = $4,
             approved_at = $5,
             updated_at = now()
       WHERE id = $6
       RETURNING *
    `,
    [
      newStatus,
      approvalStatus,
      newStatus === 'rejected' ? rejection_reason : null,
      approvedBy,
      approvedAt,
      id,
    ]
  );
  const updatedRequest = updatedRows[0];
  let approvalLetter = null;
  if (newStatus === 'approved') {
    await moveClientFolderToApproved(request.drive_folder_id);
    await ensureOwnerClientAssignment({
      clientRequestId: request.id,
      ownerEmail: request.created_by,
      actorEmail: user?.email,
      startsAt: approvedAt ? approvedAt.toISOString() : null,
    });
    approvalLetter = await generateClientApprovalLetter({
      request: updatedRequest,
      approvedBy: user,
    });
    if (approvalLetter?.id) {
      await db.query(
        "UPDATE client_requests SET approval_letter_file_id = $1 WHERE id = $2",
        [approvalLetter.id, id],
      );
      updatedRequest.approval_letter_file_id = approvalLetter.id;
    }
    if (isCrmSyncEnabled()) {
      try {
        await enqueueIntegrationEvent({
          eventType: "crm.client.approved",
          payload: {
            famspi_client_request_id: updatedRequest.id,
            ruc_cedula: updatedRequest.ruc_cedula,
            commercial_name: updatedRequest.commercial_name,
            legal_person_business_name: updatedRequest.legal_person_business_name,
            natural_person_firstname: updatedRequest.natural_person_firstname,
            natural_person_lastname: updatedRequest.natural_person_lastname,
            client_type: updatedRequest.client_type,
            client_email: updatedRequest.client_email,
            establishment_phone: updatedRequest.establishment_phone,
            establishment_cellphone: updatedRequest.establishment_cellphone,
            establishment_address: updatedRequest.establishment_address,
            establishment_city: updatedRequest.establishment_city,
            establishment_province: updatedRequest.establishment_province,
            shipping_address: updatedRequest.shipping_address,
            shipping_city: updatedRequest.shipping_city,
            shipping_province: updatedRequest.shipping_province,
            shipping_contact_name: updatedRequest.shipping_contact_name,
            legal_rep_name: updatedRequest.legal_rep_name,
            legal_rep_email: updatedRequest.legal_rep_email,
            approved_at: updatedRequest.approved_at,
            external_source: updatedRequest.external_source,
            external_id: updatedRequest.external_id,
          },
          idempotencyKey: `crm.client.approved.${updatedRequest.id}`,
          correlationId: String(updatedRequest.id),
        });
      } catch (crmErr) {
        logger.warn(
          { client_request_id: updatedRequest.id, error: crmErr?.message },
          "[CRM_SYNC] Error encolando evento de aprobacion de cliente — no bloquea la aprobacion",
        );
      }
    }
  }
  const outcome = newStatus === 'approved' ? 'Aprobada' : 'Rechazada';
  const approvalLetterLink =
    approvalLetter?.webViewLink || (approvalLetter?.id ? buildDriveLink(approvalLetter.id) : null);
  const backofficeUser = await getSingleUserByRole("backoffice_comercial");
  const backofficeEmail = backofficeUser?.email || getFallbackNotificationEmail();
  const recipients = uniqueRecipients(backofficeEmail, request.created_by);
  const detailLink = `${FRONTEND_URL}/dashboard/backoffice-comercial?request=${request.id}`;
  await sendMail({
    to: recipients,
    subject: `Solicitud de cliente F.ST-22 - ${request.commercial_name} ${outcome}`,
    html: `
      <h2>Solicitud ${outcome}</h2>
      <p><strong>Cliente:</strong> ${request.commercial_name}</p>
      <p><strong>Estado:</strong> ${outcome}</p>
      <p><strong>Procesado por:</strong> ${user.email}</p>
      ${newStatus === 'rejected' && rejection_reason ? `<p><strong>Motivo:</strong> ${rejection_reason}</p>` : ''}
      ${approvalLetterLink ? `<p><strong>Oficio de aprobación:</strong> <a href="${approvalLetterLink}" target="_blank" rel="noopener">${approvalLetterLink}</a></p>` : ''}
      <p>Consulta el detalle en SPI: <a href="${detailLink}" target="_blank" rel="noopener">${detailLink}</a></p>
    `,
    text: `Solicitud ${outcome}\nCliente: ${request.commercial_name}\nEstado: ${outcome}\nProcesado por: ${user.email}${newStatus === 'rejected' && rejection_reason ? `\nMotivo: ${rejection_reason}` : ''}${approvalLetterLink ? `\nOficio de aprobación: ${approvalLetterLink}` : ''}\nDetalle: ${detailLink}`,
    gmailUserId: user?.id || null,
    replyTo: user?.email || undefined,
    from: user?.email || undefined,
  });
  if (request?.created_by && user?.id) {
    try {
      const createdByUser = await getUserByEmail(request.created_by);
      if (createdByUser?.id) {
        await notificationManager.sendNotification({
          userId: createdByUser.id,
          customTitle: `Solicitud de cliente ${outcome}`,
          customMessage: `Tu solicitud #${request.id} fue ${outcome.toLowerCase()}.`,
          type: newStatus === "approved" ? "task" : "alert",
          source: "client_requests",
          priority: newStatus === "approved" ? 1 : 2,
          email: false,
          meta: {
            request_id: request.id,
            outcome: newStatus,
          },
        });
      }
    } catch (notifyError) {
      logger.warn({ notifyError, requestId: request.id }, "Error enviando notificacion al solicitante");
    }
  }

  return updatedRequest;
}

async function grantConsent({ token, audit = {} }) {
  if (!token) {
    const error = new Error("Token de consentimiento no proporcionado.");
    error.status = 400;
    throw error;
  }

  // Buscar solicitud por token
  const { rows } = await db.query(
    "SELECT * FROM client_requests WHERE lopdp_token = $1",
    [token]
  );
  const request = rows[0];

  if (!request) {
    const error = new Error("Token inválido o la solicitud no existe.");
    error.status = 404;
    throw error;
  }

  // Evitar reconfirmación
  if (request.lopdp_consent_status === "granted") {
    logger.warn(
      `Intento de re-confirmar consentimiento para la solicitud #${request.id}`
    );
    return request;
  }

  const clientIp = audit.ip || null;
  const userAgent = audit.userAgent || null;

  // Actualizar
  const { rows: updatedRows } = await db.query(
    `
    UPDATE client_requests
    SET 
      lopdp_consent_status = 'granted',
      status = 'pending_approval',
      lopdp_consent_method = COALESCE(lopdp_consent_method, 'email_link'),
      lopdp_consent_details = 'Consentimiento confirmado desde enlace público',
      lopdp_consent_at = NOW(),
      lopdp_consent_ip = $2,
      lopdp_consent_user_agent = $3,
      updated_at = NOW()
    WHERE id = $1
    RETURNING *;
    `,
    [request.id, clientIp, userAgent]
  );

  const updatedRequest = updatedRows[0];

  // Registrar evento de auditoría
  await recordConsentEvent({
    client_request_id: updatedRequest.id,
    event_type: "granted",
    method: "email_link",
    details:
      "Consentimiento confirmado por el cliente mediante enlace público.",
    ip: clientIp,
    user_agent: userAgent,
  });

  // Notificación interna
  const backofficeUser = await getSingleUserByRole("backoffice_comercial");
  const backofficeEmail = backofficeUser?.email || getFallbackNotificationEmail();
  const recipients = uniqueRecipients(backofficeEmail, updatedRequest.created_by);
  const detailLink = `${FRONTEND_URL}/dashboard/backoffice-comercial?request=${updatedRequest.id}`;
  await sendMail({
    to: recipients,
    subject: `Consentimiento confirmado F.ST-22 - ${updatedRequest.commercial_name || "Cliente pendiente"}`,
    html: `
      <h2>Consentimiento confirmado</h2>
      <p><strong>Cliente:</strong> ${updatedRequest.commercial_name || "N/A"}</p>
      <p><strong>Email:</strong> ${updatedRequest.client_email || "N/A"}</p>
      <p>Revisar la solicitud en Backoffice: <a href="${detailLink}" target="_blank" rel="noopener">${detailLink}</a></p>
    `,
    text: `Consentimiento confirmado\nSolicitud: #${updatedRequest.id}\nCliente: ${updatedRequest.commercial_name || "N/A"}\nEmail: ${updatedRequest.client_email || "N/A"}\nRevisar: ${detailLink}`,
  });

  return updatedRequest;
}

async function updateClientRequest(id, user, rawData = {}, rawFiles = {}) {
  await ensureClientRequestFileColumns();

  const { rows } = await db.query("SELECT * FROM client_requests WHERE id = $1", [id]);
  const request = rows[0];
  if (!request) {
    const error = new Error("Solicitud no encontrada.");
    error.status = 404;
    throw error;
  }

  if (request.created_by !== user.email) {
    const error = new Error("No tienes permiso para editar esta solicitud.");
    error.status = 403;
    throw error;
  }

  if (request.status !== "rejected" && request.status !== "pending_approval" && request.status !== "pending_consent") {
    const error = new Error("Solo puedes editar solicitudes rechazadas o pendientes.");
    error.status = 400;
    throw error;
  }

  const data = Object.fromEntries(
    Object.entries(rawData || {}).map(([key, value]) => [
      key,
      typeof value === "string" ? value.trim() : value,
    ]),
  );

  if (data.ruc_cedula) await assertRucAvailable(data.ruc_cedula, request.id);

  const normalizedFiles = rawFiles && typeof rawFiles === "object" ? rawFiles : {};

  const fileIds = {};
  const fileUploadPromises = Object.entries(normalizedFiles).map(async ([fieldName, fileArray]) => {
    if (!Array.isArray(fileArray) || !fileArray.length) return;
    const file = fileArray[0];
    if (!file) return;

    const driveFolderId = request.drive_folder_id;

    const uploadedFile = await uploadBase64File(
      file.originalname,
      file.buffer.toString("base64"),
      file.mimetype,
      driveFolderId,
    );
    const dbFieldName = `${fieldName}_id`;
    fileIds[dbFieldName] = uploadedFile.id;
  });
  await Promise.all(fileUploadPromises);

  const fieldsToUpdate = [
    "client_type", "legal_person_business_name", "nationality", "natural_person_firstname",
    "natural_person_lastname", "commercial_name", "establishment_name", "ruc_cedula",
    "establishment_province", "establishment_city", "establishment_address",
    "establishment_reference", "establishment_phone", "establishment_cellphone",
    "legal_rep_name", "legal_rep_position", "legal_rep_id_document", "legal_rep_cellphone",
    "legal_rep_email", "shipping_contact_name", "shipping_address", "shipping_city",
    "shipping_province", "shipping_reference", "shipping_phone", "shipping_cellphone",
    "shipping_delivery_hours", "operating_permit_status",
    "participates_public_procurement", "public_process_codes",
  ];

  if (fileIds.legal_rep_appointment_file_id) fieldsToUpdate.push("legal_rep_appointment_file_id");
  if (fileIds.ruc_file_id) fieldsToUpdate.push("ruc_file_id");
  if (fileIds.id_file_id) fieldsToUpdate.push("id_file_id");
  if (fileIds.bpadt_certification_file_id) fieldsToUpdate.push("bpadt_certification_file_id");
  if (fileIds.operating_permit_file_id) fieldsToUpdate.push("operating_permit_file_id");
  if (fileIds.consent_evidence_file_id) fieldsToUpdate.push("consent_evidence_file_id");

  const newStatus = request.lopdp_consent_status === 'granted' ? 'pending_approval' : 'pending_consent';

  const values = [];
  const setParts = fieldsToUpdate.map((field) => {
    let val;
    if (field.endsWith("_id")) {
      if (fileIds[field]) {
        val = fileIds[field];
      } else {
        return null;
      }
    } else {
      val = data[field];
    }

    if (val !== undefined) {
      values.push(val);
      return `${field} = $${values.length} `;
    }
    return null;
  }).filter(Boolean);

  values.push(newStatus);
  setParts.push(`status = $${values.length} `);
  setParts.push(`rejection_reason = NULL`);
  setParts.push(`updated_at = now()`);

  const setClause = setParts.join(", ");

  const query = `UPDATE client_requests SET ${setClause} WHERE id = $${values.length + 1} RETURNING * `;
  values.push(id);

  const { rows: updatedRows } = await db.query(query, values);
  const updatedRequest = updatedRows[0];

  const backofficeUser = await getSingleUserByRole("backoffice_comercial");
  const backofficeEmail = backofficeUser?.email || getFallbackNotificationEmail();
  const recipients = uniqueRecipients(backofficeEmail, updatedRequest.created_by);
  const detailLink = `${FRONTEND_URL}/dashboard/backoffice-comercial?request=${updatedRequest.id}`;
  await sendMail({
    to: recipients,
    subject: `Solicitud de cliente F.ST-22 - ${updatedRequest.commercial_name} corregida`,
    html: `
      <h2>Solicitud corregida y reenviada</h2>
      <p><strong>Cliente:</strong> ${updatedRequest.commercial_name}</p>
      <p>El usuario ha corregido la solicitud previamente rechazada. Está pendiente de nueva revisión.</p>
      <p>Revisar en SPI: <a href="${detailLink}" target="_blank" rel="noopener">${detailLink}</a></p>
    `,
    text: `Solicitud corregida y reenviada\nCliente: ${updatedRequest.commercial_name} (#${updatedRequest.id})\nPendiente de nueva revisión. Ver en SPI: ${detailLink}`,
    gmailUserId: user?.id || null,
    replyTo: user?.email || undefined,
    from: user?.email || undefined,
  });

  return updatedRequest;
}

module.exports = {
  listRequests,
  getRequestType,
  createRequest,
  saveAttachment,
  addDriveAttachment,
  getRequestFull,
  generateActa,
  generateClientApprovalLetter,
  updateRequestStatus,
  processCreditRequestDecision,
  markRequestCompleted,
  registerIndependentInspectionResult,
  uploadSignedInspectionReport,
  cancelRequest,
  resubmit,
  createClientRequest,
  findExistingClientByRuc,
  listClientRequests,
  getClientRequestSummary,
  getClientRequestById,
  updateClientRequestQualityChecklist,
  processClientRequest,
  grantConsent,
  sendConsentEmailToken,
  verifyConsentEmailToken,
  updateClientRequest,
};
