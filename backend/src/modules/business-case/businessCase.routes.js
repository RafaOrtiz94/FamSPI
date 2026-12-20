const express = require("express");
const multer = require("multer");
const { verifyToken } = require("../../middlewares/auth");
const { requireRole, collectUserRoles } = require("../../middlewares/roles");
const {
  validateDeterminationEquipment,
  validateEquipmentCapacity,
} = require("../../middlewares/businessCaseValidation");
const ctrl = require("./businessCase.controller");
const { actAsBackofficeComercialOnPrivateBc } = require("./backofficeActingRole");
const equipmentCatalogCtrl = require("./equipmentCatalog.controller");
const determinationsCatalogCtrl = require("./determinationsCatalog.controller");
const calculationTemplatesCtrl = require("./calculationTemplates.controller");
const observabilityService = require("./businessCaseObservability.service");
const sheetGenerationCtrl = require("./businessCaseSheetGeneration.controller");
const matrixCalculationCtrl = require("./matrixBusinessCaseCalculation.controller");
const pricingLabCtrl = require("./businessCasePricingLab.controller");
const priceSuggestionsCtrl = require("./priceSuggestions.controller");

// BC-01: Roles que pueden VER y participar en el BC (todos los involucrados)
// BC-02/BC-10: analista_comercial = asesor_comercial = comercial / jefe_ti agregado
// BUG-06: operaciones (base) agregado — necesita acceder a dispatch_workspace en BC
const businessCaseRoles = [
  "comercial",
  "asesor_comercial",
  "analista_comercial",   // BC-02: mismo nivel que comercial
  "acp_comercial",
  "backoffice",
  "backoffice_comercial",
  "jefe_comercial",
  "jefe_operaciones",
  "operaciones",          // BUG-06: necesita editar dispatch_workspace en BC
  "jefe_tecnico",
  "jefe_servicio",        // reemplaza a jefe_tecnico
  "ing_servicio",         // reemplaza a tecnico — acceso de visualización en BC
  "esp_app",              // solo visualización en BC
  "jefe_financiero",      // BC-02: ve el BC desde BORRADOR
  "jefe_ti",              // BC-10: puede ver y agregar ítems al carrito
  "jefe_logistica",       // edita la lista de inversiones en paralelo (sin carrito)
  "gerencia",
  "gerencia_general",
];
// Lista de inversiones (sin carrito): todos los participantes del BC pueden
// verla; solo acp_comercial/jefe_comercial/jefe_operaciones/
// jefe_servicio/jefe_logistica pueden editarla en paralelo — el controller
// valida ese gate (INVESTMENT_EDIT_ROLES) ademas del documento estadistico.
const investmentRoles = businessCaseRoles;
// BC-12: Solo jefe_operaciones y jefe_financiero GUARDAN valores
// jefe_comercial y gerencia solo VER — la separación GET/POST se hace aquí
const investmentValuesRoles = [
  "jefe_operaciones",
  "jefe_de_operaciones",
  "jefe_financiero",
  "jefe_ti",              // acceso a precios financieros y operativos (ambas clases)
  "gerencia",
  "gerencia_general",
  "jefe_comercial",       // BC-12: puede VER valores (no guardar — validar en servicio)
];
const adminRoles = ["admin", "gerencia", "jefe_tecnico", "jefe_servicio"];
const determinationsCatalogWriteRoles = [
  "admin",
  "gerencia",
  "jefe_tecnico",
  "jefe_servicio",
  "comercial",
  "acp_comercial",
];

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

// Audit middleware factory for sensitive section access (REQ-BC-12)
const auditAccessService = require('./businessCaseSectionAccessAudit.service');
const auditSection = (section, accessType = 'read') => (req, _res, next) => {
  const businessCaseId = req.params.id;
  const userId = req.user?.id;
  if (businessCaseId && userId) {
    auditAccessService.logAccess({
      businessCaseId,
      userId,
      userRole: req.user?.role,
      section,
      accessType,
      ipAddress: req.ip,
      userAgent: req.headers?.['user-agent']
    });
  }
  next();
};

// Este laboratorio no hereda el bypass global de SUPER_ROLES de requireRole:
// mientras este en construccion debe permanecer exclusivo del rol TI validado.
const requirePricingLabTi = (req, res, next) => {
  const roles = collectUserRoles(req.user);
  if (roles.has("jefe_ti") || roles.has("jefe_de_ti")) return next();
  return res.status(403).json({
    ok: false,
    code: "BC_PRICING_LAB_TI_ONLY",
    message: "El laboratorio de precios esta disponible solo para Jefe TI durante su construccion.",
  });
};

