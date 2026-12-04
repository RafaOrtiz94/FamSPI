// Lectura de una solicitud de credito (F.VE-02), compartida por la bandeja y el inicio de Finanzas.
const parsePayload = (request) => {
  if (typeof request?.payload !== "string") return request?.payload || {};
  try {
    return JSON.parse(request.payload);
  } catch {
    return {};
  }
};

export const getClientLabel = (request) => {
  const p = parsePayload(request);
  return p.razon_social || p.nombre_cliente || p.client_name || request?.requester_email || "Cliente sin nombre";
};

export const getSuggestedAmount = (request) => {
  const value = Number(parsePayload(request).cupo_credito_sugerido || 0);
  return Number.isFinite(value) && value > 0 ? value.toLocaleString("es-EC", { style: "currency", currency: "USD" }) : "sin cupo";
};

export const creditStatus = (request) => {
  const s = String(request?.status || "").trim().toLowerCase();
  if (["aprobado", "approved"].includes(s)) return "approved";
  if (["rechazado", "rejected"].includes(s)) return "rejected";
  if (["cancelado", "cancelled", "anulado"].includes(s)) return "cancelled";
  return "pending";
};

export const isCreditPending = (request) => creditStatus(request) === "pending";
