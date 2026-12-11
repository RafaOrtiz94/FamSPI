// Crédito del cliente en FAM ERP (GET <ERP_CREDIT_URL>/credit-status, cabecera x-service-key).
// APAGADO por omisión: solo actúa con ERP_CREDIT_CHECK_ENABLED=true. Mientras FAM ERP sea un prototipo, en producción no tiene efecto.
// Política ante una falla del ERP: se permite el pedido y se registra en el log (los clientes son laboratorios clínicos;
// una caída del ERP no debe dejar sin reactivos a los pacientes). Solo bloquea cuando el ERP responde "bloqueado".
const logger = require("../config/logger");

function isEnabled() {
  return process.env.ERP_CREDIT_CHECK_ENABLED === "true" && !!process.env.ERP_CREDIT_URL && !!process.env.ERP_SERVICE_KEY;
}

async function checkClientCredit({ ruc, context }) {
  if (!isEnabled()) return { checked: false, blocked: false, status: "disabled" };
  const taxId = String(ruc || "").trim().toUpperCase();
  if (!taxId) return { checked: false, blocked: false, status: "no_ruc" };
  const url = `${process.env.ERP_CREDIT_URL}/credit-status?tax_id=${encodeURIComponent(taxId)}&context=${encodeURIComponent(String(context || "").slice(0, 120))}`;
  try {
    const r = await fetch(url, { headers: { "x-service-key": process.env.ERP_SERVICE_KEY, Accept: "application/json" }, signal: AbortSignal.timeout(5000) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      logger.warn({ status: r.status, taxId }, "[ERP_CREDIT] El ERP respondió con error; se permite la operación");
      return { checked: false, blocked: false, status: "erp_error" };
    }
    return { checked: true, blocked: data.blocked === true, status: String(data.status || "unknown"), message: data.message || null };
  } catch (error) {
    logger.warn({ error: error?.message, taxId }, "[ERP_CREDIT] El ERP no respondió; se permite la operación");
    return { checked: false, blocked: false, status: "erp_unreachable" };
  }
}

/** Lanza 409 CREDIT_BLOCKED si el ERP reporta al cliente bloqueado (mora sobre su plazo de gracia, cupo superado o cartera castigada). */
async function assertClientCredit({ ruc, context }) {
  const r = await checkClientCredit({ ruc, context });
  if (r.blocked) {
    const error = new Error(r.message || "Cliente bloqueado por crédito en FAM ERP");
    error.status = 409;
    error.code = "CREDIT_BLOCKED";
    error.details = { credit_status: r.status };
    throw error;
  }
  return r;
}

module.exports = { checkClientCredit, assertClientCredit, isEnabled };