router.use((req, res, next) => {
  const startedAt = Date.now();
  res.on("finish", () => {
    observabilityService.recordApiCall({
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAt,
    });
  });
  next();
});

router.post(
  "/observability/frontend-events",
  verifyToken,
  requireRole(businessCaseRoles),
  ctrl.ingestFrontendObservabilityEvents,
);
router.get(
  "/observability/metrics",
  verifyToken,
  requireRole(["admin", "administrador", "gerencia", "jefe_comercial", "jefe_tecnico", "gerencia_general"]),
  ctrl.getObservabilityMetrics,
);
router.get(
  "/observability/dashboard",
  verifyToken,
  requireRole(["admin", "administrador", "gerencia", "gerencia_general", "jefe_comercial", "jefe_tecnico", "jefe_operaciones"]),
  ctrl.getObservabilityDashboard,
);

router.get(
  "/feature-flags/autosave",
  verifyToken,
  requireRole(businessCaseRoles),
  ctrl.getAutosaveFeatureFlags,
);
router.put(
  "/feature-flags/autosave",
  verifyToken,
  requireRole(["admin", "administrador", "gerencia", "gerencia_general", "jefe_comercial", "jefe_tecnico", "jefe_operaciones"]),
  ctrl.upsertAutosaveFeatureFlags,
);

router.get(
  "/matrix-calculations/catalog",
  verifyToken,
  requirePricingLabTi,
  matrixCalculationCtrl.getCatalog,
);
router.post(
  "/matrix-calculations/preview",
  verifyToken,
  requirePricingLabTi,
  matrixCalculationCtrl.preview,
);

// Laboratorio paralelo en construccion. Solo TI puede verlo o disparar una
// lectura del Sheet en memoria; no persiste consumos ni precios de oferta.
router.get(
  "/:id/pricing-lab/preview",
  verifyToken,
  requirePricingLabTi,
  auditSection("pricing_lab", "read"),
  pricingLabCtrl.preview,
);
router.post(
  "/:id/pricing-lab/preview",
  verifyToken,
  requirePricingLabTi,
  auditSection("pricing_lab", "write"),
  pricingLabCtrl.preview,
);
// Casos validados del motor de reglas: miden su exactitud y alimentan el ajuste aprendido.
// No tocan la oferta ni el consumo del Business Case.
router.put(
  "/:id/pricing-lab/rule-validations",
  verifyToken,
  requirePricingLabTi,
  auditSection("pricing_lab", "write"),
  pricingLabCtrl.saveRuleValidation,
);
// Simulacion de escenarios (minimo 5000) con el perfil del cliente; compara con clientes parecidos.
router.get(
  "/:id/pricing-lab/simulations",
  verifyToken,
  requirePricingLabTi,
  auditSection("pricing_lab", "read"),
  pricingLabCtrl.getSimulation,
);
router.post(
  "/:id/pricing-lab/simulations",
  verifyToken,
  requirePricingLabTi,
  auditSection("pricing_lab", "write"),
  pricingLabCtrl.runSimulation,
);
router.delete(
  "/:id/pricing-lab/rule-validations",
  verifyToken,
  requirePricingLabTi,
  auditSection("pricing_lab", "write"),
  pricingLabCtrl.deleteRuleValidation,
);

// Vista de solo-lectura para jefe_calidad y lorena.loaiza@fam-project.com --
// requireRole ya mira extra_roles (ver middlewares/roles.js), asi que
// lorena.loaiza recibe acceso via extra_roles=["bc_quality_summary"] (ver
// migrations/276_users_extra_roles.sql) sin tocar businessCaseRoles, que da
// acceso de edicion al workspace completo -- mucho mas de lo pedido ("solo
// podran ver el resumen").
router.get("/quality-summary", verifyToken, requireRole(["jefe_calidad", "bc_quality_summary"]), ctrl.getQualitySummaryList);
router.get("/:id/quality-summary/items", verifyToken, requireRole(["jefe_calidad", "bc_quality_summary"]), ctrl.getQualitySummaryItems);
router.get("/:id/quality-summary/export", verifyToken, requireRole(["jefe_calidad", "bc_quality_summary"]), ctrl.exportQualitySummary);
// Matriz historica de inversiones adicionales (precios + cotizaciones de BCs
// anteriores) para reutilizar en BCs nuevos. Solo roles de valores: el
// cotizador asignado no ve precios de otros BCs.
router.get("/investments/price-history", verifyToken, requireRole(investmentValuesRoles), ctrl.getInvestmentPriceHistory);

