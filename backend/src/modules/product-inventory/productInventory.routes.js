const express = require("express");

const { verifyToken } = require("../../middlewares/auth");
const { requireRole } = require("../../middlewares/roles");
const ctrl = require("./productInventory.controller");

const router = express.Router();

// Decision de negocio: cargan y consultan Logistica y Operaciones (admin bypasea en requireRole).
const inventoryRoles = ["jefe_logistica", "logistica", "jefe_operaciones", "operaciones"];

router.use(verifyToken, requireRole(inventoryRoles));
router.get("/", ctrl.listCurrent);
router.get("/imports", ctrl.listImports);
router.get("/status", ctrl.getStatus);
router.get("/alerts", ctrl.getAlerts);
router.get("/planning", ctrl.getPlanning);
router.get("/export", ctrl.exportReport);
router.get("/by-catalog", ctrl.getStockByCatalog);
router.patch("/settings/:code", ctrl.setProductSettings);
router.patch("/links/:code", ctrl.setCatalogLink);
router.get("/groups", ctrl.listGroups);
router.patch("/groups/:group", ctrl.setGroupExcluded);
router.post("/imports/preview", ctrl.previewImport);
router.post("/imports", ctrl.confirmImport);

module.exports = router;
