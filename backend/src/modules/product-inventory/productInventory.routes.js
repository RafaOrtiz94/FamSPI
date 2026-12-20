const express = require("express");

const { verifyToken } = require("../../middlewares/auth");
const { requireRole } = require("../../middlewares/roles");
const ctrl = require("./productInventory.controller");

const router = express.Router();

// Decision de negocio: cargan y consultan Logistica y Operaciones (admin bypasea en requireRole).
const inventoryRoles = ["jefe_logistica", "logistica", "jefe_operaciones", "operaciones"];

// Gerencia General consulta en solo lectura (decisión 2026-11-28): ve existencias, alertas,
// planificación, historial de cargas y el reporte; no carga CSV ni cambia ajustes.
const readOnlyRoles = ["gerencia"]; // grupo: gerencia, gerencia_general, gerente_general...
const readers = [...inventoryRoles, ...readOnlyRoles];

// Excepcion: comercial (asesores, jefe, backoffice), jefe_financiero y gerencia consultan existencias desde el
// Control de Consumibles (decision 2026-12-10: ven el stock de bodega en "Consumo y saldos"). Solo cantidades,
// lotes y vencimientos: este endpoint no devuelve costos.
router.get("/by-catalog", verifyToken, requireRole([...readers, "comercial", "jefe_financiero"]), ctrl.getStockByCatalog);
// backoffice_comercial carga el inventario del ERP antes de cada egreso (obligatorio, decision 2026-11-25).
router.get("/status", verifyToken, requireRole([...inventoryRoles, "backoffice_comercial", ...readOnlyRoles]), ctrl.getStatus);
router.post("/imports/preview", verifyToken, requireRole([...inventoryRoles, "backoffice_comercial"]), ctrl.previewImport);
router.post("/imports", verifyToken, requireRole([...inventoryRoles, "backoffice_comercial"]), ctrl.confirmImport);
router.get("/", verifyToken, requireRole(readers), ctrl.listCurrent);
router.get("/imports", verifyToken, requireRole(readers), ctrl.listImports);
router.get("/kit-openings", verifyToken, requireRole(readers), ctrl.listKitOpenings);
router.get("/alerts", verifyToken, requireRole(readers), ctrl.getAlerts);
router.get("/planning", verifyToken, requireRole(readers), ctrl.getPlanning);
router.get("/export", verifyToken, requireRole(readers), ctrl.exportReport);
router.get("/groups", verifyToken, requireRole(readers), ctrl.listGroups);
// Cambios: solo Logística y Operaciones.
router.patch("/settings/:code", verifyToken, requireRole(inventoryRoles), ctrl.setProductSettings);
router.patch("/links/:code", verifyToken, requireRole(inventoryRoles), ctrl.setCatalogLink);
router.patch("/presentations/:code", verifyToken, requireRole(inventoryRoles), ctrl.setPresentationEquivalence);
router.post("/presentations/:code/pair-unit", verifyToken, requireRole(inventoryRoles), ctrl.pairUnitCode);
router.patch("/groups/:group", verifyToken, requireRole(inventoryRoles), ctrl.setGroupExcluded);

// Toma física (Finance & Business Operations). El acceso por rol se valida dentro del servicio
// (productInventoryCount.service.js > COUNTER_ROLES / REVIEWER_ROLES) porque cada acción pide un nivel distinto.
const count = require("./productInventoryCount.service");
const run = (fn) => async (req, res, next) => {
  try { res.json({ ok: true, data: await fn(req) }); } catch (error) { next(error); }
};
router.get("/count/access", verifyToken, run(async (req) => count.getAccess(req.user)));
router.get("/count/workspace", verifyToken, run((req) => count.getWorkspace(req.user)));
router.post("/count/lines", verifyToken, run((req) => count.addLine(req.user, req.body)));
router.patch("/count/lines/:id", verifyToken, run((req) => count.updateLine(req.user, req.params.id, req.body)));
router.delete("/count/lines/:id", verifyToken, run((req) => count.deleteLine(req.user, req.params.id)));
router.get("/count/sessions", verifyToken, run((req) => count.listCounts(req.user)));
router.post("/count/sessions", verifyToken, run((req) => count.openCount(req.user, req.body?.title)));
router.post("/count/sessions/:id/close", verifyToken, run((req) => count.closeCount(req.user, req.params.id)));
router.get("/count/sessions/:id/differences", verifyToken, run((req) => count.getDifferences(req.user, req.params.id)));
router.get("/count/sessions/:id/export", verifyToken, async (req, res, next) => {
  try {
    const { buffer, filename } = await count.exportDifferences(req.user, req.params.id);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (error) { next(error); }
});

module.exports = router;