router.get("/", verifyToken, requireRole(businessCaseRoles), ctrl.list);
// BC-01: BC puede ser creado por comercial, asesor_comercial, analista_comercial,
//        acp_comercial, jefe_comercial, backoffice y backoffice_comercial
router.post("/", verifyToken, requireRole([
  "comercial",
  "asesor_comercial",
  "analista_comercial",
  "acp_comercial",
  "jefe_comercial",
  "backoffice",
  "backoffice_comercial",
]), ctrl.create);
router.get("/:id", verifyToken, requireRole(businessCaseRoles), ctrl.getById);
router.put("/:id", verifyToken, requireRole(businessCaseRoles), ctrl.update);
router.delete("/:id", verifyToken, requireRole(["gerencia", "admin"]), ctrl.remove);

router.post("/:id/equipment", verifyToken, requireRole(businessCaseRoles), ctrl.selectEquipment);
router.get("/:id/determinations", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), ctrl.getDeterminations);
router.get("/:id/determinations/stat-document", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), ctrl.getDeterminationsGateInfo);
// Prediccion del motor (calibradores, controles, materiales): todos la ven; Jefe de Servicio la valida.
// Motor de precios: sugerencia por producto vs ultima oferta aceptada/enviada.
// Valida jefe_comercial (aceptar o cambiar con motivo; historico en bc_price_validations).
const PRICE_SUGGESTION_VIEW_ROLES = ["jefe_comercial", "gerencia", "gerencia_general", "jefe_ti", "jefe_de_ti"];
router.get("/:id/pricing/suggestions", verifyToken, requireRole(PRICE_SUGGESTION_VIEW_ROLES), priceSuggestionsCtrl.getSuggestions);
router.put(
  "/:id/pricing/suggestions",
  verifyToken,
  requireRole(["jefe_comercial"]),
  priceSuggestionsCtrl.validateSuggestions,
);

router.get("/:id/determinations/predictions", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), pricingLabCtrl.getDeterminationPredictions);
router.put(
  "/:id/determinations/predictions",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["jefe_servicio", "jefe_ti", "jefe_de_ti"]),
  auditSection("determinations", "write"),
  pricingLabCtrl.validateDeterminationPredictions,
);
router.post(
  "/:id/determinations/predictions/fill-sheet",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["jefe_servicio", "jefe_ti", "jefe_de_ti"]),
  auditSection("determinations", "write"),
  pricingLabCtrl.fillDeterminationPredictions,
);
// Entregas reales del proceso anterior del cliente (verdad del motor): todos las ven; Jefe de Servicio y TI las cargan.
router.get("/:id/determinations/delivery-history", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), pricingLabCtrl.getDeliveryHistory);
router.post(
  "/:id/determinations/delivery-history",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["jefe_servicio", "jefe_ti", "jefe_de_ti"]),
  upload.single("file"),
  auditSection("determinations", "write"),
  pricingLabCtrl.uploadDeliveryHistory,
);
// Estadisticas del laboratorio para el motor: todos las ven; Jefe de Servicio las llena.
router.get("/:id/determinations/lab-statistics", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), pricingLabCtrl.getLabStatistics);
router.put(
  "/:id/determinations/lab-statistics",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["jefe_servicio", "jefe_ti", "jefe_de_ti"]),
  auditSection("determinations", "write"),
  pricingLabCtrl.saveLabStatistics,
);
router.post("/:id/determinations/lock-subsection", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), ctrl.lockDeterminationsSubsection);
router.post("/:id/determinations/lock-all-technical-subsections", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), ctrl.lockAllDeterminationsTechnicalSubsections);
router.post("/:id/determinations/request-unlock-subsection", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), ctrl.requestDeterminationsSubsectionUnlock);
router.post("/:id/determinations/resolve-unlock-subsection", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(["jefe_comercial"]), ctrl.resolveDeterminationsSubsectionUnlock);
router.post("/:id/determinations/reopen-commercial", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(["jefe_comercial"]), ctrl.reopenDeterminationsCommercial);
router.post("/:id/determinations/renew-commercial-window", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(["jefe_comercial"]), ctrl.renewDeterminationsCommercialWindow);
router.post(
  "/:id/determinations/parse-quantities-file",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["backoffice_comercial", "jefe_comercial"]),
  upload.single("file"),
  ctrl.parseDeterminationsQuantitiesFile,
);
router.post(
  "/:id/determinations/stat-document",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(businessCaseRoles),
  upload.single("file"),
  ctrl.uploadDeterminationsStatDocument,
);
router.post(
  "/:id/determinations/inspection-request",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(businessCaseRoles),
  ctrl.requestEnvironmentInspection,
);
router.post(
  "/:id/inspection-request/review",
  verifyToken,
  requireRole(businessCaseRoles),
  ctrl.reviewEnvironmentInspectionRequest,
);
router.post(
  "/:id/inspection-request/result",
  verifyToken,
  // + tecnicos: el controller solo deja registrar al tecnico asignado (o a jefatura de servicio).
  requireRole([...businessCaseRoles, "tecnico", "ing_servicio"]),
  upload.single("file"),
  ctrl.registerEnvironmentInspectionResult,
);
router.post(
  "/:id/inspection-request/signed",
  verifyToken,
  requireRole([...businessCaseRoles, "tecnico", "ing_servicio"]),
  upload.single("file"),
  ctrl.uploadEnvironmentInspectionSignedReport,
);
router.post(
  "/:id/determinations",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(businessCaseRoles),
  validateDeterminationEquipment,
  validateEquipmentCapacity,
  ctrl.addDetermination,
);
router.put(
  "/:id/determinations/:detId",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(businessCaseRoles),
  validateDeterminationEquipment,
  validateEquipmentCapacity,
  ctrl.updateDetermination,
);
router.delete(
  "/:id/determinations/:detId",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(businessCaseRoles),
  ctrl.removeDetermination,
);

