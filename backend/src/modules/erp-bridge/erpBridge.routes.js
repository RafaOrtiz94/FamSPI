// /internal/erp/v1 · API interna de solo lectura para FAM ERP (ofertas → cotizaciones; expedientes → demanda del reabastecimiento).
// Apagada salvo ERP_BRIDGE_ENABLED=true (responde 404). Autenticación: firma HMAC (x-erp-signature: t=<epoch>,v1=<hex>) con ERP_BRIDGE_HMAC,
// la misma verificación (±300 s, comparación en tiempo constante) que el bridge de LabControl.
const express = require("express");
const logger = require("../../config/logger");
const { verifySignature } = require("../labcontrol-bridge/labcontrolAuth.middleware");
const service = require("./erpBridge.service");

const router = express.Router();
const deny = (res, status, code, message) => res.status(status).json({ ok: false, code, message });

router.use((req, res, next) => {
  if (String(process.env.ERP_BRIDGE_ENABLED || "").toLowerCase() !== "true") return deny(res, 404, "NOT_FOUND", "Ruta no encontrada");
  const secret = String(process.env.ERP_BRIDGE_HMAC || "");
  if (!secret) return deny(res, 503, "ERP_BRIDGE_NOT_CONFIGURED", "El bridge del ERP no está configurado");
  if (req.method !== "GET") return deny(res, 405, "METHOD_NOT_ALLOWED", "Solo lectura");
  let ok = false;
  try { ok = verifySignature(req.headers["x-erp-signature"], secret, ""); } catch { ok = false; }
  if (!ok) {
    logger.warn({ path: req.path, ip: req.ip }, "[ERP_BRIDGE] firma inválida o vencida");
    return deny(res, 401, "ERP_BAD_SIGNATURE", "Firma inválida o vencida");
  }
  return next();
});

const handle = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (error) {
    req.log?.error?.(error);
    logger.error({ err: error.message, path: req.path }, "[ERP_BRIDGE] error");
    res.status(500).json({ ok: false, code: "ERP_BRIDGE_INTERNAL", message: "Error interno" });
  }
};

router.get("/offers", (req, res) => {
  const since = req.query.updated_since ? new Date(String(req.query.updated_since)) : null;
  if (since && Number.isNaN(since.getTime())) return deny(res, 400, "ERP_INVALID_PARAM", "updated_since inválido");
  const cursor = req.query.cursor ? String(req.query.cursor) : null;
  if (cursor && !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\|\d{1,18}$/.test(cursor)) return deny(res, 400, "ERP_INVALID_PARAM", "cursor inválido");
  return handle(() => service.getOffers({ updatedSince: since ? since.toISOString() : null, cursor }))(req, res);
});

router.get("/demand", handle(() => service.getDemand()));

module.exports = router;
