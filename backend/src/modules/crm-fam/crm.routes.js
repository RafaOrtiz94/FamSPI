const express = require("express");
const multer = require("multer");
const router = express.Router();
const controller = require("./crm.controller");
const { requireRole } = require("../../middlewares/roles");
const {
  CRM_ROLES: crmRoles,
  MANAGER_ROLES: managerRoles,
  ADMIN_ROLES: adminRoles,
  ALL_CRM_ROLES: allCrm,
  MANAGER_OR_ADMIN_ROLES: managerAdmin,
} = require("./crm.constants");

// crmAll (roles operativos + manager, sin admin de plataforma) se sigue
// derivando aqui porque solo lo usa este archivo -- el resto de listas
// (crmRoles/managerRoles/adminRoles/allCrm/managerAdmin) vienen de
// crm.constants.js, fuente unica compartida con crm.service.js#isManager.
const crmAll = [...new Set([...crmRoles, ...managerRoles])];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

// Dashboard / Reports
router.get("/dashboard", requireRole(allCrm), controller.getDashboardSummary);
router.get("/dashboard/pipeline", requireRole(allCrm), controller.getPipelineByStage);
router.get("/dashboard/next-actions", requireRole(allCrm), controller.listNextActions);
router.get("/dashboard/executive", requireRole(managerAdmin), controller.getExecutiveBoard);
// Metas mensuales por vendedor: cada quien ve la suya; jefatura ve y edita todas.
router.get("/sales-goals", requireRole(allCrm), controller.listSalesGoals);
router.put("/sales-goals", requireRole(managerAdmin), controller.upsertSalesGoal);
router.get("/dashboard/forecast", requireRole(managerAdmin), controller.getForecast);
router.get("/dashboard/blue-sheet-kpis", requireRole(managerAdmin), controller.getBlueSheetKpis);
router.get("/reports/lost-reasons", requireRole(managerAdmin), controller.getLostReasonsReport);
router.get("/reports/red-flags", requireRole(managerAdmin), controller.getRedFlagsReport);
router.get("/reports/lost-reasons/pdf", requireRole(managerAdmin), controller.downloadLostReasonsPdf);
router.get("/reports/red-flags/pdf", requireRole(managerAdmin), controller.downloadRedFlagsPdf);
router.get("/reports/win-loss-patterns", requireRole(managerAdmin), controller.getWinLossPatternsReport);

// Email campaigns remain draft-only until marketing consent and unsubscribe
// policies are available. They use the existing manager/admin CRM scope.
router.get("/email-campaigns", requireRole(managerAdmin), controller.listEmailCampaigns);
// Rutas fijas antes de /:id para que no se interpreten como un id.
router.get("/email-campaigns/audience", requireRole(managerAdmin), controller.campaignAudiencePreview);
router.get("/email-campaigns/suppressions", requireRole(managerAdmin), controller.listCampaignSuppressions);
router.post("/email-campaigns", requireRole(managerAdmin), controller.createEmailCampaign);
router.post("/email-campaigns/:id/test", requireRole(managerAdmin), controller.sendCampaignTest);
router.post("/email-campaigns/:id/send", requireRole(managerAdmin), controller.sendCampaignBatch);
router.post("/email-campaigns/:id/retry", requireRole(managerAdmin), controller.retryCampaignFailed);
router.post("/email-campaigns/:id/duplicate", requireRole(managerAdmin), controller.duplicateEmailCampaign);
router.get("/email-campaigns/:id", requireRole(managerAdmin), controller.getEmailCampaignById);
router.put("/email-campaigns/:id", requireRole(managerAdmin), controller.updateEmailCampaign);
router.delete("/email-campaigns/:id", requireRole(managerAdmin), controller.softDeleteEmailCampaign);

// Pipeline Stages
router.get("/pipeline-stages", requireRole(allCrm), controller.listPipelineStages);
router.post("/pipeline-stages", requireRole(adminRoles), controller.createPipelineStage);
router.put("/pipeline-stages/:id", requireRole(adminRoles), controller.updatePipelineStage);

// Lost Reasons
router.get("/lost-reasons", requireRole(allCrm), controller.listLostReasons);
router.post("/lost-reasons", requireRole(adminRoles), controller.createLostReason);
router.put("/lost-reasons/:id", requireRole(adminRoles), controller.updateLostReason);