router.get("/:id/calculations", verifyToken, requireRole(businessCaseRoles), ctrl.getCalculations);
router.post("/:id/recalculate", verifyToken, requireRole(businessCaseRoles), ctrl.recalculate);
router.get("/:id/export/pdf", verifyToken, requireRole(businessCaseRoles), ctrl.exportPdf);
router.get("/:id/export/excel", verifyToken, requireRole(businessCaseRoles), ctrl.exportExcel);
// BC-07: Viabilidad — acp_comercial, jefe_comercial y gerencia (ambos niveles = mismo rol)
router.post(
  "/:id/feasibility-decision",
  verifyToken,
  requireRole(["acp_comercial", "jefe_comercial", "gerencia", "gerencia_general"]),
  ctrl.submitFeasibilityDecision,
);
router.put("/:id/economic-data", verifyToken, requireRole(businessCaseRoles), ctrl.updateEconomicData);
router.get("/:id/sheets/preview", verifyToken, requireRole(businessCaseRoles), sheetGenerationCtrl.getSheetGenerationPreview);
router.post("/:id/sheets/generate", verifyToken, requireRole(businessCaseRoles), sheetGenerationCtrl.enqueueSheetGeneration);
router.get("/:id/sheets/fallback-excel", verifyToken, requireRole(businessCaseRoles), sheetGenerationCtrl.downloadFallbackExcel);
router.get("/:id/sheets/document-versions", verifyToken, requireRole(businessCaseRoles), sheetGenerationCtrl.getDocumentVersionHistory);
router.get("/:id/sheets/jobs/latest", verifyToken, requireRole(businessCaseRoles), sheetGenerationCtrl.getLatestSheetGenerationJobStatus);
router.get("/:id/sheets/jobs/:jobId", verifyToken, requireRole(businessCaseRoles), sheetGenerationCtrl.getSheetGenerationJobStatus);
router.get("/sheets/metrics", verifyToken, requireRole(adminRoles), sheetGenerationCtrl.getSheetGenerationMetrics);
router.post("/sheets/sync-investments", verifyToken, requireRole(adminRoles), sheetGenerationCtrl.syncInvestmentValuesBackfill);
router.post("/sheets/sync-general-data", verifyToken, requireRole(adminRoles), sheetGenerationCtrl.syncGeneralDataBackfill);
router.post("/sheets/clear-template-cache", verifyToken, requireRole(adminRoles), ctrl.clearSheetTemplateCache);

