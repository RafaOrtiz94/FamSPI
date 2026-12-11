import api from "./index";

// Dashboard
export const fetchCrmDashboard = () => api.get("/crm-fam/dashboard").then(r => r.data?.data);
export const fetchCrmPipeline = () => api.get("/crm-fam/dashboard/pipeline").then(r => r.data?.data);
export const fetchCrmForecast = (params) => api.get("/crm-fam/dashboard/forecast", { params }).then(r => r.data?.data);
export const fetchBlueSheetKpis = () => api.get("/crm-fam/dashboard/blue-sheet-kpis").then(r => r.data?.data);
export const fetchLostReasonsReport = (params) => api.get("/crm-fam/reports/lost-reasons", { params }).then(r => r.data?.data);
export const fetchRedFlagsReport = (params) => api.get("/crm-fam/reports/red-flags", { params }).then(r => r.data?.data);
export const fetchWinLossPatternsReport = (params) => api.get("/crm-fam/reports/win-loss-patterns", { params }).then(r => r.data?.data);

const downloadPdf = async (apiPath, params, fallbackFilename) => {
  const response = await api.get(apiPath, { params, responseType: "arraybuffer" });
  const disposition = response.headers?.["content-disposition"] || "";
  const filename = disposition.match(/filename="?([^"]+)"?/)?.[1] || fallbackFilename;
  const blob = new Blob([response.data], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
export const downloadLostReasonsReportPdf = (params) => downloadPdf("/crm-fam/reports/lost-reasons/pdf", params, "reporte_razones_perdida.pdf");
export const downloadRedFlagsReportPdf = (params) => downloadPdf("/crm-fam/reports/red-flags/pdf", params, "reporte_red_flags.pdf");

// Pipeline Stages
export const fetchPipelineStages = (params) => api.get("/crm-fam/pipeline-stages", { params }).then(r => r.data?.data);
export const createPipelineStage = (data) => api.post("/crm-fam/pipeline-stages", data).then(r => r.data?.data);
export const updatePipelineStage = (id, data) => api.put(`/crm-fam/pipeline-stages/${id}`, data).then(r => r.data?.data);

// Lost Reasons
export const fetchLostReasons = (params) => api.get("/crm-fam/lost-reasons", { params }).then(r => r.data?.data);
export const createLostReason = (data) => api.post("/crm-fam/lost-reasons", data).then(r => r.data?.data);
export const updateLostReason = (id, data) => api.put(`/crm-fam/lost-reasons/${id}`, data).then(r => r.data?.data);

// Scorecard Criteria
export const fetchScorecardCriteria = (params) => api.get("/crm-fam/scorecard-criteria", { params }).then(r => r.data?.data);
export const createScorecardCriterion = (data) => api.post("/crm-fam/scorecard-criteria", data).then(r => r.data?.data);
export const updateScorecardCriterion = (id, data) => api.put(`/crm-fam/scorecard-criteria/${id}`, data).then(r => r.data?.data);

// Accounts
export const fetchAccounts = (params) => api.get("/crm-fam/accounts", { params }).then(r => r.data?.data);
export const fetchAccountById = (id) => api.get(`/crm-fam/accounts/${id}`).then(r => r.data?.data);
export const createAccount = (data) => api.post("/crm-fam/accounts", data).then(r => r.data?.data);
export const updateAccount = (id, data) => api.put(`/crm-fam/accounts/${id}`, data).then(r => r.data?.data);
export const deleteAccount = (id) => api.delete(`/crm-fam/accounts/${id}`).then(r => r.data?.data);
export const fetchAccountTimeline = (id) => api.get(`/crm-fam/accounts/${id}/timeline`).then(r => r.data?.data);
export const fetchAccountSalesStats = (id, planId) => api.get(`/crm-fam/accounts/${id}/sales-stats`, { params: planId ? { plan_id: planId } : {} }).then(r => r.data?.data);
export const fetchExecutiveBoard = (params) => api.get("/crm-fam/dashboard/executive", { params }).then(r => r.data?.data);
export const fetchSalesGoals = (params) => api.get("/crm-fam/sales-goals", { params }).then(r => r.data?.data);
export const saveSalesGoal = (data) => api.put("/crm-fam/sales-goals", data).then(r => r.data?.data);
export const fetchLeadDuplicates = (params) => api.get("/crm-fam/leads/duplicates", { params }).then(r => r.data?.data);
export const fetchAccountInstalledBase = (id) => api.get(`/crm-fam/accounts/${id}/installed-base`).then(r => r.data?.data);
export const fetchNextActions = (params) => api.get("/crm-fam/dashboard/next-actions", { params }).then(r => r.data?.data);
export const fetchActiveAccountPlans = () => api.get("/crm-fam/account-plans/active").then(r => r.data?.data);
export const fetchPlansBoard = (status = "active") => api.get("/crm-fam/account-plans", { params: { status } }).then(r => r.data?.data);
export const fetchAccountPlans = (id) => api.get(`/crm-fam/accounts/${id}/plans`).then(r => r.data?.data);
export const fetchAccountPlanOpportunities = (id, planId) => api.get(`/crm-fam/accounts/${id}/plans/${planId}/opportunities`).then(r => r.data?.data);
export const createAccountPlan = (id, data) => api.post(`/crm-fam/accounts/${id}/plans`, data).then(r => r.data?.data);
export const updateAccountPlan = (id, planId, data) => api.put(`/crm-fam/accounts/${id}/plans/${planId}`, data).then(r => r.data?.data);
export const deleteAccountPlan = (id, planId) => api.delete(`/crm-fam/accounts/${id}/plans/${planId}`).then(r => r.data?.data);
export const fetchAccountDuplicates = (id) => api.get(`/crm-fam/accounts/${id}/duplicates`).then(r => r.data?.data);
export const fetchAccountSwot = (id, params) => api.get(`/crm-fam/accounts/${id}/swot`, { params }).then(r => r.data?.data);
export const createSwotItem = (id, data) => api.post(`/crm-fam/accounts/${id}/swot`, data).then(r => r.data?.data);
export const acceptSwotSuggestion = (id, data) => api.post(`/crm-fam/accounts/${id}/swot/accept`, data).then(r => r.data?.data);
export const dismissSwotSuggestion = (id, data) => api.post(`/crm-fam/accounts/${id}/swot/dismiss`, data).then(r => r.data?.data);
export const updateSwotItem = (id, itemId, data) => api.put(`/crm-fam/accounts/${id}/swot/${itemId}`, data).then(r => r.data?.data);
export const deleteSwotItem = (id, itemId) => api.delete(`/crm-fam/accounts/${id}/swot/${itemId}`).then(r => r.data?.data);
export const fetchSwotVersions = (id) => api.get(`/crm-fam/accounts/${id}/swot/versions`).then(r => r.data?.data);
export const fetchSwotVersion = (id, versionId) => api.get(`/crm-fam/accounts/${id}/swot/versions/${versionId}`).then(r => r.data?.data);
export const createSwotVersion = (id, data) => api.post(`/crm-fam/accounts/${id}/swot/versions`, data).then(r => r.data?.data);
export const mergeAccounts = (targetId, sourceId) => api.post(`/crm-fam/accounts/${targetId}/merge`, { source_id: sourceId }).then(r => r.data?.data);

// Contacts
export const fetchContacts = (params) => api.get("/crm-fam/contacts", { params }).then(r => r.data?.data);
export const fetchContactById = (id) => api.get(`/crm-fam/contacts/${id}`).then(r => r.data?.data);
export const createContact = (data) => api.post("/crm-fam/contacts", data).then(r => r.data?.data);
export const updateContact = (id, data) => api.put(`/crm-fam/contacts/${id}`, data).then(r => r.data?.data);
export const deleteContact = (id) => api.delete(`/crm-fam/contacts/${id}`).then(r => r.data?.data);

// Email campaigns are a draft workspace until promotional delivery is approved.
export const fetchEmailCampaigns = (params) => api.get("/crm-fam/email-campaigns", { params }).then(r => r.data?.data);
export const fetchEmailCampaignById = (id) => api.get(`/crm-fam/email-campaigns/${id}`).then(r => r.data?.data);
export const createEmailCampaign = (data) => api.post("/crm-fam/email-campaigns", data).then(r => r.data?.data);
export const updateEmailCampaign = (id, data) => api.put(`/crm-fam/email-campaigns/${id}`, data).then(r => r.data?.data);
export const deleteEmailCampaign = (id) => api.delete(`/crm-fam/email-campaigns/${id}`).then(r => r.data?.data);
export const sendEmailCampaignTest = (id) => api.post(`/crm-fam/email-campaigns/${id}/test`).then(r => r.data?.data);
export const sendEmailCampaignBatch = (id, data) => api.post(`/crm-fam/email-campaigns/${id}/send`, data).then(r => r.data?.data);
export const retryEmailCampaignFailed = (id) => api.post(`/crm-fam/email-campaigns/${id}/retry`).then(r => r.data?.data);
export const duplicateEmailCampaign = (id) => api.post(`/crm-fam/email-campaigns/${id}/duplicate`).then(r => r.data?.data);
export const fetchCampaignAudience = (params) => api.get("/crm-fam/email-campaigns/audience", { params }).then(r => r.data?.data);
export const fetchCampaignSuppressions = (params) => api.get("/crm-fam/email-campaigns/suppressions", { params }).then(r => r.data?.data);

// Leads
export const fetchLeads = (params) => api.get("/crm-fam/leads", { params }).then(r => r.data?.data);
export const fetchLeadById = (id) => api.get(`/crm-fam/leads/${id}`).then(r => r.data?.data);
export const createLead = (data) => api.post("/crm-fam/leads", data).then(r => r.data?.data);
export const updateLead = (id, data) => api.put(`/crm-fam/leads/${id}`, data).then(r => r.data?.data);
export const deleteLead = (id) => api.delete(`/crm-fam/leads/${id}`).then(r => r.data?.data);
export const linkLeadAccount = (id, data) => api.post(`/crm-fam/leads/${id}/account`, data).then(r => r.data?.data);
export const createLeadContact = (id, data) => api.post(`/crm-fam/leads/${id}/contact`, data).then(r => r.data?.data);
export const convertLead = (id, data) => api.post(`/crm-fam/leads/${id}/convert`, data).then(r => r.data?.data);
export const disqualifyLead = (id, data) => api.post(`/crm-fam/leads/${id}/disqualify`, data).then(r => r.data?.data);
export const promoteLeadToOpportunity = (id, data) => api.post(`/crm-fam/leads/${id}/promote`, data).then(r => r.data?.data);

// Opportunities
export const fetchOpportunities = (params) => api.get("/crm-fam/opportunities", { params }).then(r => r.data?.data);
export const fetchOpportunityById = (id) => api.get(`/crm-fam/opportunities/${id}`).then(r => r.data?.data);
export const createOpportunity = (data) => api.post("/crm-fam/opportunities", data).then(r => r.data?.data);
export const updateOpportunity = (id, data) => api.put(`/crm-fam/opportunities/${id}`, data).then(r => r.data?.data);
export const fetchOpportunityHealth = (id) => api.get(`/crm-fam/opportunities/${id}/health`).then(r => r.data?.data);
export const fetchOpportunityPurchaseStatus = (id) => api.get(`/crm-fam/opportunities/${id}/purchase-status`).then(r => r.data?.data);
export const linkPurchaseToOpportunity = (id, data) => api.post(`/crm-fam/opportunities/${id}/link-purchase`, data).then(r => r.data?.data);
// Recorrido (cliente → disponibilidad → factibilidad → oferta → contrato → entrega → consumibles).
// La versión por lotes devuelve { [opportunityId]: recorrido } y va en tandas para no exceder la URL.
export const fetchOpportunityJourneys = async (ids = []) => {
  const chunks = [];
  for (let i = 0; i < ids.length; i += 120) chunks.push(ids.slice(i, i + 120));
  const parts = await Promise.all(chunks.map((chunk) => api.get("/crm-fam/opportunities/journeys", { params: { ids: chunk.join(",") } }).then(r => r.data?.data || {})));
  return Object.assign({}, ...parts);
};
export const fetchOpportunityJourney = (id) => api.get(`/crm-fam/opportunities/${id}/journey`).then(r => r.data?.data);
export const changeOpportunityStage = (id, data) => api.post(`/crm-fam/opportunities/${id}/stage`, data).then(r => r.data?.data);
export const closeOpportunityWon = (id, data) => api.post(`/crm-fam/opportunities/${id}/close-won`, data).then(r => r.data?.data);
export const closeOpportunityLost = (id, data) => api.post(`/crm-fam/opportunities/${id}/close-lost`, data).then(r => r.data?.data);
export const suspendOpportunity = (id, data) => api.post(`/crm-fam/opportunities/${id}/suspend`, data).then(r => r.data?.data);

// Blue Sheets
export const fetchBlueSheets = (params) => api.get("/crm-fam/blue-sheets", { params }).then(r => r.data?.data);
export const fetchBlueSheetByAccount = (accountId) => api.get(`/crm-fam/accounts/${accountId}/blue-sheet`).then(r => r.data?.data);
export const createBlueSheetForAccount = (accountId, data) => api.post(`/crm-fam/accounts/${accountId}/blue-sheet`, data).then(r => r.data?.data);
export const fetchBlueSheetByOpportunity =(opportunityId) => api.get(`/crm-fam/opportunities/${opportunityId}/blue-sheet`).then(r => r.data?.data);
export const createBlueSheet = (opportunityId, data) => api.post(`/crm-fam/opportunities/${opportunityId}/blue-sheet`, data).then(r => r.data?.data);
export const updateBlueSheetGeneral = (id, data) => api.put(`/crm-fam/blue-sheets/${id}/general`, data).then(r => r.data?.data);
export const updateBlueSheetBuyingProcess = (id, data) => api.put(`/crm-fam/blue-sheets/${id}/buying-process`, data).then(r => r.data?.data);
export const updateBlueSheetStrategy = (id, data) => api.put(`/crm-fam/blue-sheets/${id}/strategy`, data).then(r => r.data?.data);
export const submitBlueSheet = (id) => api.post(`/crm-fam/blue-sheets/${id}/submit`).then(r => r.data?.data);
export const approveBlueSheet = (id, data) => api.post(`/crm-fam/blue-sheets/${id}/approve`, data).then(r => r.data?.data);
export const observeBlueSheet = (id, data) => api.post(`/crm-fam/blue-sheets/${id}/observe`, data).then(r => r.data?.data);
export const reopenBlueSheet = (id, data) => api.post(`/crm-fam/blue-sheets/${id}/reopen`, data).then(r => r.data?.data);
export const fetchBlueSheetVersions = (id) => api.get(`/crm-fam/blue-sheets/${id}/versions`).then(r => r.data?.data);
export const fetchBlueSheetCompleteness = (id) => api.get(`/crm-fam/blue-sheets/${id}/completeness`).then(r => r.data?.data);
export const fetchReviewComments = (blueSheetId) => api.get(`/crm-fam/blue-sheets/${blueSheetId}/review-comments`).then(r => r.data?.data);
export const createReviewComment = (blueSheetId, data) => api.post(`/crm-fam/blue-sheets/${blueSheetId}/review-comments`, data).then(r => r.data?.data);
export const resolveReviewComment = (blueSheetId, commentId) => api.post(`/crm-fam/blue-sheets/${blueSheetId}/review-comments/${commentId}/resolve`).then(r => r.data?.data);
export const downloadBlueSheetPdf = (id) => downloadPdf(`/crm-fam/blue-sheets/${id}/pdf`, undefined, "blue_sheet.pdf");

// Buying Influences
export const fetchBuyingInfluences = (blueSheetId) => api.get(`/crm-fam/blue-sheets/${blueSheetId}/buying-influences`).then(r => r.data?.data);
export const createBuyingInfluence = (blueSheetId, data) => api.post(`/crm-fam/blue-sheets/${blueSheetId}/buying-influences`, data).then(r => r.data?.data);
export const updateBuyingInfluence = (id, data) => api.put(`/crm-fam/buying-influences/${id}`, data).then(r => r.data?.data);
export const deleteBuyingInfluence = (id) => api.delete(`/crm-fam/buying-influences/${id}`).then(r => r.data?.data);

// Win-Results
export const fetchWinResults = (blueSheetId) => api.get(`/crm-fam/blue-sheets/${blueSheetId}/win-results`).then(r => r.data?.data);
export const createWinResult = (buyingInfluenceId, data) => api.post(`/crm-fam/buying-influences/${buyingInfluenceId}/win-results`, data).then(r => r.data?.data);
export const updateWinResult = (id, data) => api.put(`/crm-fam/win-results/${id}`, data).then(r => r.data?.data);
export const deleteWinResult = (id) => api.delete(`/crm-fam/win-results/${id}`).then(r => r.data?.data);

// Competitors
export const fetchCompetitors = (blueSheetId) => api.get(`/crm-fam/blue-sheets/${blueSheetId}/competitors`).then(r => r.data?.data);
export const createCompetitor = (blueSheetId, data) => api.post(`/crm-fam/blue-sheets/${blueSheetId}/competitors`, data).then(r => r.data?.data);
export const updateCompetitor = (id, data) => api.put(`/crm-fam/competitors/${id}`, data).then(r => r.data?.data);
export const deleteCompetitor = (id) => api.delete(`/crm-fam/competitors/${id}`).then(r => r.data?.data);

// Competitive Preferences
export const fetchCompetitivePreferences = (blueSheetId) => api.get(`/crm-fam/blue-sheets/${blueSheetId}/competitive-preferences`).then(r => r.data?.data);
export const upsertCompetitivePreference = (blueSheetId, data) => api.put(`/crm-fam/blue-sheets/${blueSheetId}/competitive-preferences`, data).then(r => r.data?.data);

// Strengths
export const fetchStrengths = (blueSheetId) => api.get(`/crm-fam/blue-sheets/${blueSheetId}/strengths`).then(r => r.data?.data);
export const createStrength = (blueSheetId, data) => api.post(`/crm-fam/blue-sheets/${blueSheetId}/strengths`, data).then(r => r.data?.data);
export const updateStrength = (id, data) => api.put(`/crm-fam/strengths/${id}`, data).then(r => r.data?.data);
export const deleteStrength = (id) => api.delete(`/crm-fam/strengths/${id}`).then(r => r.data?.data);

// Red Flags
export const fetchRedFlags = (blueSheetId) => api.get(`/crm-fam/blue-sheets/${blueSheetId}/red-flags`).then(r => r.data?.data);
export const createRedFlag = (blueSheetId, data) => api.post(`/crm-fam/blue-sheets/${blueSheetId}/red-flags`, data).then(r => r.data?.data);
export const updateRedFlag = (id, data) => api.put(`/crm-fam/red-flags/${id}`, data).then(r => r.data?.data);
export const deleteRedFlag = (id) => api.delete(`/crm-fam/red-flags/${id}`).then(r => r.data?.data);
export const acceptRedFlag = (id, data) => api.post(`/crm-fam/red-flags/${id}/accept`, data).then(r => r.data?.data);
// Red flags "rapidas" sobre un elemento puntual (comprador, competidor,
// criterio de scorecard, accion) -- icono de marcar/desmarcar en vez de
// llenar el formulario libre de arriba.
export const fetchElementRedFlags = (blueSheetId) => api.get(`/crm-fam/blue-sheets/${blueSheetId}/element-flags`).then(r => r.data?.data);
export const toggleElementRedFlag = (blueSheetId, data) => api.post(`/crm-fam/blue-sheets/${blueSheetId}/element-flags/toggle`, data).then(r => r.data?.data);

// Scorecard
export const fetchBlueSheetScorecard = (blueSheetId) => api.get(`/crm-fam/blue-sheets/${blueSheetId}/scorecard`).then(r => r.data?.data);
export const saveBlueSheetScorecard = (blueSheetId, data) => api.put(`/crm-fam/blue-sheets/${blueSheetId}/scorecard`, data).then(r => r.data?.data);

// Action Items
export const fetchActionItems = (blueSheetId, params) => api.get(`/crm-fam/blue-sheets/${blueSheetId}/action-items`, { params }).then(r => r.data?.data);
export const createActionItem = (blueSheetId, data) => api.post(`/crm-fam/blue-sheets/${blueSheetId}/action-items`, data).then(r => r.data?.data);
export const updateActionItem = (id, data) => api.put(`/crm-fam/action-items/${id}`, data).then(r => r.data?.data);
export const completeActionItem = (id, data) => api.post(`/crm-fam/action-items/${id}/complete`, data).then(r => r.data?.data);
export const deleteActionItem = (id) => api.delete(`/crm-fam/action-items/${id}`).then(r => r.data?.data);

// Activities
export const fetchActivities = (params) => api.get("/crm-fam/activities", { params }).then(r => r.data?.data);
export const createActivity = (data) => api.post("/crm-fam/activities", data).then(r => r.data?.data);
export const updateActivity = (id, data) => api.put(`/crm-fam/activities/${id}`, data).then(r => r.data?.data);
export const completeActivity = (id, data) => api.post(`/crm-fam/activities/${id}/complete`, data).then(r => r.data?.data);
export const deleteActivity = (id) => api.delete(`/crm-fam/activities/${id}`).then(r => r.data?.data);

// Documents
export const fetchDocuments = (params) => api.get("/crm-fam/documents", { params }).then(r => r.data?.data);
export const createDocument = (data) => api.post("/crm-fam/documents", data).then(r => r.data?.data);
export const uploadDocument = (data) => api.post("/crm-fam/documents/upload", data, {
  headers: { "Content-Type": "multipart/form-data" },
}).then(r => r.data?.data);
export const deleteDocument = (id) => api.delete(`/crm-fam/documents/${id}`).then(r => r.data?.data);

// Notes
export const fetchNotes = (params) => api.get("/crm-fam/notes", { params }).then(r => r.data?.data);
export const createNote = (data) => api.post("/crm-fam/notes", data).then(r => r.data?.data);
export const updateNote = (id, data) => api.put(`/crm-fam/notes/${id}`, data).then(r => r.data?.data);
export const deleteNote = (id) => api.delete(`/crm-fam/notes/${id}`).then(r => r.data?.data);

const crmFamApi = {
  fetchCrmDashboard,
  fetchCrmPipeline,
  fetchCrmForecast,
  fetchBlueSheetKpis,
  fetchLostReasonsReport,
  fetchRedFlagsReport,
  fetchWinLossPatternsReport,
  downloadLostReasonsReportPdf,
  downloadRedFlagsReportPdf,
  fetchPipelineStages,
  createPipelineStage,
  updatePipelineStage,
  fetchLostReasons,
  createLostReason,
  updateLostReason,
  fetchScorecardCriteria,
  createScorecardCriterion,
  updateScorecardCriterion,
  fetchAccounts,
  fetchAccountById,
  createAccount,
  updateAccount,
  deleteAccount,
  fetchAccountTimeline,
  fetchAccountSalesStats,
  fetchAccountPlans,
  fetchAccountPlanOpportunities,
  createAccountPlan,
  updateAccountPlan,
  deleteAccountPlan,
  fetchAccountDuplicates,
  fetchAccountSwot,
  createSwotItem,
  acceptSwotSuggestion,
  dismissSwotSuggestion,
  updateSwotItem,
  deleteSwotItem,
  fetchSwotVersions,
  fetchSwotVersion,
  createSwotVersion,
  mergeAccounts,
  fetchContacts,
  fetchContactById,
  createContact,
  updateContact,
  deleteContact,
  fetchEmailCampaigns,
  fetchEmailCampaignById,
  createEmailCampaign,
  updateEmailCampaign,
  deleteEmailCampaign,
  sendEmailCampaignTest,
  sendEmailCampaignBatch,
  retryEmailCampaignFailed,
  duplicateEmailCampaign,
  fetchCampaignAudience,
  fetchCampaignSuppressions,
  fetchLeads,
  fetchLeadById,
  createLead,
  updateLead,
  deleteLead,
  linkLeadAccount,
  createLeadContact,
  convertLead,
  disqualifyLead,
  promoteLeadToOpportunity,
  fetchOpportunities,
  fetchOpportunityById,
  createOpportunity,
  updateOpportunity,
  fetchOpportunityHealth,
  fetchOpportunityPurchaseStatus,
  linkPurchaseToOpportunity,
  changeOpportunityStage,
  closeOpportunityWon,
  closeOpportunityLost,
  suspendOpportunity,
  fetchBlueSheetByOpportunity,
  createBlueSheet,
  updateBlueSheetGeneral,
  updateBlueSheetBuyingProcess,
  updateBlueSheetStrategy,
  submitBlueSheet,
  approveBlueSheet,
  observeBlueSheet,
  reopenBlueSheet,
  fetchBlueSheetVersions,
  fetchBlueSheetCompleteness,
  fetchReviewComments,
  createReviewComment,
  resolveReviewComment,
  downloadBlueSheetPdf,
  fetchBuyingInfluences,
  createBuyingInfluence,
  updateBuyingInfluence,
  deleteBuyingInfluence,
  fetchWinResults,
  createWinResult,
  updateWinResult,
  deleteWinResult,
  fetchCompetitors,
  createCompetitor,
  updateCompetitor,
  deleteCompetitor,
  fetchCompetitivePreferences,
  upsertCompetitivePreference,
  fetchStrengths,
  createStrength,
  updateStrength,
  deleteStrength,
  fetchRedFlags,
  createRedFlag,
  updateRedFlag,
  deleteRedFlag,
  acceptRedFlag,
  fetchElementRedFlags,
  toggleElementRedFlag,
  fetchBlueSheetScorecard,
  saveBlueSheetScorecard,
  fetchActionItems,
  createActionItem,
  updateActionItem,
  completeActionItem,
  deleteActionItem,
  fetchActivities,
  createActivity,
  updateActivity,
  completeActivity,
  deleteActivity,
  fetchDocuments,
  createDocument,
  uploadDocument,
  deleteDocument,
  fetchNotes,
  createNote,
  updateNote,
  deleteNote,
};

export default crmFamApi;
