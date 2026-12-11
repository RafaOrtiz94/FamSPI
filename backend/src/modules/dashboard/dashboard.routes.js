/**
 * ============================================================
 * 🛣️ Routes: Dashboard (Paneles de Control)
 * ------------------------------------------------------------
 * Define rutas para endpoints de métricas y resúmenes.
 * Todas las rutas requieren autenticación previa.
 * ============================================================
 */

const express = require("express");
const router = express.Router();
const controller = require("./dashboard.controller");
const { verifyToken } = require("../../middlewares/auth");
const { requireRole } = require("../../middlewares/roles");
const { asyncHandler } = require("../../middlewares/asyncHandler");

const COMMERCIAL_DASHBOARD_ROLES = [
  "comercial",
  "jefe_comercial",
  "backoffice_comercial",
  "acp_comercial",
  "analista_comercial",
  "gerencia",
];

// ============================================================
// 📊 DASHBOARD COMERCIAL
// ============================================================
router.get(
  "/comercial/summary",
  verifyToken,
  requireRole(COMMERCIAL_DASHBOARD_ROLES),
  asyncHandler(controller.getCommercialSummary)
);

// Inicio personal (mi mes, mi agenda de hoy, mis clientes; al jefe, su equipo)
router.get(
  "/comercial/me",
  verifyToken,
  requireRole(COMMERCIAL_DASHBOARD_ROLES),
  asyncHandler(controller.getCommercialHome)
);

// Inicio de Gerencia General: "Te toca" (decisiones que solo gerencia toma) + panorama del negocio.
router.get(
  "/gerencia/home",
  verifyToken,
  requireRole(["gerencia", "admin", "administrador"]),
  asyncHandler(controller.getGerenciaHome)
);

// Control gerencial (solo lectura): activos TI, asignaciones, tiempos de Business Case y de consumibles.
const GERENCIA_ROLES = ["gerencia", "admin", "administrador"];
router.get("/gerencia/control/ti-assets", verifyToken, requireRole(GERENCIA_ROLES), asyncHandler(controller.getControlTiAssets));
router.get("/gerencia/control/assignments", verifyToken, requireRole(GERENCIA_ROLES), asyncHandler(controller.getControlAssignments));
router.get("/gerencia/control/business-case-times", verifyToken, requireRole(GERENCIA_ROLES), asyncHandler(controller.getControlBusinessCaseTimes));
router.get("/gerencia/control/consumable-times", verifyToken, requireRole(GERENCIA_ROLES), asyncHandler(controller.getControlConsumableTimes));
router.get("/gerencia/control/crm", verifyToken, requireRole(GERENCIA_ROLES), asyncHandler(controller.getControlCrm));
router.get("/gerencia/control/team", verifyToken, requireRole(GERENCIA_ROLES), asyncHandler(controller.getControlTeam));
router.get("/gerencia/control/team/:userId", verifyToken, requireRole(GERENCIA_ROLES), asyncHandler(controller.getControlTeamPerson));

module.exports = router;
