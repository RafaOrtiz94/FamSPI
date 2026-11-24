// Autenticación de la API interna para FAM LabControl (ADR-002 §2).
// Capas: 1) bridge habilitado por entorno; 2) token OIDC de la cuenta de servicio de LabControl;
// 3) firma HMAC del cuerpo con marca de tiempo (±300 s). Falla cerrado en producción.
const crypto = require("crypto");
const { OAuth2Client } = require("google-auth-library");
const logger = require("../../config/logger");

const verifier = new OAuth2Client();
const MAX_SKEW_SECONDS = 300;

const deny = (res, status, code, message) => res.status(status).json({ ok: false, code, message });

function verifySignature(header, secret, rawBody, now = Math.floor(Date.now() / 1000)) {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(String(header || ""));
  if (!m) return false;
  if (Math.abs(now - Number(m[1])) > MAX_SKEW_SECONDS) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${m[1]}.${rawBody}`).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(expected));
}

async function verifyServiceAccount(req) {
  const saEmail = String(process.env.LABCONTROL_SA_EMAIL || "").trim().toLowerCase();
  if (!saEmail) return process.env.NODE_ENV !== "production"; // en producción es obligatorio
  const auth = String(req.headers.authorization || "");
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return false;
  const audience = String(process.env.LABCONTROL_OIDC_AUDIENCE || "").trim();
  if (!audience) return false;
  const ticket = await verifier.verifyIdToken({ idToken: token, audience });
  const p = ticket.getPayload() || {};
  return p.email_verified === true && String(p.email || "").toLowerCase() === saEmail;
}

async function requireLabcontrol(req, res, next) {
  if (String(process.env.LABCONTROL_BRIDGE_ENABLED || "").toLowerCase() !== "true") {
    return deny(res, 404, "NOT_FOUND", "Ruta no encontrada");
  }
  const secret = String(process.env.LABCONTROL_HMAC_IN || "");
  if (!secret) return deny(res, 503, "LC_BRIDGE_NOT_CONFIGURED", "El bridge de LabControl no está configurado");
  try {
    if (!(await verifyServiceAccount(req))) return deny(res, 401, "LC_UNAUTHENTICATED", "Identidad de servicio inválida");
  } catch (error) {
    logger.warn({ err: error.message }, "[LABCONTROL_BRIDGE] token OIDC rechazado");
    return deny(res, 401, "LC_UNAUTHENTICATED", "Identidad de servicio inválida");
  }
  // Fase 1: solo GET (cuerpo vacío). Las escrituras (Fase 2+) firmarán el cuerpo crudo.
  const rawBody = req.method === "GET" ? "" : JSON.stringify(req.body ?? {});
  if (!verifySignature(req.headers["x-lc-signature"], secret, rawBody)) {
    logger.warn({ path: req.path, ip: req.ip }, "[LABCONTROL_BRIDGE] firma inválida o vencida");
    return deny(res, 401, "LC_BAD_SIGNATURE", "Firma inválida o vencida");
  }
  return next();
}

module.exports = { requireLabcontrol, verifySignature, MAX_SKEW_SECONDS };
