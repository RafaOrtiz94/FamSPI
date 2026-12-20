const express = require("express");

const { verifyToken } = require("../../middlewares/auth");
const { requireRole } = require("../../middlewares/roles");
const ctrl = require("./consumableFiles.controller");

const router = express.Router();
// Precios y valores solo para operaciones, gerencia y backoffice_comercial: se quitan de toda respuesta al resto.
router.use(require("./consumableFlow.service").hideMoneyMiddleware);

// Dueno del expediente: comercial/asesor no pueden ver ni tocar expedientes de otro asesor.
// verifyToken corre aqui porque router.param se ejecuta antes que los middlewares de la ruta.
const { assertOwnFileAccess } = require("./consumableFiles.service");
for (const param of ["id", "sectionId", "lineId", "orderId"]) {
  router.param(param, (req, res, next, value) => {
    const check = () => assertOwnFileAccess(req.user, param, value).then(() => next(), next);
    return req.user ? check() : verifyToken(req, res, (err) => (err ? next(err) : check()));
  });
}

const viewerRoles = [
  "comercial",
  "asesor_comercial",
  "analista_comercial",
  "acp_comercial",
  "backoffice",
  "backoffice_comercial",
  "jefe_comercial",
  "jefe_operaciones",
  "operaciones",
  "jefe_financiero",
  "jefe_logistica",
  "logistica",
  "gerencia",
  "gerencia_general",
];

// backoffice_comercial factura en el ERP: ve pedidos, precios y stock, no edita (nov-2026).
const editRoles = [
  "comercial",
  "asesor_comercial",
  "analista_comercial",
  "acp_comercial",
  "backoffice",
];
// jefe_comercial y gerencia: solo consulta (decision 2026-11-25).

// jefe_comercial que atiende clientes propios: pide y solicita cancelacion solo en SUS expedientes
// (creador o asesor); el servicio lo valida. En el resto sigue solo consultando.
const orderRoles = [...editRoles, "jefe_comercial"];

const reviewRoles = ["jefe_operaciones"];
// Egreso + factura: backoffice_comercial. Despacho fisico: jefe_logistica.
const egresoRoles = ["backoffice_comercial"];
const dispatchRoles = ["jefe_logistica"];

