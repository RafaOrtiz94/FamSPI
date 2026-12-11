const authRoutes = require("../modules/auth/auth.routes");
const requestRoutes = require("../modules/requests/requests.routes");
const approvalRoutes = require("../modules/approvals/approvals.routes");
const finRoutes = require("../modules/finanzas/finanzas.routes");
const hrRoutes = require("../modules/talento_humano/hr.routes");
const auditRoutes = require("../modules/auditoria/audit.routes");
const auditPrepRoutes = require("../modules/audit-prep/auditPrep.routes");
const securityRoutes = require("../modules/security/security.routes");
const managementRoutes = require("../modules/management/management.routes");
const documentsRoutes = require("../modules/documents/documents.routes");
const filesRoutes = require("../modules/files/files.routes");
const servicioRoutes = require("../modules/servicio/servicio.routes");
const technicalApplicationsRoutes = require("../modules/technical-applications/technicalApplications.routes");
const departmentsRoutes = require("../modules/departments/departments.routes");
const usersRoutes = require("../modules/users/users.routes");
const inventarioRoutes = require("../modules/inventario/inventario.routes");
const equipmentManagementRoutes = require("../modules/equipment-management/equipmentManagement.routes");
const attendanceRoutes = require("../modules/attendance/attendance.routes");
const gmailRoutes = require("../modules/gmail/gmail.routes");
const gmailContextRoutes = require("../modules/gmail-context/gmailContext.routes");
const gmailContextAddonRoutes = require("../modules/gmail-context/gmailContextAddon.routes");
const equipmentPurchaseRoutes = require("../modules/equipment-purchases/equipmentPurchases.routes");
const personnelRequestsRoutes = require("../modules/personnel-requests/personnel-requests.routes");
const permisosRoutes = require("../modules/permisos/permisos.routes");
const vacacionesRoutes = require("../modules/vacaciones/vacaciones.routes");
const clientsRoutes = require("../modules/clients/clients.routes");
const schedulesRoutes = require("../modules/schedules/schedules.routes");
const privatePurchasesRoutes = require("../modules/private-purchases/privatePurchases.routes");
const deliveryRequestsRoutes = require("../modules/delivery-requests/deliveryRequests.routes");
const bcAvailabilityRoutes = require("../modules/bc-availability/bcAvailability.routes");
const deliveryCeilingsRoutes = require("../modules/delivery-ceilings/deliveryCeilings.routes");
const publicDeliveryPlansRoutes = require("../modules/public-delivery-plans/publicDeliveryPlans.routes");
const consumableFilesRoutes = require("../modules/consumable-files/consumableFiles.routes");
const productInventoryRoutes = require("../modules/product-inventory/productInventory.routes");
const orgStructureRoutes = require("../modules/org-structure/orgStructure.routes");
const applicantsRoutes = require("../modules/applicants/applicants.routes");
// LEGACY (2026-08-12): Mundial 2026 termino, modulo desactivado. Codigo
// intacto en modules/world-cup-2026 por si se reutiliza en el futuro.
// const worldCup2026Routes = require("../modules/world-cup-2026/worldCup2026.routes");
const {
  businessCaseRoutes,
  equipmentCatalogRoutes,
  determinationsCatalogRoutes,
  calculationTemplatesRoutes,
} = require("../modules/business-case/businessCase.routes");
const notificationsRoutes = require("../modules/notifications/notifications.routes");
const userProfileRoutes = require("../modules/user-profile/userProfile.routes");
const userCertificationsRoutes = require("../modules/user-certifications/userCertifications.routes");
const collaboratorsRoutes = require("../modules/collaborators/collaborators.routes");
const offboardingRoutes = require("../modules/offboarding/offboarding.routes");
const signatureRoutes = require("../modules/signature/signature.routes");
const signatureV1Routes = require("../modules/signature/signature.v1.routes");
const signatureWorkflowsRoutes = require("../modules/signature-workflows/signatureWorkflows.routes");
const processNotesRoutes = require("../modules/process-notes/processNotes.routes");
const businessCaseTemplateVersionsRoutes = require("../modules/business-case/businessCaseTemplateVersions.routes");
const dashboardRoutes = require("../modules/dashboard/dashboard.routes");
const supportTicketsRoutes = require("../modules/support-tickets/supportTickets.routes");
const viaticosRoutes = require("../modules/viaticos/viaticos.routes");
const mantenimientosRoutes = require("../modules/mantenimientos/mantenimientos.routes");
const integrationsRoutes = require("../modules/integrations/integrations.routes");
const crmWebhookRoutes = require("../modules/integrations/crmWebhook.routes");
const externalCasesRoutes = require("../modules/servicio/externalCases.routes");
const calidadRoutes = require("../modules/calidad/ca0101.routes");
const calidadCleaningRoutes = require("../modules/calidad/ca0102.routes");
const calidadGoodPracticesRoutes = require("../modules/calidad/ca0103.routes");
const calidadPestControlRoutes = require("../modules/calidad/ca0104.routes");
const calidadRegistrosRoutes = require("../modules/calidad/registros/registros.routes");
const calidadDocumentManagementRoutes = require("../modules/calidad/ca0105.routes");
const calidadRecallRoutes = require("../modules/calidad/ca0106.routes");
const calidadComplaintsRoutes = require("../modules/calidad/ca0107.routes");
const calidadRefrigeratedRoutes = require("../modules/calidad/ca0108.routes");
const calidadCapaRoutes = require("../modules/calidad/ca0109.routes");
const calidadRiskRoutes = require("../modules/calidad/ca0110.routes");
const calidadSpillRoutes = require("../modules/calidad/ca0111.routes");
const calidadHygieneRoutes = require("../modules/calidad/ca0112.routes");
const calidadCommRoutes = require("../modules/calidad/ca0113.routes");
const calidadQualAreaRoutes = require("../modules/calidad/ca0114.routes");
const calidadAuditRoutes = require("../modules/calidad/ca0115.routes");
const calidadSamplingRoutes = require("../modules/calidad/ca0116.routes");
const calidadTecnoRoutes = require("../modules/calidad/ca0117.routes");
const internalJobsRouter = require("./internalJobs.routes");
const tiAssetsRoutes = require("../modules/ti-assets/tiAssets.routes");
const tiAssetsPublicRoutes = require("../modules/ti-assets/tiAssets.public.routes");
const collabDeliveriesRoutes = require("../modules/collab-deliveries/collabDeliveries.routes");
const moduleAccessRoutes = require("../modules/module-access/moduleAccess.routes");
const rbacAdminRoutes = require("../modules/rbac-admin/rbacAdmin.routes");
const crmCampaignPublicRoutes = require("../modules/crm-fam/crmCampaignPublic.routes");
const kickoffRoutes = require("../modules/kickoff/kickoff.routes");
const famdaysRoutes = require("../modules/famdays/famdays.routes");
const opportunitiesRoutes = require("../modules/opportunities/opportunities.routes");
const hiringPipelineRoutes = require("../modules/hiring-pipeline/hiring-pipeline.routes");
const trainingsRoutes = require("../modules/trainings/trainings.routes");
const crmFamRoutes = require("../modules/crm-fam/crm.routes");
const workManagementRoutes = require("../modules/work-management/workManagement.routes");
const suggestionBoxPublicRoutes = require("../modules/suggestion-box/suggestionBox.public.routes");
const consumableReceiptsPublicRoutes = require("../modules/consumable-files/consumableReceipts.public.routes");
const trainingSurveyPublicRoutes = require("../modules/servicio/fst06Survey.public.routes");
const trainingExamPublicRoutes = require("../modules/servicio/fst08Exam.public.routes");
const applicantsPublicRoutes = require("../modules/applicants/applicants.public.routes");
const suggestionBoxRoutes = require("../modules/suggestion-box/suggestionBox.routes");
const labcontrolBridgeRoutes = require("../modules/labcontrol-bridge/labcontrolBridge.routes");
const erpBridgeRoutes = require("../modules/erp-bridge/erpBridge.routes");

