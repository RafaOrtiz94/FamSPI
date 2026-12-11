const express = require("express");
const multer  = require("multer");
const { verifyToken } = require("../../middlewares/auth");
const { requireRole } = require("../../middlewares/roles");
const ctrl = require("./tiAssets.controller");
const {
  TI_ROLES,
  TI_READ_ROLES,
  TI_LABEL_PRINT_ROLES,
  TI_ASSET_CREATE_ROLES,
  TI_CORPORATE_ASSIGN_ROLES,
  TI_LEGACY_ACTA_UPLOAD_ROLES,
} = require("./tiAssets.service");

const TI_SPEC_ROLES = [...TI_ROLES, "jefe_financiero", "acp_comercial"];

const router   = express.Router();
const upload   = multer({ storage: multer.memoryStorage() });

router.use(verifyToken);

// ── FASE 2: Corporate Numbers (TI + Financiero can read, TI only can write) ──
// MUST BE BEFORE /:id routes
router.get("/corporate-numbers",                    requireRole(TI_READ_ROLES), ctrl.listCorporateNumbers);
router.get("/corporate-numbers/:id",                requireRole(TI_READ_ROLES), ctrl.getCorporateNumber);
router.get("/corporate-numbers/:id/history",       requireRole(TI_READ_ROLES), ctrl.getCorporateNumberHistory);
router.post("/corporate-numbers",                   requireRole(TI_ROLES), ctrl.createCorporateNumber);
router.patch("/corporate-numbers/:id",              requireRole(TI_ROLES), ctrl.updateCorporateNumber);
router.post("/corporate-numbers/:id/assign",       requireRole(TI_CORPORATE_ASSIGN_ROLES), ctrl.assignCorporateNumber);
router.post("/corporate-numbers/:currentId/change", requireRole(TI_CORPORATE_ASSIGN_ROLES), ctrl.changeCorporateNumber);

// ── Read-only routes (TI + Financiero) ───────────────────────────────────────
router.get("/",                          requireRole(TI_READ_ROLES), ctrl.listAssets);
// Talento Humano ve solo los equipos de un colaborador (desvinculacion)
router.get("/assigned/:userId",          requireRole([...TI_READ_ROLES, "talento_humano"]), ctrl.listAssetsAssignedToUser);
router.get("/custody/summary",           requireRole(TI_READ_ROLES), ctrl.listCustodySummary);
router.get("/custody/clients",           requireRole(TI_READ_ROLES), ctrl.listAssetClients);

// Maintenance and actas (MUST BE BEFORE /:id routes)
router.get("/maintenance/list",          requireRole(TI_READ_ROLES), ctrl.listMaintenance);
router.get("/maintenance/diagnose",      requireRole(TI_READ_ROLES), ctrl.diagnoseMaintenance);
router.get("/reports",                   requireRole(TI_READ_ROLES), ctrl.listReports);
router.get("/reports/download",          requireRole(TI_READ_ROLES), ctrl.downloadReport);
router.get("/reports/fti01",             requireRole(TI_READ_ROLES), ctrl.downloadFti01);
router.get("/reports/asset/:id",         requireRole(TI_READ_ROLES), ctrl.downloadAssetReport);
router.get("/reports/actas",             requireRole(TI_READ_ROLES), ctrl.downloadActasReport);
router.get("/reports/collaborator/:userId", requireRole(TI_READ_ROLES), ctrl.downloadCollaboratorReport);
router.get("/actas",                     requireRole(TI_READ_ROLES), ctrl.listAllActas);
router.get("/actas/:actaId",             requireRole(TI_READ_ROLES), ctrl.getActa);
router.get("/actas/:actaId/signature-workflow", requireRole(TI_READ_ROLES), ctrl.getActaSignatureWorkflow);
router.get("/actas/:actaId/pdf",         requireRole(TI_READ_ROLES), ctrl.downloadActaPdf);
router.get("/recipient-info/:userId",    requireRole(TI_ROLES), ctrl.getActaRecipientInfo);
router.get("/assignments/:assignmentId/evidence/file", requireRole(TI_READ_ROLES), ctrl.downloadAssignmentEvidenceFile);
router.get("/liberation-photos/:photoId/file", requireRole(TI_READ_ROLES), ctrl.downloadLiberationPhotoFile);