// UI Guidance routes (Workspace)
router.get("/:id/ui-guidance", verifyToken, requireRole(businessCaseRoles), ctrl.getUIGuidance);
router.get(
  "/:id/offer-workspace",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["comercial", "asesor_comercial", "analista_comercial", "acp_comercial", "jefe_comercial", "backoffice_comercial"]),
  ctrl.getOfferWorkspace,
);
router.post(
  "/:id/offer-workspace/draft",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["acp_comercial", "jefe_comercial", "backoffice_comercial"]),
  ctrl.createOfferDraft,
);
router.post(
  "/:id/offer-workspace/:offerId/publish",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["acp_comercial", "jefe_comercial", "backoffice_comercial"]),
  upload.single("file"),
  ctrl.publishOfferVersion,
);
router.post(
  "/:id/offer-workspace/:offerId/send-signed",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["acp_comercial", "jefe_comercial", "backoffice_comercial"]),
  upload.single("file"),
  ctrl.sendSignedOfferVersion,
);
router.post(
  "/:id/offer-workspace/:offerId/regenerate",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["acp_comercial", "jefe_comercial", "backoffice_comercial"]),
  ctrl.regenerateOfferVersion,
);
router.post(
  "/:id/offer-workspace/:offerId/sync-pricing",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["acp_comercial", "jefe_comercial", "backoffice_comercial"]),
  ctrl.syncOfferPricingAndPdf,
);
router.post(
  "/:id/offer-workspace/:offerId/decision",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["comercial", "asesor_comercial", "analista_comercial"]),
  upload.single("file"),
  ctrl.decideOfferVersion,
);
router.post(
  "/:id/offer-workspace/:offerId/request-update",
  verifyToken, actAsBackofficeComercialOnPrivateBc,
  requireRole(["comercial", "asesor_comercial", "analista_comercial"]),
  ctrl.requestOfferUpdate,
);
router.get("/:id/ownership", verifyToken, requireRole(businessCaseRoles), ctrl.getDataOwnership);
router.post("/:id/ownership/complete", verifyToken, requireRole(businessCaseRoles), ctrl.recordSectionCompletion);
// BC-20: Bloqueo/desbloqueo de secciones — solo acp_comercial, jefe_comercial (públicas) y backoffice (privadas)
router.post("/:id/sections/:section/lock", verifyToken, requireRole(["acp_comercial", "backoffice", "backoffice_comercial", "jefe_comercial"]), ctrl.lockSection);
router.post("/:id/sections/:section/unlock", verifyToken, requireRole(["acp_comercial", "backoffice", "backoffice_comercial", "jefe_comercial"]), ctrl.unlockSection);
router.post("/:id/preflow/reopen-request", verifyToken, requireRole(businessCaseRoles), ctrl.requestPreflowReopen);
router.post(
  "/:id/preflow/reopen-decision",
  verifyToken,
  requireRole(["jefe_comercial", "gerencia", "gerencia_general"]),
  ctrl.resolvePreflowReopen,
);
// BC-16: Apelación de factibilidad rechazada — comercial* solicita revisión; jefe_comercial/gerencia resuelve
router.post(
  "/:id/feasibility/appeal",
  verifyToken,
  requireRole(["comercial", "asesor_comercial", "analista_comercial"]),
  ctrl.requestFeasibilityAppeal,
);
router.post(
  "/:id/feasibility/appeal/resolve",
  verifyToken,
  requireRole(["jefe_comercial", "gerencia", "gerencia_general"]),
  ctrl.resolveFeasibilityAppeal,
);
// Cambio de factibilidad por negociacion: solo jefe_comercial, una sola vez
router.post(
  "/:id/feasibility/negotiation-change",
  verifyToken,
  requireRole(["jefe_comercial"]),
  ctrl.changeFeasibilityByNegotiation,
);