// Scorecard Criteria
router.get("/scorecard-criteria", requireRole(allCrm), controller.listScorecardCriteria);
router.post("/scorecard-criteria", requireRole(adminRoles), controller.createScorecardCriterion);
router.put("/scorecard-criteria/:id", requireRole(adminRoles), controller.updateScorecardCriterion);

// Accounts
router.get("/accounts", requireRole(allCrm), controller.listAccounts);
router.post("/accounts", requireRole(crmAll), controller.createAccount);
router.get("/accounts/:id", requireRole(allCrm), controller.getAccountById);
router.put("/accounts/:id", requireRole(crmAll), controller.updateAccount);
router.delete("/accounts/:id", requireRole(crmAll), controller.softDeleteAccount);
router.get("/accounts/:id/timeline", requireRole(allCrm), controller.getAccountTimeline);
router.get("/accounts/:id/sales-stats", requireRole(allCrm), controller.getAccountSalesStats);
// Planes activos de todas las cuentas visibles, para la franja de planes del embudo.
router.get("/account-plans/active", requireRole(allCrm), controller.listActivePlansBoard);
// Todos los planes visibles (?status=active|closed|all) para la pantalla "Planes de cuenta".
router.get("/account-plans", requireRole(allCrm), controller.listPlansBoard);
router.get("/accounts/:id/installed-base", requireRole(allCrm), controller.getAccountInstalledBase);
router.get("/accounts/:id/plans", requireRole(allCrm), controller.listAccountPlans);
router.get("/accounts/:id/plans/:planId/opportunities", requireRole(allCrm), controller.listAccountPlanOpportunities);
router.post("/accounts/:id/plans", requireRole(crmAll), controller.createAccountPlan);
router.put("/accounts/:id/plans/:planId", requireRole(crmAll), controller.updateAccountPlan);
router.delete("/accounts/:id/plans/:planId", requireRole(crmAll), controller.softDeleteAccountPlan);
// FODA de la cuenta (migracion 320). Rutas fijas (accept, dismiss, versions) antes de /:itemId.
router.get("/accounts/:id/swot", requireRole(allCrm), controller.getAccountSwot);
router.post("/accounts/:id/swot", requireRole(crmAll), controller.createSwotItem);
router.post("/accounts/:id/swot/accept", requireRole(crmAll), controller.acceptSwotSuggestion);
router.post("/accounts/:id/swot/dismiss", requireRole(crmAll), controller.dismissSwotSuggestion);
router.get("/accounts/:id/swot/versions", requireRole(allCrm), controller.listSwotVersions);
router.post("/accounts/:id/swot/versions", requireRole(crmAll), controller.createSwotVersion);
router.get("/accounts/:id/swot/versions/:versionId", requireRole(allCrm), controller.getSwotVersion);
router.put("/accounts/:id/swot/:itemId", requireRole(crmAll), controller.updateSwotItem);
router.delete("/accounts/:id/swot/:itemId", requireRole(crmAll), controller.deleteSwotItem);
router.get("/accounts/:id/duplicates", requireRole(allCrm), controller.getAccountDuplicateCandidates);
router.post("/accounts/:id/merge", requireRole(managerAdmin), controller.mergeAccounts);

// Contacts
router.get("/contacts", requireRole(allCrm), controller.listContacts);
router.post("/contacts", requireRole(crmAll), controller.createContact);
router.get("/contacts/:id", requireRole(allCrm), controller.getContactById);
router.put("/contacts/:id", requireRole(crmAll), controller.updateContact);
router.delete("/contacts/:id", requireRole(crmAll), controller.softDeleteContact);

// Leads
router.get("/leads", requireRole(allCrm), controller.listLeads);
router.post("/leads", requireRole(crmAll), controller.createLead);
// Va antes de /leads/:id.
router.get("/leads/duplicates", requireRole(allCrm), controller.findLeadDuplicates);
router.get("/leads/:id", requireRole(allCrm), controller.getLeadById);
router.put("/leads/:id", requireRole(crmAll), controller.updateLead);
router.delete("/leads/:id", requireRole(crmAll), controller.softDeleteLead);
router.post("/leads/:id/account", requireRole(crmAll), controller.linkLeadAccount);
router.post("/leads/:id/contact", requireRole(crmAll), controller.createLeadContact);
router.post("/leads/:id/convert", requireRole(crmAll), controller.convertLead);
router.post("/leads/:id/disqualify", requireRole(crmAll), controller.disqualifyLead);
router.post("/leads/:id/promote", requireRole(crmAll), controller.promoteLeadToOpportunity);