// Dynamic ID routes (MUST BE AFTER all specific routes)
router.get("/:id/history",              requireRole(TI_READ_ROLES), ctrl.listHistory);
router.get("/:id/custody-history",      requireRole(TI_READ_ROLES), ctrl.listCustodyHistory);
router.get("/:id/assignments-history",  requireRole(TI_READ_ROLES), ctrl.listAssignmentsHistory);
router.post("/assignments/:assignmentId/evidence", requireRole(TI_ROLES), upload.single("evidence"), ctrl.uploadAssignmentEvidence);
router.get("/:id/label",                requireRole(TI_LABEL_PRINT_ROLES), ctrl.downloadAssetLabel);
// Especificacion tecnica (PDF, redaccion asistida por IA): TI + jefe_financiero + acp_comercial
router.get("/:id/tech-spec",            requireRole(TI_SPEC_ROLES), ctrl.downloadAssetTechSpec);
router.get("/:id/accessories",          requireRole(TI_READ_ROLES), ctrl.listAccessories);
router.get("/:id/actas",                requireRole(TI_READ_ROLES), ctrl.listActas);
router.get("/:id/financial-docs",       requireRole(TI_READ_ROLES), ctrl.listFinancialDocs);
router.get("/:id/letras-de-cambio-history", requireRole(TI_READ_ROLES), ctrl.getLetrasDeChangioHistory);
router.get("/:id/liberation-photos",    requireRole(TI_READ_ROLES), ctrl.getLiberationPhotos);
router.post("/:id/financial-docs",      requireRole(TI_READ_ROLES), upload.single("file"), ctrl.uploadFinancialDoc);

// ── Write routes (TI only) ────────────────────────────────────────────────────
router.post("/",                         requireRole(TI_ASSET_CREATE_ROLES), upload.array("condition_photos", 2), ctrl.createAsset);
router.post("/:id/condition-photos",     requireRole(TI_ASSET_CREATE_ROLES), upload.array("condition_photos", 2), ctrl.uploadInitialConditionPhotos);
router.post("/batch/assign",             requireRole(TI_ROLES), upload.single("evidence"), ctrl.assignMultipleAssets);
router.patch("/:id",                     requireRole(TI_ROLES), ctrl.updateAsset);
router.post("/:id/custody",              requireRole(TI_ROLES), ctrl.moveAssetCustody);
router.post("/:id/assign",               requireRole(TI_ROLES), upload.single("evidence"), ctrl.assignAsset);
router.post("/:id/status",               requireRole(TI_ROLES), ctrl.updateStatus);
router.post("/:id/accessories",          requireRole(TI_ROLES), ctrl.createAccessory);
router.patch("/:id/accessories/:accId",  requireRole(TI_ROLES), ctrl.updateAccessory);
router.delete("/:id/accessories/:accId", requireRole(TI_ROLES), ctrl.removeAccessory);

// Maintenance write
router.delete("/maintenance",                        requireRole(TI_ROLES), ctrl.clearAllMaintenance);
router.post("/maintenance",                          requireRole(TI_ROLES), ctrl.createMaintenance);
router.patch("/maintenance/:id/coordination-date",   requireRole(TI_ROLES), ctrl.setMaintenanceCoordinationDate);
router.post("/maintenance/annual/generate",          requireRole(TI_ROLES), ctrl.generateAnnualMaintenance);
router.post("/maintenance/generate",                 requireRole(TI_ROLES), ctrl.generateFutureMaintenance);
router.post("/maintenance/refresh",                  requireRole(TI_ROLES), ctrl.generateFutureMaintenance);
router.post("/maintenance/:id/complete",             requireRole(TI_ROLES), ctrl.completeMaintenance);
router.post("/maintenance/:id/request-delivery",     requireRole(TI_ROLES), ctrl.requestMaintenanceDelivery);

// Reports write
router.post("/reports/generate", requireRole(TI_ROLES), ctrl.generateReport);
router.post("/reports/fti01/signature-workflow", requireRole(TI_ROLES), ctrl.startFti01SignatureWorkflow);
// Publica en Drive los PDF de especificacion tecnica con redaccion guardada. { dry_run?: true, asset_ids?: [] }
router.post("/tech-specs/publish", requireRole(TI_ROLES), ctrl.publishTechSpecs);
router.post("/actas/:actaId/start-signature-workflow", requireRole(TI_ROLES), ctrl.startActaSignatureWorkflow);
router.patch("/actas/:actaId", requireRole(TI_ROLES), ctrl.updateActa);

// Signed acta upload (TI only)
router.post("/actas/:actaId/upload-signed",
  requireRole(TI_ROLES),
  upload.single("file"),
  ctrl.uploadSignedActa,
);
router.post("/legacy-assignments/:assignmentId/upload-signed",
  requireRole(TI_LEGACY_ACTA_UPLOAD_ROLES),
  upload.single("file"),
  ctrl.uploadLegacySignedActa,
);

// ── FASE 6: Liberation (TI only) ──────────────────────────────────────────
router.post("/:id/liberate",                        requireRole(TI_ROLES), upload.array("photos", 10), ctrl.liberateAsset);

module.exports = router;