// Investment routes (audited — REQ-BC-12)
router.get("/:id/investments", verifyToken, requireRole(businessCaseRoles), auditSection('investments', 'read'), ctrl.getInvestments);
router.post("/:id/investments", verifyToken, requireRole(businessCaseRoles), auditSection('investments', 'write'), ctrl.addInvestment);
router.put("/:id/investments/:invId", verifyToken, requireRole(businessCaseRoles), auditSection('investments', 'write'), ctrl.updateInvestment);
router.delete("/:id/investments/:invId", verifyToken, requireRole(businessCaseRoles), auditSection('investments', 'write'), ctrl.deleteInvestment);
router.get("/:id/investments/catalog", verifyToken, requireRole(investmentRoles), ctrl.getInvestmentCatalog);
router.post("/:id/investments/catalog", verifyToken, requireRole(investmentRoles), ctrl.createInvestmentCatalogItem);
router.post("/:id/investments/selections", verifyToken, requireRole(investmentRoles), ctrl.saveInvestmentSelection);
router.post(
  "/:id/investments/close-without-items",
  verifyToken,
  requireRole([...new Set([...investmentRoles, ...investmentValuesRoles])]),
  ctrl.closeInvestmentsWithoutAdditionalItems,
);
router.post(
  "/:id/investments/reopen-extraordinary",
  verifyToken,
  requireRole([...new Set([...investmentRoles, ...investmentValuesRoles, "gerencia", "gerencia_general"])]),
  ctrl.reopenExtraordinaryInvestments,
);
// Vincular activos TI concretos (por serie) a una linea de inversion -- solo jefe_ti
// reserva/libera; cualquiera con acceso a inversiones puede ver que esta reservado.
router.get(
  "/:id/investments/catalog/:catalogId/ti-asset-search",
  verifyToken,
  requireRole(["jefe_ti"]),
  ctrl.searchReservableTiAssets,
);
router.get(
  "/:id/investments/catalog/:catalogId/ti-asset-reservations",
  verifyToken,
  requireRole(investmentRoles),
  ctrl.getTiAssetReservations,
);
// Todas las reservas del BC de una vez -- la usan tanto la lista de inversiones
// como precios/cotizacion (para saber si un item ya esta cubierto con inventario TI).
router.get(
  "/:id/investments/ti-asset-reservations",
  verifyToken,
  requireRole([...new Set([...investmentRoles, ...investmentValuesRoles])]),
  ctrl.getAllTiAssetReservations,
);
router.post(
  "/:id/investments/catalog/:catalogId/ti-asset-reservations",
  verifyToken,
  requireRole(["jefe_ti"]),
  ctrl.reserveTiAsset,
);
router.delete(
  "/:id/investments/catalog/:catalogId/ti-asset-reservations/:reservationId",
  verifyToken,
  requireRole(["jefe_ti"]),
  ctrl.releaseTiAssetReservation,
);
// Los responsables de una cotización pueden consultar/guardar exclusivamente
// los ítems que les fueron asignados. El controller valida ese alcance por BC.
router.get("/:id/investments/values", verifyToken, ctrl.getInvestmentValues);
router.post("/:id/investments/values", verifyToken, ctrl.saveInvestmentValues);
router.post("/:id/investments/values/sync-sheet", verifyToken, ctrl.syncInvestmentValuesSheet);
// Cotizaciones por item (archivo): cotizador asignado o roles de valores; el controller valida.
router.post("/:id/investments/values/:catalogId/quotation-files", verifyToken, upload.single("file"), ctrl.uploadInvestmentQuotationFile);
router.delete("/:id/investments/values/quotation-files/:fileId", verifyToken, ctrl.removeInvestmentQuotationFile);
// Vincula una cotizacion de un BC anterior (desde el historico) al item de este BC.
router.post("/:id/investments/values/:catalogId/quotation-files/reuse", verifyToken, requireRole(investmentValuesRoles), ctrl.reuseInvestmentQuotationFile);
router.get("/:id/investments/values/assignees", verifyToken, requireRole(investmentValuesRoles), ctrl.getInvestmentQuotationAssignees);
router.post("/:id/investments/values/assignment", verifyToken, requireRole(investmentValuesRoles), ctrl.assignInvestmentQuotation);
router.post("/:id/investments/values/request-quotation", verifyToken, requireRole(investmentValuesRoles), ctrl.requestInvestmentQuotation);
router.get("/:id/consumption-items", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), ctrl.getConsumptionItems);
router.put("/:id/consumption-items", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), ctrl.saveConsumptionItems);
router.patch("/:id/consumption-items/:itemKey", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), ctrl.patchConsumptionItem);
router.post("/:id/consumption-items/sync-from-sheet", verifyToken, actAsBackofficeComercialOnPrivateBc, requireRole(businessCaseRoles), ctrl.syncConsumptionFromSheet);
router.get("/:id/dispatch-workspace", verifyToken, requireRole(businessCaseRoles), ctrl.getDispatchWorkspace);
router.put(
  "/:id/dispatch-workspace/commercial-plan",
  verifyToken,
  // BUG-07: acp_comercial también edita el plan comercial de dispatch
  requireRole(["acp_comercial", "jefe_comercial", "gerencia", "gerencia_general"]),
  ctrl.saveCommercialDispatchPlan,
);
router.put(
  "/:id/dispatch-workspace/operations-control",
  verifyToken,
  // BUG-07: acp_comercial, jefe_comercial y operaciones (base) también guardan control operativo
  requireRole(["acp_comercial", "jefe_comercial", "jefe_operaciones", "operaciones", "gerencia", "gerencia_general"]),
  ctrl.saveOperationsDispatchControl,
);

