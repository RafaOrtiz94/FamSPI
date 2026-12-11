// /internal/labcontrol/v1 · API interna para FAM LabControl (rutas aceptadas el 21/11/2026).
// Fase 1-2: lecturas y recepciones. Fase 3: saldo y pedidos. Montado en mountPublicRoutes con su propia autenticación (no usa JWT de usuarios).
const express = require("express");
const { requireLabcontrol } = require("./labcontrolAuth.middleware");
const service = require("./labcontrolBridge.service");

const router = express.Router();
router.use(requireLabcontrol);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bad = (res, message) => res.status(400).json({ ok: false, code: "LC_INVALID_PARAM", message });
const intParam = (v) => (/^\d{1,10}$/.test(String(v)) ? Number(v) : null);

const handle = (fn) => async (req, res) => {
  try {
    res.json(await fn(req, res));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, code: error.code, message: error.message });
    req.log?.error?.(error);
    return res.status(500).json({ ok: false, code: "LC_INTERNAL", message: "Error interno" });
  }
};

router.get("/clients/:clientId", (req, res) => {
  const id = intParam(req.params.clientId);
  return id ? handle(() => service.getClient(id))(req, res) : bad(res, "clientId inválido");
});

router.get("/clients/:clientId/equipment", (req, res) => {
  const id = intParam(req.params.clientId);
  return id ? handle(() => service.getEquipment(id))(req, res) : bad(res, "clientId inválido");
});

router.get("/clients/:clientId/processes", (req, res) => {
  const id = intParam(req.params.clientId);
  const status = String(req.query.status || "registered");
  if (!id) return bad(res, "clientId inválido");
  if (!["draft", "registered", "cancelled"].includes(status)) return bad(res, "status inválido");
  return handle(() => service.getProcesses(id, status))(req, res);
});

router.get("/processes/:processId/limits", (req, res) =>
  UUID.test(req.params.processId) ? handle(() => service.getLimits(req.params.processId))(req, res) : bad(res, "processId inválido"));

router.get("/catalog", (req, res) => {
  const since = req.query.updated_since ? new Date(String(req.query.updated_since)) : null;
  if (since && Number.isNaN(since.getTime())) return bad(res, "updated_since inválido");
  const cursor = req.query.cursor ? intParam(req.query.cursor) : null;
  if (req.query.cursor && !cursor) return bad(res, "cursor inválido");
  return handle(() => service.getCatalog({ updatedSince: since ? since.toISOString() : null, cursor }))(req, res);
});

router.get("/clients/:clientId/dispatches", (req, res) => {
  const id = intParam(req.params.clientId);
  const since = new Date(String(req.query.since || ""));
  if (!id) return bad(res, "clientId inválido");
  if (!req.query.since || Number.isNaN(since.getTime())) return bad(res, "since es obligatorio (ISO 8601)");
  return handle(() => service.getDispatches(id, since.toISOString()))(req, res);
});

router.post("/receipts", async (req, res) => {
  const key = String(req.headers["idempotency-key"] || "");
  const b = req.body || {};
  if (!key || key.length > 128) return bad(res, "Idempotency-Key es obligatorio");
  if (!UUID.test(String(b.dispatch_batch_id || ""))) return bad(res, "dispatch_batch_id inválido");
  if (!["received", "discrepancy"].includes(b.status)) return bad(res, "status inválido");
  if (String(b.receiver_name || "").trim().length < 3) return bad(res, "receiver_name obligatorio");
  if (b.lines && (!Array.isArray(b.lines) || b.lines.some((l) => !Number.isInteger(l?.dispatch_line_id) || !(Number(l?.received_units) >= 0)))) {
    return bad(res, "lines inválidas");
  }
  try {
    const out = await service.respondReceipt({ idempotencyKey: key, body: b });
    return res.status(out.status).json(out.body);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, code: error.code, message: error.message });
    req.log?.error?.(error);
    return res.status(500).json({ ok: false, code: "LC_INTERNAL", message: "Error interno" });
  }
});

router.get("/processes/:processId/balance", (req, res) =>
  UUID.test(req.params.processId) ? handle(() => service.getBalance(req.params.processId))(req, res) : bad(res, "processId inválido"));

router.get("/processes/:processId/orders/:orderId", (req, res) => {
  const orderId = intParam(req.params.orderId);
  if (!UUID.test(req.params.processId) || !orderId) return bad(res, "processId u orderId inválido");
  return handle(() => service.getOrder(req.params.processId, orderId))(req, res);
});

router.post("/processes/:processId/orders", async (req, res) => {
  const key = String(req.headers["idempotency-key"] || "");
  const b = req.body || {};
  if (!UUID.test(req.params.processId)) return bad(res, "processId inválido");
  if (!key || key.length > 128) return bad(res, "Idempotency-Key es obligatorio");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(b.period || ""))) return bad(res, "period inválido (AAAA-MM)");
  if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > 500
      || b.lines.some((l) => !Number.isInteger(l?.line_id) || !(Number(l?.requested_units) > 0))) return bad(res, "lines inválidas");
  try {
    const out = await service.createOrder({ fileId: req.params.processId, idempotencyKey: key, body: b });
    return res.status(out.status).json(out.body);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, code: error.code, message: error.message });
    req.log?.error?.(error);
    return res.status(500).json({ ok: false, code: "LC_INTERNAL", message: "Error interno" });
  }
});

module.exports = router;