function mountPublicRoutes(app) {
  // Visor de Google simulado: solo existe en el staging local (NODE_ENV=staging + base en localhost).
  if (require("../config/stagingGoogleSim").isLocalStagingSim()) {
    app.use("/api/v1/staging-sim", require("../modules/staging-sim/stagingSim.routes"));
  }
  // API interna para FAM LabControl: sin JWT de usuario; OIDC de cuenta de servicio + HMAC.
  // Apagada salvo LABCONTROL_BRIDGE_ENABLED=true (responde 404).
  app.use("/internal/labcontrol/v1", labcontrolBridgeRoutes);
  // API interna para FAM ERP (ofertas y saldo de contratos) + foto de inventario del agente de Silver. Apagada salvo ERP_BRIDGE_ENABLED=true (404). HMAC.
  app.use("/internal/erp/v1", erpBridgeRoutes);
  app.use("/api/v1/auth", authRoutes);
  // El Add-on no usa JWT de navegador: verifica su propio ID token Google en
  // gmailContextAddonAuth antes de aceptar cualquier dato del correo abierto.
  app.use("/api/v1/gmail-context/addon", gmailContextAddonRoutes);
  app.use("/api/v1/suggestion-box/public", suggestionBoxPublicRoutes);
  // Confirmacion de recepcion de consumibles por el cliente (token del acta, sin JWT).
  app.use("/api/v1/consumable-receipts/public", consumableReceiptsPublicRoutes);
  app.use("/api/v1/training-survey/public", trainingSurveyPublicRoutes);
  app.use("/api/v1/training-exam/public", trainingExamPublicRoutes);
  app.use("/api/v1/ti-assets/public", tiAssetsPublicRoutes);
  // Baja, apertura y clic de campanas CRM: se identifican por token del destinatario, sin JWT.
  app.use("/api/v1/crm-campaigns", crmCampaignPublicRoutes);
  app.use("/api/applicants", applicantsRoutes);
  // Postulacion publica por vacante (token de la solicitud de personal, sin JWT).
  app.use("/api/v1/applicants/public", applicantsPublicRoutes);
  // LEGACY (2026-08-12): Mundial 2026 termino, endpoint desactivado (ver require arriba).
  // app.use("/api/v1/world-cup-2026", worldCup2026Routes);
  // Webhook público de EspoCRM — sin JWT, validado por X-Hook-Secret
  app.use("/api/v1/integrations/crm/webhook", crmWebhookRoutes);
}