router.get("/by-purchase", verifyToken, requireRole(viewerRoles), ctrl.getByPurchase);
router.get("/overview", verifyToken, requireRole(viewerRoles), ctrl.getOverview);
// Egresos de Silver y su cotejo con los pedidos (ADR-005, fase 1: solo consulta).
router.get("/erp-dispatches", verifyToken, requireRole(["backoffice_comercial", "jefe_operaciones", "operaciones", "gerencia"]), ctrl.listErpDispatches);
router.post("/erp-dispatches/:docId/link", verifyToken, requireRole(egresoRoles), ctrl.linkErpDispatch);
router.post("/erp-dispatches/:docId/unlink", verifyToken, requireRole(egresoRoles), ctrl.unlinkErpDispatch);
router.post("/erp-dispatches/:docId/ignore", verifyToken, requireRole(egresoRoles), ctrl.ignoreErpDispatch);
router.post("/erp-dispatches/:docId/resolve-annulment", verifyToken, requireRole(egresoRoles), ctrl.resolveErpAnnulment);
router.get("/erp-dispatches/reconciliation", verifyToken, requireRole(["backoffice_comercial", "jefe_operaciones", "operaciones", "gerencia"]), ctrl.getErpReconciliation);
// Valores y precios: solo operaciones y gerencia.
router.get("/kpis", verifyToken, requireRole(viewerRoles), ctrl.getKpis);
router.get("/supply/shortages", verifyToken, requireRole(["jefe_operaciones", "operaciones", "backoffice_comercial", "gerencia", "gerencia_general"]), ctrl.listShortages);
router.put("/supply/eta/:rootId", verifyToken, requireRole(["jefe_operaciones"]), ctrl.setSupplyEta);
router.get("/reports/lead-times", verifyToken, requireRole(["jefe_operaciones", "gerencia", "gerencia_general"]), ctrl.getLeadTimes);
router.get("/economics", verifyToken, requireRole(["jefe_operaciones", "operaciones", "jefe_financiero", "gerencia", "gerencia_general"]), ctrl.getEconomics);
router.get("/catalog/search", verifyToken, requireRole(viewerRoles), ctrl.searchCatalog);
router.get("/catalog/families", verifyToken, requireRole(viewerRoles), ctrl.listFamilies);
router.get("/catalog/:catalogId/versions", verifyToken, requireRole(viewerRoles), ctrl.listVersions);
router.post("/catalog/:catalogId/versions", verifyToken, requireRole(["jefe_operaciones"]), ctrl.createVersion);
router.patch("/catalog/:catalogId/versions/:versionId/retire", verifyToken, requireRole(["jefe_operaciones"]), ctrl.retireVersion);
router.post("/catalog/standalone-preview", verifyToken, requireRole(viewerRoles), ctrl.previewStandaloneCatalog);
router.post("/standalone", verifyToken, requireRole(["comercial"]), ctrl.createStandalone);
router.post("/standalone/parse-preview", verifyToken, requireRole(["comercial"]), ctrl.previewStandaloneBusinessCase);
router.post("/standalone/request-client-assignment", verifyToken, requireRole(["comercial"]), ctrl.requestClientAssignment);
router.post("/:id/standalone-documents", verifyToken, requireRole(editRoles), ctrl.uploadStandaloneDocument);
router.post("/:id/standalone-business-case", verifyToken, requireRole(editRoles), ctrl.importStandaloneBusinessCase);
router.post("/from-purchase", verifyToken, requireRole(editRoles), ctrl.createFromPurchase);
// Trazabilidad (consumableTrace.service): lote -> despachos, historial y plazo del contrato.
router.get("/dispatches/by-lot", verifyToken, requireRole(["jefe_operaciones", "operaciones", "jefe_financiero", "jefe_logistica", "logistica", "jefe_comercial", "gerencia", "gerencia_general"]), ctrl.searchByLot);
router.post("/dispatches/:batchId/ship", verifyToken, requireRole(dispatchRoles), ctrl.shipDispatch);
router.post("/dispatches/:batchId/return", verifyToken, requireRole(dispatchRoles), ctrl.returnDispatch);
router.post("/dispatches/:batchId/invoice", verifyToken, requireRole(["backoffice_comercial"]), ctrl.invoiceDispatch);
router.post("/dispatches/:batchId/receipt/resolve", verifyToken, requireRole(["jefe_logistica"]), ctrl.resolveReceipt);
router.post("/dispatches/:batchId/receipt", verifyToken, requireRole(["jefe_logistica", "logistica", "jefe_operaciones", "operaciones"]), ctrl.ensureReceipt);
router.get("/:id/stock-status", verifyToken, requireRole(viewerRoles), ctrl.getStockStatus);
router.post("/:id/swaps/preview", verifyToken, requireRole(editRoles), ctrl.previewSwap);
router.get("/:id/timeline", verifyToken, requireRole(viewerRoles), ctrl.getTimeline);
router.put("/:id/contract-term", verifyToken, requireRole([...editRoles, "jefe_operaciones"]), ctrl.setContractTerm);
router.get("/:id/export", verifyToken, requireRole(viewerRoles), ctrl.exportXlsx);
router.get("/:id", verifyToken, requireRole(viewerRoles), ctrl.getOne);
router.patch("/:id", verifyToken, requireRole(editRoles), ctrl.updateHeader);
router.post("/:id/sections", verifyToken, requireRole(editRoles), ctrl.createSection);
router.post("/sections/:sectionId/import-business-case", verifyToken, requireRole(editRoles), ctrl.importBusinessCase);
router.post("/sections/:sectionId/lines", verifyToken, requireRole(editRoles), ctrl.addLine);
router.patch("/lines/:lineId/price", verifyToken, requireRole(reviewRoles), ctrl.setLinePrice);
router.patch("/lines/:lineId/catalog-link", verifyToken, requireRole(reviewRoles), ctrl.linkLineToCatalog);
router.post("/:id/prices/from-business-case", verifyToken, requireRole(reviewRoles), ctrl.applyBusinessCasePrices);
router.post("/:id/prices/from-file", verifyToken, requireRole(reviewRoles), ctrl.importPriceList);
router.patch("/lines/:lineId", verifyToken, requireRole(editRoles), ctrl.updateLine);
router.delete("/lines/:lineId", verifyToken, requireRole(editRoles), ctrl.deleteLine);
router.post("/sections/:sectionId/import-equipment", verifyToken, requireRole(editRoles), ctrl.importEquipment);
router.post("/:id/register", verifyToken, requireRole(editRoles), ctrl.registerFile);
router.post("/:id/cancel", verifyToken, requireRole(viewerRoles), ctrl.cancelFile);
router.post("/:id/orders", verifyToken, requireRole(orderRoles), ctrl.createOrder);
router.post("/orders/:orderId/review-extra", verifyToken, requireRole(reviewRoles), ctrl.reviewExtra);
// Canjes: comercial solicita, jefe_operaciones aprueba.
router.get("/:id/swaps", verifyToken, requireRole(viewerRoles), ctrl.listSwaps);
router.get("/:id/swaps/suggest", verifyToken, requireRole(editRoles), ctrl.suggestSwap);
router.post("/:id/swaps", verifyToken, requireRole(editRoles), ctrl.createSwap);
router.post("/swaps/:swapId/review", verifyToken, requireRole(reviewRoles), ctrl.reviewSwap);
router.get("/orders/:orderId/egreso-check", verifyToken, requireRole(egresoRoles), ctrl.getEgresoInventoryCheck);
router.post("/orders/:orderId/dispatch", verifyToken, requireRole(egresoRoles), ctrl.dispatchOrder);
router.post("/orders/:orderId/cancel-request", verifyToken, requireRole(orderRoles), ctrl.requestOrderCancellation);
router.post("/orders/:orderId/review-cancellation", verifyToken, requireRole(reviewRoles), ctrl.reviewOrderCancellation);
router.post("/orders/:orderId/cancel", verifyToken, requireRole(viewerRoles), ctrl.cancelOrder);

module.exports = router;
