// Backoffice comercial se otorga como rol ADICIONAL (users.extra_roles, mig 276) a personas con
// otro rol principal (ej. financiero, operaciones). En BC privados esa persona llena y valida
// reactivos, genera la oferta y recibe esos avisos: para esas acciones actua como
// backoffice_comercial. En todo lo demas (y en BC publicos) conserva su rol principal.
const db = require("../../config/db");

const BACKOFFICE_COMERCIAL = "backoffice_comercial";
// Rol principal con papel propio en el BC: no se sustituye (jefe_ti incluido a proposito).
const OWN_BC_ROLES = Object.freeze([
  "backoffice_comercial",
  "backoffice",
  "acp_comercial",
  "jefe_comercial",
  "jefe_de_comercial",
  "gerencia",
  "gerencia_general",
  "jefe_ti",
  "admin",
  "administrador",
]);
const OWN_BC_ROLE_SET = new Set(OWN_BC_ROLES);

const norm = (value) => String(value || "").trim().toLowerCase();
const mainRoleOf = (user) => norm(user?.role || user?.scope || user?.role_name);
const hasBackofficeComercialExtra = (user) =>
  Array.isArray(user?.extra_roles) && user.extra_roles.some((role) => norm(role) === BACKOFFICE_COMERCIAL);

function isPrivatePurchaseType(value) {
  const raw = norm(value);
  return raw.startsWith("private") || raw === "comodato_privado";
}

function resolveBcActingRole(user, bcPurchaseType) {
  const main = mainRoleOf(user);
  if (!OWN_BC_ROLE_SET.has(main) && hasBackofficeComercialExtra(user) && isPrivatePurchaseType(bcPurchaseType)) {
    return BACKOFFICE_COMERCIAL;
  }
  return main;
}

function actingUser(user, bcPurchaseType) {
  const role = resolveBcActingRole(user, bcPurchaseType);
  return role === mainRoleOf(user) ? user : { ...user, role, main_role: mainRoleOf(user) };
}

// Middleware para rutas /:id/(determinations|consumption-items|offer-workspace) del BC.
async function actAsBackofficeComercialOnPrivateBc(req, res, next) {
  try {
    const user = req.user;
    if (!user || !hasBackofficeComercialExtra(user) || OWN_BC_ROLE_SET.has(mainRoleOf(user))) return next();
    const { rows } = await db.query(
      "SELECT bc_purchase_type FROM equipment_purchase_requests WHERE id::text = $1 LIMIT 1",
      [String(req.params?.id || "")],
    );
    if (rows[0]) req.user = actingUser(user, rows[0].bc_purchase_type);
  } catch (_error) {
    // Sin BC o sin conexion: sigue con su rol principal (el handler decide).
  }
  return next();
}

module.exports = {
  BACKOFFICE_COMERCIAL,
  OWN_BC_ROLES,
  isPrivatePurchaseType,
  resolveBcActingRole,
  actingUser,
  actAsBackofficeComercialOnPrivateBc,
};
