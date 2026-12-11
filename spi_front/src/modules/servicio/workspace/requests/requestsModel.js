// Modelo de la bandeja de solicitudes de servicio: inspecciones de ambiente (F.ST-20, desde Business Case,
// Compras o independientes) y retiros de equipo (F.ST-21). Todas llegan desde Comercial; Servicio decide,
// coordina y ejecuta. Cada solicitud se ubica en una columna del tablero según su etapa.

export const STAGES = [
  { key: "decide", label: "Por decidir", mineLabel: "Por decidir", hint: "Esperan aprobación, técnico y fecha" },
  { key: "active", label: "En curso", mineLabel: "Por visitar", hint: "Coordinadas y en ejecución" },
  { key: "reinspection", label: "Re-inspección", mineLabel: "Re-inspección", hint: "Sitio no conforme, visita reagendada" },
  { key: "signature", label: "Por firmar", mineLabel: "Por firmar", hint: "F.ST-07 conforme: falta subir el firmado por el cliente" },
  { key: "closed", label: "Cerradas", mineLabel: "Hechas", hint: "Completadas o rechazadas" },
];

export const SOURCE_LABEL = {
  bc: "Business Case",
  compras_public: "Compra pública",
  compras_private: "Compra privada",
  independientes: "Independiente",
  retiro: "Retiro",
};

const DECIDE = ["pending", "pendiente", "pending_review", "pending_approval"];
const CLOSED = ["completed", "completado", "rejected", "rechazado", "cancelled", "cancelado"];
const lower = (value) => String(value || "").toLowerCase();

export const safeJson = (value) => {
  if (!value) return {};
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

export const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ""));

const daysSince = (value) => (value ? Math.floor((Date.now() - new Date(value).getTime()) / 86400000) : 0);

// ---------------- Inspecciones ----------------
const inspectionStage = (item) => {
  const status = lower(item.status);
  if (status === "pending_client_signature") return "signature";
  if (item.sourceType === "independientes" && item.payload?.inspection_client_signature_pending && !CLOSED.includes(status)) return "signature";
  if (status === "non_compliant_reinspection_pending") return "reinspection";
  if (item.sourceType === "independientes" && item.payload?.inspection_result === "non_compliant" && !CLOSED.includes(status)) return "reinspection";
  if (CLOSED.includes(status)) return "closed";
  if (DECIDE.includes(status)) return "decide";
  // Compra pública aún sin fecha exacta: la jefatura debe coordinarla.
  if (item.sourceType === "compras" && item.purchaseType === "public" && !item.scheduledDate) return "decide";
  return "active";
};

const finishInspection = (item) => {
  const stage = inspectionStage(item);
  return {
    ...item,
    kind: "inspection",
    stage,
    sourceKey: item.sourceType === "compras" ? `compras_${item.purchaseType}` : item.sourceType,
    assigneeId: item.assignedUserId || item.assignedTechnicianId || "",
    assigneeName: item.assignedUserName || item.assignedTechnicianName || "",
    dueDate: item.scheduledDate || item.minDate || "",
    urgent: stage === "reinspection" || (stage === "decide" && daysSince(item.requestedAt) > 3),
  };
};

export const normalizeBcItems = (payload) => {
  const rows = Array.isArray(payload?.items) ? payload.items : Array.isArray(payload) ? payload : [];
  return rows
    .filter((row) => row?.modern_bc_metadata?.environment_inspection_request?.request_id)
    .map((row) => {
      const inspection = row.modern_bc_metadata?.environment_inspection_request || {};
      const businessCaseId = row.business_case_id || row.businessCaseId || row.id || row.business_case?.id || null;
      return finishInspection({
        id: `bc:${businessCaseId || inspection.request_id}`,
        sourceType: "bc",
        sourceId: businessCaseId,
        requestId: inspection.request_id || null,
        clientName: row.client_name || "Cliente sin registrar",
        city: row.city || row.main_city || row.province || "",
        status: inspection.status || "pending",
        requestedAt: inspection.requested_at || row.updated_at || row.created_at || null,
        assignedUserId: inspection.assigned_user_id || "",
        assignedUserName: inspection.assigned_user_name || "",
        scheduledDate: inspection.inspection_date || "",
        minDate: inspection.inspection_min_date || "",
        maxDate: inspection.inspection_max_date || "",
        notes: inspection.notes || "",
        reason: inspection.reason || "",
        followUpDate: inspection.follow_up_date || "",
        reportLink: inspection.report_link || "",
        tipoInspeccion: "costos",
        raw: row,
      });
    });
};