// Opportunities
router.get("/opportunities", requireRole(allCrm), controller.listOpportunities);
router.post("/opportunities", requireRole(crmAll), controller.createOpportunity);
// Recorrido (cliente, disponibilidad, factibilidad, oferta, contrato, entrega, consumibles). Va antes de /:id.
router.get("/opportunities/journeys", requireRole(allCrm), controller.listOpportunityJourneys);
router.get("/opportunities/:id", requireRole(allCrm), controller.getOpportunityById);
router.get("/opportunities/:id/journey", requireRole(allCrm), controller.getOpportunityJourney);
router.put("/opportunities/:id", requireRole(crmAll), controller.updateOpportunity);
router.get("/opportunities/:id/health", requireRole(allCrm), controller.getOpportunityHealth);
router.get("/opportunities/:id/purchase-status", requireRole(allCrm), controller.getOpportunityPurchaseStatus);
router.post("/opportunities/:id/link-purchase", requireRole(crmAll), controller.linkPurchaseToOpportunity);
router.post("/opportunities/:id/stage", requireRole(crmAll), controller.changeOpportunityStage);
router.post("/opportunities/:id/close-won", requireRole(crmAll), controller.closeWon);
router.post("/opportunities/:id/close-lost", requireRole(crmAll), controller.closeLost);
router.post("/opportunities/:id/suspend", requireRole(crmAll), controller.suspendOpportunity);

// Blue Sheets (under opportunity)
router.get("/blue-sheets", requireRole(allCrm), controller.listBlueSheets);
router.get("/accounts/:accountId/blue-sheet", requireRole(allCrm), controller.getBlueSheetByAccount);
router.post("/accounts/:accountId/blue-sheet", requireRole(crmAll), controller.createBlueSheetForAccount);
router.get("/opportunities/:opportunityId/blue-sheet", requireRole(allCrm), controller.getBlueSheetByOpportunity);
router.post("/opportunities/:opportunityId/blue-sheet", requireRole(crmAll), controller.createBlueSheet);
router.put("/blue-sheets/:id/general", requireRole(crmAll), controller.updateBlueSheetGeneral);
router.put("/blue-sheets/:id/buying-process", requireRole(crmAll), controller.updateBlueSheetBuyingProcess);
router.put("/blue-sheets/:id/strategy", requireRole(crmAll), controller.updateBlueSheetStrategy);
router.post("/blue-sheets/:id/submit", requireRole(crmAll), controller.submitBlueSheetForReview);
router.post("/blue-sheets/:id/approve", requireRole(managerAdmin), controller.approveBlueSheet);
router.post("/blue-sheets/:id/observe", requireRole(managerAdmin), controller.observeBlueSheet);
router.post("/blue-sheets/:id/reopen", requireRole(managerAdmin), controller.reopenBlueSheet);
router.get("/blue-sheets/:id/versions", requireRole(allCrm), controller.getBlueSheetVersions);
router.get("/blue-sheets/:id/review-comments", requireRole(allCrm), controller.listReviewComments);
router.post("/blue-sheets/:id/review-comments", requireRole(crmAll), controller.createReviewComment);
router.post("/blue-sheets/:id/review-comments/:commentId/resolve", requireRole(crmAll), controller.resolveReviewComment);
router.get("/blue-sheets/:id/completeness", requireRole(allCrm), controller.getBlueSheetCompleteness);
router.get("/blue-sheets/:id/pdf", requireRole(allCrm), controller.downloadBlueSheetPdf);

// Buying Influences
router.get("/blue-sheets/:blueSheetId/buying-influences", requireRole(allCrm), controller.listBuyingInfluences);
router.post("/blue-sheets/:blueSheetId/buying-influences", requireRole(crmAll), controller.createBuyingInfluence);
router.put("/buying-influences/:id", requireRole(crmAll), controller.updateBuyingInfluence);
router.delete("/buying-influences/:id", requireRole(crmAll), controller.softDeleteBuyingInfluence);

