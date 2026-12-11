// /internal/erp/v1 · API interna para FAM ERP (ofertas → cotizaciones; expedientes → demanda del reabastecimiento), solo lectura
// salvo POST /product-inventory/snapshot (agente de Oracle Silver, ADR-004 en docs/integraciones/silver).
// Apagada salvo ERP_BRIDGE_ENABLED=true (responde 404). Autenticación: firma HMAC (x-erp-signature: t=<epoch>,v1=<hex>) con ERP_BRIDGE_HMAC,
// la misma verificación (±300 s, comparación en tiempo constante) que el bridge de LabControl.
const express = require("express");
const logger = require("../../config/logger");
const { verifySignature } = require("../labcontrol-bridge/labcontrolAuth.middleware");
const service = require("./erpBridge.service");
const { syncSnapshot } = require("../product-inventory/productInventorySync.service");
const { syncErpDispatches } = require("../consumable-files/erpDispatches.service");

const SNAPSHOT_PATH = "/product-inventory/snapshot";
// Egresos (salidas SA) de Silver para cotejarlos con los pedidos de consumibles (ADR-005).
const DISPATCHES_PATH = "/consumables/erp-dispatches";

const router = express.Router();
const deny = (res, status, code, message) => res.status(status).json({ ok: false, code, message });

router.use((req, res, next) => {
  if (String(process.env.ERP_BRIDGE_ENABLED || "").toLowerCase() !== "true") return deny(res, 404, "NOT_FOUND", "Ruta no encontrada");
  const secret = String(process.env.ERP_BRIDGE_HMAC || "");
  if (!secret) return deny(res, 503, "ERP_BRIDGE_NOT_CONFIGURED", "El bridge del ERP no está configurado");
  // Unica escritura: la foto de existencias que envia el agente de Silver (ADR-004). Se firma el cuerpo JSON.
  const isSnapshot = req.method === "POST" && [SNAPSHOT_PATH, DISPATCHES_PATH].includes(req.path);
  if (req.method !== "GET" && !isSnapshot) return deny(res, 405, "METHOD_NOT_ALLOWED", "Solo lectura");
  let ok = false;
  try { ok = verifySignature(req.headers["x-erp-signature"], secret, isSnapshot ? JSON.stringify(req.body ?? {}) : ""); } catch { ok = false; }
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

// Foto de existencias por lote desde Oracle Silver. { extracted_at, agent, dry_run?, rows: [...] }
router.post(SNAPSHOT_PATH, async (req, res) => {
  try {
    const body = req.body || {};
    res.json({ ok: true, ...(await syncSnapshot({ rows: body.rows, extractedAt: body.extracted_at, agent: body.agent, dryRun: body.dry_run === true })) });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ ok: false, code: error.code, message: error.message, details: error.details || null });
    logger.error({ err: error.message }, "[ERP_BRIDGE] error en la sincronizacion de inventario");
    return res.status(500).json({ ok: false, code: "ERP_BRIDGE_INTERNAL", message: "Error interno" });
  }
});

router.post(DISPATCHES_PATH, async (req, res) => {
  try {
    const body = req.body || {};
    res.json({ ok: true, ...(await syncErpDispatches({ dispatches: body.dispatches, unitRatios: body.unit_ratios, agent: body.agent })) });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ ok: false, code: error.code, message: error.message });
    logger.error({ err: error.message }, "[ERP_BRIDGE] error en la sincronizacion de egresos");
    return res.status(500).json({ ok: false, code: "ERP_BRIDGE_INTERNAL", message: "Error interno" });
  }
});

router.get("/offers", (req, res) => {
  const since = req.query.updated_since ? new Date(String(req.query.updated_since)) : null;
  if (since && Number.isNaN(since.getTime())) return deny(res, 400, "ERP_INVALID_PARAM", "updated_since inválido");
  const cursor = req.query.cursor ? String(req.query.cursor) : null;
  if (cursor && !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\|\d{1,18}$/.test(cursor)) return deny(res, 400, "ERP_INVALID_PARAM", "cursor inválido");
  return handle(() => service.getOffers({ updatedSince: since ? since.toISOString() : null, cursor }))(req, res);
});

router.get("/demand", handle(() => service.getDemand()));

module.exports = router;