export const normalizePurchaseItems = (publicRows = [], privateRows = []) => {
  const pick = (row) => row?.inspection_request_id || row?.inspection_scheduled_date || row?.inspection_coordination_status;
  const base = (row, purchaseType, clientName) =>
    finishInspection({
      id: `compras:${purchaseType}:${row.id}`,
      sourceType: "compras",
      purchaseType,
      sourceId: row.id,
      requestId: row.inspection_request_id || null,
      clientName,
      city: row.city || row.delivery_city || "",
      // Tras el F.ST-07 manda el estado de la inspección en sitio (por firmar, re-inspección o conforme cerrada).
      status: ["pending_client_signature", "non_compliant_reinspection_pending"].includes(row.site_inspection_status)
        ? row.site_inspection_status
        : row.site_inspection_status === "ready_for_installation"
          ? "completed"
          : row.inspection_coordination_status || (row.inspection_scheduled_date ? "accepted" : "pending"),
      requestedAt: row.inspection_requested_at || row.updated_at || row.created_at || null,
      scheduledDate: row.inspection_scheduled_date || "",
      proposedDate: row.inspection_proposed_date || "",
      minDate: row.inspection_min_date || "",
      maxDate: row.inspection_max_date || "",
      notes: row.inspection_coordination_notes || row.inspection_proposed_notes || "",
      assignedTechnicianId: row.inspection_assigned_technician_id || "",
      assignedTechnicianName: row.inspection_assigned_technician_name || "",
      siteResult: row.site_inspection_result || "",
      followUpDate: String(row.site_inspection_follow_up_date || "").slice(0, 10),
      reportLink: row.site_inspection_report_link || "",
      clientSignedLink: row.site_inspection_client_signed_report_link || "",
      expectedUpdatedAt: row.updated_at || null,
      tipoInspeccion: "normal",
      raw: row,
    });
  return [
    ...(Array.isArray(publicRows) ? publicRows : []).filter(pick).map((row) => base(row, "public", row.client_name || row.contracting_entity || "Cliente sin registrar")),
    ...(Array.isArray(privateRows) ? privateRows : []).filter(pick).map((row) => {
      const snapshot = row.client_snapshot || {};
      return base(row, "private", snapshot.commercial_name || snapshot.client_name || snapshot.name || "Cliente sin registrar");
    }),
  ];
};

export const normalizeIndependentItems = (payload) => {
  const rows = Array.isArray(payload?.rows) ? payload.rows : Array.isArray(payload) ? payload : [];
  return rows
    .map((row) => {
      const data = safeJson(row.payload);
      return {
        id: `independiente:${row.id}`,
        sourceType: "independientes",
        sourceId: row.id,
        requestId: row.id,
        clientName: data.cliente || data.nombre_cliente || data.client_name || "Cliente sin registrar",
        city: data.ubicacion || data.ciudad || data.sede || "",
        status: row.status || "pending_approval",
        requestedAt: row.created_at || null,
        minDate: data.fecha_instalacion || "",
        maxDate: data.fecha_tope_instalacion || data.fecha_instalacion || "",
        notes: data.observaciones || data.notes || "",
        tipoInspeccion: data.tipo_inspeccion || "normal",
        origen: data.origen || null,
        assignedUserId: row.inspection_assigned_user_id || "",
        assignedUserName: row.inspection_assigned_user_name || "",
        scheduledDate: row.inspection_scheduled_date || "",
        followUpDate: data.inspection_follow_up_date || "",
        reportLink: data.inspection_report_link || "",
        requester: row.requester_email || "",
        payload: data,
        raw: row,
      };
    })
    // Las F.ST-20 creadas por Business Case o Compras ya llegan por su propia fuente.
    .filter((item) => !["business_case", "compras"].includes(item.origen))
    .map(finishInspection);
};

// ---------------- Retiros ----------------
const withdrawalStage = (requestStatus, workflowStatus) => {
  const status = lower(requestStatus);
  if (["rechazado", "rejected", "cancelado", "cancelled"].includes(status)) return "closed";
  if (DECIDE.includes(status)) return "decide";
  if (lower(workflowStatus) === "cerrado" || status === "completado") return "closed";
  return "active";
};

export const WITHDRAWAL_STATUS = {
  withdrawal_requested: "Retiro solicitado",
  withdrawal_coordinated: "Retiro coordinado",
  desinfectado: "Desinfectado",
  embalado: "Embalado",
  retirado: "Retirado",
  cerrado: "Cerrado",
};

export const normalizeWithdrawals = (requestRows = [], workflowRows = []) => {
  const workflowByRequest = new Map(
    (Array.isArray(workflowRows) ? workflowRows : []).filter((row) => row?.request_id).map((row) => [Number(row.request_id), row]),
  );
  return (Array.isArray(requestRows) ? requestRows : []).map((row) => {
    const payload = safeJson(row.payload);
    const workflow = workflowByRequest.get(Number(row.id)) || null;
    const workOrder = workflow?.workflow_state?.work_order || {};
    const stage = withdrawalStage(row.status, workflow?.workflow_status);
    return {
      id: `retiro:${row.id}`,
      kind: "withdrawal",
      sourceKey: "retiro",
      sourceType: "retiro",
      sourceId: row.id,
      requestId: row.id,
      clientName: payload.nombre_cliente || "Cliente sin registrar",
      city: payload.ciudad || payload.direccion_cliente || "",
      status: row.status,
      workflowStatus: workflow?.workflow_status || "withdrawal_requested",
      stage,
      requestedAt: row.created_at || null,
      dueDate: String(payload.fecha_retiro || "").slice(0, 10),
      assigneeId: workOrder.assigned_user_id || "",
      assigneeName: workOrder.assigned_to || "",
      requester: row.requester_email || "",
      payload,
      workflow,
      urgent: stage === "decide" && daysSince(row.created_at) > 3,
      raw: row,
    };
  });
};

export const sortCards = (cards) =>
  [...cards].sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    const da = a.dueDate || "9999";
    const db = b.dueDate || "9999";
    if (a.stage !== "closed" && da !== db) return da.localeCompare(db);
    return new Date(b.requestedAt || 0) - new Date(a.requestedAt || 0);
  });

export const formatShortDate = (value) => {
  if (!value) return "";
  const date = new Date(String(value).length === 10 ? `${value}T00:00:00` : value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("es-EC", { day: "numeric", month: "short" });
};