// Win-Results
router.get("/blue-sheets/:blueSheetId/win-results", requireRole(allCrm), controller.listWinResults);
router.post("/buying-influences/:buyingInfluenceId/win-results", requireRole(crmAll), controller.createWinResult);
router.put("/win-results/:id", requireRole(crmAll), controller.updateWinResult);
router.delete("/win-results/:id", requireRole(crmAll), controller.softDeleteWinResult);

// Competitors
router.get("/blue-sheets/:blueSheetId/competitors", requireRole(allCrm), controller.listCompetitors);
router.post("/blue-sheets/:blueSheetId/competitors", requireRole(crmAll), controller.createCompetitor);
router.put("/competitors/:id", requireRole(crmAll), controller.updateCompetitor);
router.delete("/competitors/:id", requireRole(crmAll), controller.softDeleteCompetitor);

// Competitive Preferences
router.get("/blue-sheets/:blueSheetId/competitive-preferences", requireRole(allCrm), controller.listCompetitivePreferences);
router.put("/blue-sheets/:blueSheetId/competitive-preferences", requireRole(crmAll), controller.upsertCompetitivePreference);

// Strengths
router.get("/blue-sheets/:blueSheetId/strengths", requireRole(allCrm), controller.listStrengths);
router.post("/blue-sheets/:blueSheetId/strengths", requireRole(crmAll), controller.createStrength);
router.put("/strengths/:id", requireRole(crmAll), controller.updateStrength);
router.delete("/strengths/:id", requireRole(crmAll), controller.softDeleteStrength);

// Red Flags
router.get("/blue-sheets/:blueSheetId/red-flags", requireRole(allCrm), controller.listRedFlags);
router.post("/blue-sheets/:blueSheetId/red-flags", requireRole(crmAll), controller.createRedFlag);
router.get("/blue-sheets/:blueSheetId/element-flags", requireRole(allCrm), controller.listElementRedFlags);
router.post("/blue-sheets/:blueSheetId/element-flags/toggle", requireRole(crmAll), controller.toggleElementRedFlag);
router.put("/red-flags/:id", requireRole(crmAll), controller.updateRedFlag);
router.delete("/red-flags/:id", requireRole(crmAll), controller.softDeleteRedFlag);
router.post("/red-flags/:id/accept", requireRole(managerAdmin), controller.acceptRedFlag);

// Scorecard
router.get("/blue-sheets/:blueSheetId/scorecard", requireRole(allCrm), controller.getBlueSheetScorecard);
router.put("/blue-sheets/:blueSheetId/scorecard", requireRole(crmAll), controller.saveBlueSheetScorecard);

// Action Items
router.get("/blue-sheets/:blueSheetId/action-items", requireRole(allCrm), controller.listActionItems);
router.post("/blue-sheets/:blueSheetId/action-items", requireRole(crmAll), controller.createActionItem);
router.put("/action-items/:id", requireRole(crmAll), controller.updateActionItem);
router.post("/action-items/:id/complete", requireRole(crmAll), controller.completeActionItem);
router.delete("/action-items/:id", requireRole(crmAll), controller.softDeleteActionItem);

// Activities
router.get("/activities", requireRole(allCrm), controller.listActivities);
router.post("/activities", requireRole(crmAll), controller.createActivity);
router.put("/activities/:id", requireRole(crmAll), controller.updateActivity);
router.post("/activities/:id/complete", requireRole(crmAll), controller.completeActivity);
router.delete("/activities/:id", requireRole(crmAll), controller.softDeleteActivity);
router.post("/activities/:id/sync-calendar", requireRole(crmAll), controller.syncActivityCalendar);

// Documents
router.get("/documents", requireRole(allCrm), controller.listDocuments);
router.post("/documents", requireRole(crmAll), controller.createDocument);
router.post("/documents/upload", requireRole(crmAll), upload.single("file"), controller.uploadDocumentFile);
router.delete("/documents/:id", requireRole(crmAll), controller.softDeleteDocument);

// Notes
router.get("/notes", requireRole(allCrm), controller.listNotes);
router.post("/notes", requireRole(crmAll), controller.createNote);
router.put("/notes/:id", requireRole(crmAll), controller.updateNote);
router.delete("/notes/:id", requireRole(crmAll), controller.softDeleteNote);

module.exports = router;