// Manual BC Form routes
router.get("/:id/complete", verifyToken, requireRole(businessCaseRoles), ctrl.getComplete);
router.post("/:id/lab-environment", verifyToken, requireRole(businessCaseRoles), ctrl.saveLabEnvironment);
router.get("/:id/lab-environment", verifyToken, requireRole(businessCaseRoles), ctrl.getLabEnvironment);
router.get("/:id/lab-environment/product-parameters", verifyToken, requireRole(businessCaseRoles), ctrl.getLabProductParameters);
router.put("/:id/lab-environment/product-parameters", verifyToken, requireRole(businessCaseRoles), ctrl.saveLabProductParameters);
router.post("/:id/equipment-details-v2", verifyToken, requireRole(businessCaseRoles), ctrl.saveEquipmentDetailsV2);
router.post("/:id/lis-integration", verifyToken, requireRole(businessCaseRoles), ctrl.saveLisIntegration);
router.get("/:id/lis-integration", verifyToken, requireRole(businessCaseRoles), ctrl.getLisIntegration);
router.post("/:id/lis-integration/equipment-interfaces", verifyToken, requireRole(businessCaseRoles), ctrl.addLisEquipmentInterface);
router.get("/:id/lis-integration/equipment-interfaces", verifyToken, requireRole(businessCaseRoles), ctrl.getLisEquipmentInterfaces);
router.post("/:id/requirements", verifyToken, requireRole(businessCaseRoles), ctrl.saveRequirements);
router.get("/:id/requirements", verifyToken, requireRole(businessCaseRoles), ctrl.getRequirements);
router.post("/:id/deliveries", verifyToken, requireRole(businessCaseRoles), ctrl.saveDeliveries);
router.get("/:id/deliveries", verifyToken, requireRole(businessCaseRoles), ctrl.getDeliveries);

  // Eliminado (verificado muerto): 9 rutas /orchestrator/* que llamaban a
  // BusinessCaseOrchestrator.service.js, un flujo BC completo alternativo
  // construido sobre el esquema legacy bc_master (migracion 022). 0 de 10
  // endpoints orchestrator tenian caller real en el frontend; bc_master solo
  // conserva 6 filas historicas y las tablas satelite (bc_operational_data,
  // bc_lis_data, bc_validations) estaban vacias. Ver git history si se
  // necesita recuperar.
  // emergency-transition SI se mantiene: no es del orquestador, llama a
  // BusinessCaseStateMachine.emergencyTransition (el state machine moderno
  // real), solo compartia el prefijo de URL por convencion.
  // BC-15: gerencia y gerencia_general son el mismo nivel — ambos pueden hacer emergency-transition
  router.post("/:id/orchestrator/emergency-transition", verifyToken, requireRole(["gerencia", "gerencia_general"]), ctrl.emergencyTransition);
  router.get("/:id/state-history", verifyToken, requireRole(businessCaseRoles), ctrl.getStateHistory);
  router.get("/:id/section-access-log", verifyToken, requireRole(["admin", "gerencia", "gerencia_general", "jefe_comercial"]), ctrl.getSectionAccessLog);
  router.get("/:id/section-completeness", verifyToken, requireRole(businessCaseRoles), ctrl.getSectionCompleteness);
  router.get("/:id/sla", verifyToken, requireRole(businessCaseRoles), ctrl.getBcSlaStatus);
  router.get("/sla/at-risk", verifyToken, requireRole(["admin", "gerencia", "gerencia_general", "jefe_comercial", "jefe_operaciones"]), ctrl.getSlaAtRisk);

  // Equipment compatibility routes (NEW - Automatic backup selection)
  router.get("/equipment/:equipmentId/compatibility/backups", verifyToken, requireRole(businessCaseRoles), ctrl.getCompatibleBackupCandidates);
  router.get("/equipment/:primaryId/:backupId/compatibility/validate", verifyToken, requireRole(businessCaseRoles), ctrl.validateEquipmentCompatibility);
  router.get("/compatibility/statistics", verifyToken, requireRole(adminRoles), ctrl.getCompatibilityStatistics);

  // Equipment catalog
