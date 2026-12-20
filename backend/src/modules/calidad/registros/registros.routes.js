const express = require("express");
const { verifyToken } = require("../../../middlewares/auth");
const { requireRole } = require("../../../middlewares/roles");
const service = require("./registros.service");

/**
 * /api/v1/calidad/registros — registros comunes de los procedimientos CA-01-xx.
 * Lectura: Calidad y Gerencia. Escritura y cambios de estado: Calidad (incluye jefe_calidad).
 */
const router = express.Router();
router.use(verifyToken);

const READ = ["calidad", "gerencia", "gerencia_general"];
const WRITE = ["calidad"];

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ ok: false, message: err.message, code: err.code });
    return next(err);
  }
};

router.get("/:module/definicion", requireRole(READ), handle(async (req, res) => {
  res.json({ ok: true, data: service.getDefinition(req.params.module) });
}));

router.get("/:module/:kind", requireRole(READ), handle(async (req, res) => {
  res.json({ ok: true, data: await service.list(req.params.module, req.params.kind, { parentId: req.query.parentId }) });
}));

router.post("/:module/:kind", requireRole(WRITE), handle(async (req, res) => {
  res.status(201).json({ ok: true, data: await service.create(req.params.module, req.params.kind, req.body, req.user) });
}));

router.patch("/:module/:kind/:id", requireRole(WRITE), handle(async (req, res) => {
  res.json({ ok: true, data: await service.update(req.params.module, req.params.kind, req.params.id, req.body, req.user) });
}));

router.put("/:module/:kind/:id/estado", requireRole(WRITE), handle(async (req, res) => {
  res.json({ ok: true, data: await service.transition(req.params.module, req.params.kind, req.params.id, req.body, req.user) });
}));

router.get("/:module/:kind/:id/historial", requireRole(READ), handle(async (req, res) => {
  res.json({ ok: true, data: await service.history(req.params.module, req.params.kind, req.params.id) });
}));

module.exports = router;