function mountPrivateRoutes(app) {
  app.use("/api/v1/requests", requestRoutes);
  app.use("/api/v1/approvals", approvalRoutes);
  app.use("/api/v1/finanzas", finRoutes);
  app.use("/api/v1/talento-humano", hrRoutes);
  app.use("/api/v1/departments", departmentsRoutes);
  app.use("/api/v1/auditoria", auditRoutes);
  app.use("/api/v1/audit-prep", auditPrepRoutes);
  app.use("/api/v1/security", securityRoutes);
  app.use("/api/v1/management", managementRoutes);
  app.use("/api/v1/documents", documentsRoutes);
  app.use("/api/v1/files", filesRoutes);
  app.use("/api/v1/servicio", servicioRoutes);
  app.use("/api/v1/technical-applications", technicalApplicationsRoutes);
  // Debe montarse ANTES de /api/v1/business-case: ese router tiene una ruta
  // GET /:id que espera un UUID -- si va primero, intercepta
  // "/business-case/template-versions" tratando "template-versions" como id
  // y revienta con "invalid input syntax for type uuid".
  app.use("/api/v1/business-case/template-versions", businessCaseTemplateVersionsRoutes);
  app.use("/api/v1/business-case", businessCaseRoutes);
  app.use("/api/v1/equipment-catalog", equipmentCatalogRoutes);
  app.use("/api/v1/determinations-catalog", determinationsCatalogRoutes);
  app.use("/api/v1/calculation-templates", calculationTemplatesRoutes);
  app.use("/api/v1/mantenimientos", mantenimientosRoutes);
  app.use("/api/v1/integrations", integrationsRoutes);
  app.use("/internal/integration", integrationsRoutes);
  app.use("/api/v1/servicio/external-cases", externalCasesRoutes);
app.use("/api/v1/calidad/registros", calidadRegistrosRoutes); // registros comunes CA-01-xx (tabla calidad_registros)
app.use("/api/v1/calidad", calidadRoutes);
  app.use("/api/v1/calidad/cleaning", calidadCleaningRoutes);
  app.use("/api/v1/calidad/buenas-practicas", calidadGoodPracticesRoutes);
  app.use("/api/v1/calidad/pest-control", calidadPestControlRoutes); // CA-01-04: existia pero no estaba montada (la pantalla recibia 404)
  app.use("/api/v1/calidad/documentos", calidadDocumentManagementRoutes);
  app.use("/api/v1/calidad/recall", calidadRecallRoutes);
  app.use("/api/v1/calidad/quejas", calidadComplaintsRoutes);
  app.use("/api/v1/calidad/refrigerados", calidadRefrigeratedRoutes);
app.use("/api/v1/calidad/capa", calidadCapaRoutes);
  app.use("/api/v1/calidad/riesgos", calidadRiskRoutes);
  app.use("/api/v1/calidad/incidentes", calidadSpillRoutes);
  app.use("/api/v1/calidad/higiene", calidadHygieneRoutes);
  app.use("/api/v1/calidad/comunicaciones", calidadCommRoutes);
  app.use("/api/v1/calidad/areas-calificadas", calidadQualAreaRoutes);
  app.use("/api/v1/calidad/auditorias", calidadAuditRoutes);
  app.use("/api/v1/calidad/muestreo", calidadSamplingRoutes);
  app.use("/api/v1/calidad/tecnovigilancia", calidadTecnoRoutes);
  app.use("/api/v1/users", usersRoutes);
  app.use("/api/v1/collaborators", collaboratorsRoutes);
  app.use("/api/v1/offboarding", offboardingRoutes);
  app.use("/api/v1/inventario", inventarioRoutes);
  app.use("/api/v1/equipment-management", equipmentManagementRoutes);
  app.use("/api/v1/attendance", attendanceRoutes);
  // Alias for iPhone shortcuts and Spanish-speaking users
  app.use("/asistencia", attendanceRoutes);
  app.use("/api/v1/gmail", gmailRoutes);
  app.use("/api/v1/gmail-context", gmailContextRoutes);
  app.use("/api/v1/equipment-purchases", equipmentPurchaseRoutes);
  app.use("/api/v1/private-purchases", privatePurchasesRoutes);
  app.use("/api/v1/delivery-ceilings", deliveryCeilingsRoutes);
  app.use("/api/v1/delivery-requests", deliveryRequestsRoutes);
  app.use("/api/v1/bc-availability", bcAvailabilityRoutes);
  app.use("/api/v1/public-delivery-plans", publicDeliveryPlansRoutes);
  app.use("/api/v1/consumable-files", consumableFilesRoutes);
  app.use("/api/v1/product-inventory", productInventoryRoutes);
  app.use("/api/v1/org-structure", orgStructureRoutes);
  app.use("/api/v1/personnel-requests", personnelRequestsRoutes);
  app.use("/api/v1/permisos", permisosRoutes);
  app.use("/api/v1/vacaciones", vacacionesRoutes);
  app.use("/api/v1/clients", clientsRoutes);
  app.use("/api/v1/schedules", schedulesRoutes);
  app.use("/api/v1/notifications", notificationsRoutes);
  app.use("/api/v1/dashboard", dashboardRoutes);
  app.use("/api/v1/support-tickets", supportTicketsRoutes);
  app.use("/api/v1/ti-assets", tiAssetsRoutes);
  app.use("/api/v1/collab-deliveries", collabDeliveriesRoutes);
  app.use("/api/v1/module-access", moduleAccessRoutes);
  app.use("/api/v1/rbac", rbacAdminRoutes);
  app.use("/api/v1/kickoff", kickoffRoutes);
  app.use("/api/v1/famdays", famdaysRoutes);
  app.use("/api/v1/famsheets", opportunitiesRoutes);
  app.use("/api/v1/opportunities", opportunitiesRoutes);
  app.use("/api/v1/hiring-pipeline", hiringPipelineRoutes);
  app.use("/api/v1/trainings", trainingsRoutes);
  app.use("/api/v1/crm-fam", crmFamRoutes);
  app.use("/api/v1/work-management", workManagementRoutes);
  app.use("/api/v1/suggestion-box", suggestionBoxRoutes);
  app.use("/api/v1/viaticos", viaticosRoutes);
  app.use("/internal/jobs", internalJobsRouter);
  app.use("/api/v1/users/me/profile", userProfileRoutes);
  app.use("/api/v1/users", userCertificationsRoutes);
  app.use("/api/v1/signature", signatureV1Routes);
  app.use("/api/v1/signature-workflows", signatureWorkflowsRoutes);
  app.use("/api/v1/process-notes", processNotesRoutes);
  app.use("/api", signatureRoutes);
}

module.exports = {
  mountPublicRoutes,
  mountPrivateRoutes,
};