const equipmentCatalogRoutes = express.Router();
equipmentCatalogRoutes.get("/", verifyToken, requireRole(businessCaseRoles), equipmentCatalogCtrl.list);
equipmentCatalogRoutes.get("/:id", verifyToken, requireRole(businessCaseRoles), equipmentCatalogCtrl.getDetails);
equipmentCatalogRoutes.get(
  "/:id/determinations",
  verifyToken,
  requireRole(businessCaseRoles),
  equipmentCatalogCtrl.getDeterminations,
);
equipmentCatalogRoutes.get(
  "/:id/consumables",
  verifyToken,
  requireRole(businessCaseRoles),
  equipmentCatalogCtrl.getConsumables,
);
equipmentCatalogRoutes.post(
  "/:id/consumables",
  verifyToken,
  requireRole(businessCaseRoles),
  equipmentCatalogCtrl.createConsumable,
);
equipmentCatalogRoutes.put(
  "/:id/consumables/:consumableId",
  verifyToken,
  requireRole(businessCaseRoles),
  equipmentCatalogCtrl.updateConsumable,
);
equipmentCatalogRoutes.post(
  "/:id/determinations",
  verifyToken,
  requireRole(businessCaseRoles),
  equipmentCatalogCtrl.createDetermination,
);
equipmentCatalogRoutes.post("/", verifyToken, requireRole(adminRoles), equipmentCatalogCtrl.create);
equipmentCatalogRoutes.put("/:id", verifyToken, requireRole(adminRoles), equipmentCatalogCtrl.update);
equipmentCatalogRoutes.post(
  "/:id/formula",
  verifyToken,
  requireRole(adminRoles),
  equipmentCatalogCtrl.updateFormula,
);

// Determinations catalog
const determinationsCatalogRoutes = express.Router();
determinationsCatalogRoutes.get("/", verifyToken, requireRole(businessCaseRoles), determinationsCatalogCtrl.list);
determinationsCatalogRoutes.get(
  "/:id",
  verifyToken,
  requireRole(businessCaseRoles),
  determinationsCatalogCtrl.getDetails,
);
determinationsCatalogRoutes.post(
  "/",
  verifyToken,
  requireRole(determinationsCatalogWriteRoles),
  determinationsCatalogCtrl.create,
);
determinationsCatalogRoutes.put(
  "/:id",
  verifyToken,
  requireRole(determinationsCatalogWriteRoles),
  determinationsCatalogCtrl.update,
);
determinationsCatalogRoutes.delete(
  "/:id",
  verifyToken,
  requireRole(determinationsCatalogWriteRoles),
  determinationsCatalogCtrl.remove,
);
determinationsCatalogRoutes.post(
  "/:id/formula",
  verifyToken,
  requireRole(adminRoles),
  determinationsCatalogCtrl.updateFormula,
);
determinationsCatalogRoutes.post(
  "/formula/validate",
  verifyToken,
  requireRole(adminRoles),
  determinationsCatalogCtrl.validateFormula,
);

// Calculation templates
const calculationTemplatesRoutes = express.Router();
calculationTemplatesRoutes.get("/", verifyToken, requireRole(businessCaseRoles), calculationTemplatesCtrl.list);
calculationTemplatesRoutes.post("/", verifyToken, requireRole(adminRoles), calculationTemplatesCtrl.create);
calculationTemplatesRoutes.put("/:id", verifyToken, requireRole(adminRoles), calculationTemplatesCtrl.update);
calculationTemplatesRoutes.delete("/:id", verifyToken, requireRole(adminRoles), calculationTemplatesCtrl.remove);
calculationTemplatesRoutes.post(
  "/:id/apply",
  verifyToken,
  requireRole(adminRoles),
  calculationTemplatesCtrl.applyToItem,
);

module.exports = {
  businessCaseRoutes: router,
  equipmentCatalogRoutes,
  determinationsCatalogRoutes,
  calculationTemplatesRoutes,
};
