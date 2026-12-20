export const MODULE_PATH_PREFIXES = [
  { key: "kickoff_2026",  prefixes: ["/dashboard/kickoff"] },
  { key: "famdays",  prefixes: ["/dashboard/famdays"] },
  { key: "ti_workspace",  prefixes: ["/dashboard/ti/workspace"] },
  { key: "ti_reportes",  prefixes: ["/dashboard/ti/workspace/reportes"] },
  { key: "ti_dispositivos", prefixes: ["/dashboard/ti/dispositivos"] },
  { key: "ti_modulos", prefixes: ["/dashboard/ti/modulos"] },
  { key: "ti_casos_externos", prefixes: ["/dashboard/ti/casos-externos"] },
  { key: "talento_colaboradores", prefixes: ["/dashboard/talento-humano/colaboradores"] },
  { key: "talento_gestion", prefixes: ["/dashboard/talento-humano/gestion"] },
  { key: "talento_permisos", prefixes: ["/dashboard/talento-humano/permisos"] },
  { key: "talento_asistencia", prefixes: ["/dashboard/talento-humano/asistencia-reportes"] },
  { key: "auditoria_preparacion", prefixes: ["/dashboard/auditoria/preparacion"] },
  { key: "auditoria", prefixes: ["/dashboard/auditoria"] },
  { key: "comercial_solicitudes", prefixes: ["/dashboard/comercial/solicitudes"] },
  { key: "comercial_clientes", prefixes: ["/dashboard/comercial/clientes", "/dashboard/clientes"] },
  { key: "comercial_planificacion", prefixes: ["/dashboard/comercial/planificacion"] },
  { key: "comercial_aprobacion_planes", prefixes: ["/dashboard/comercial/aprobaciones-planificacion"] },
  { key: "comercial_compras_publicas", prefixes: ["/dashboard/comercial/equipment-purchases"] },
  { key: "comercial_maximos_saldos", prefixes: ["/dashboard/comercial/delivery-ceilings"] },
  { key: "business_case", prefixes: ["/dashboard/business-case"] },
  { key: "workspace_compras", prefixes: ["/dashboard/purchases/workspace"] },
  { key: "work_management", prefixes: ["/dashboard/work-management"] },
  { key: "servicio_cronograma", prefixes: ["/dashboard/servicio-tecnico/cronograma"] },
  { key: "servicio_inspecciones", prefixes: ["/dashboard/servicio-tecnico/inspecciones"] },
  { key: "servicio_correctivos", prefixes: ["/dashboard/servicio-tecnico/correctivos"] },
  { key: "servicio_workspace", prefixes: ["/dashboard/servicio-tecnico/workspace-procedimiento"] },
  { key: "servicio_retiros", prefixes: ["/dashboard/servicio-tecnico/retiros"] },
  { key: "servicio_mantenimientos", prefixes: ["/dashboard/servicio-tecnico/mantenimientos"] },
  { key: "servicio_solicitudes", prefixes: ["/dashboard/servicio-tecnico/solicitudes"] },
  { key: "servicio_disponibilidad", prefixes: ["/dashboard/servicio-tecnico/disponibilidad"] },
  { key: "servicio_capacitaciones", prefixes: ["/dashboard/servicio-tecnico/capacitaciones"] },
  { key: "servicio_equipos", prefixes: ["/dashboard/servicio-tecnico/equipos", "/dashboard/equipos"] },
  { key: "servicio_aprobaciones", prefixes: ["/dashboard/servicio-tecnico/aprobaciones"] },
  { key: "servicio_aplicaciones", prefixes: ["/dashboard/servicio-tecnico/aplicaciones"] },
  { key: "servicio_desinfeccion", prefixes: ["/dashboard/servicio-tecnico/desinfeccion"] },
  { key: "servicio_asistencia", prefixes: ["/dashboard/servicio-tecnico/asistencia"] },
  { key: "servicio_verificacion", prefixes: ["/dashboard/servicio-tecnico/verificacion"] },
  { key: "finanzas_viaticos", prefixes: ["/dashboard/finanzas/viaticos"] },
  { key: "operaciones", prefixes: ["/dashboard/operaciones"] },
  { key: "logistica", prefixes: ["/dashboard/logistica"] },
  { key: "calidad", prefixes: ["/dashboard/calidad"] },

  // Debe mantenerse en sync con backend/src/modules/module-access/moduleAccess.service.js
  { key: "collab_entregas", prefixes: ["/dashboard/collab/entregas"] },
  { key: "collab_resumen", prefixes: ["/dashboard/collab/resumen"] },
  { key: "ti_actas", prefixes: ["/dashboard/ti/actas"] },
  { key: "ti_activos", prefixes: ["/dashboard/ti/activos"] },
  { key: "talento_command_center", prefixes: ["/dashboard/talento-humano/command-center"] },
  { key: "talento_departamentos", prefixes: ["/dashboard/talento-humano/departamentos"] },
  { key: "talento_usuarios", prefixes: ["/dashboard/talento-humano/usuarios"] },
  { key: "talento_solicitudes", prefixes: ["/dashboard/talento-humano/solicitudes"] },
  { key: "talento_workspace_personal", prefixes: ["/dashboard/talento-humano/workspace-personal"] },
  { key: "talento_pruebas_tecnicas", prefixes: ["/dashboard/talento-humano/pruebas-tecnicas"] },
  { key: "talento_reporte_documentacion", prefixes: ["/dashboard/talento-humano/reporte-documentacion"] },
  { key: "capacitaciones", prefixes: ["/dashboard/capacitaciones"] },
  { key: "signatures", prefixes: ["/dashboard/signatures"] },
  { key: "sgd", prefixes: ["/dashboard/sgd"] },
  { key: "backoffice", prefixes: ["/dashboard/backoffice"] },
  { key: "crm_fam", prefixes: ["/dashboard/crm-fam"] },
  { key: "links_interes", prefixes: ["/dashboard/links-interes"] },
  { key: "gerencia", prefixes: ["/dashboard/gerencia"] },
  { key: "finanzas", prefixes: ["/dashboard/finanzas"] },
  { key: "comercial", prefixes: ["/dashboard/comercial"] },
  { key: "ti", prefixes: ["/dashboard/ti"] },
  { key: "talento_humano", prefixes: ["/dashboard/talento-humano"] },

  { key: "inicio", prefixes: ["/dashboard"] },
];

const normalizeModuleCatalog = (moduleCatalog) => {
  if (!Array.isArray(moduleCatalog) || moduleCatalog.length === 0) return MODULE_PATH_PREFIXES;
  return moduleCatalog.map((item) => ({
    key: item?.key,
    prefixes: item?.path_prefixes || item?.prefixes || [],
  }));
};

export const resolveModuleKeyForPath = (pathname = "", moduleCatalog) => {
  let bestKey = null;
  let bestLen = -1;
  for (const item of normalizeModuleCatalog(moduleCatalog)) {
    for (const prefix of item.prefixes || []) {
      if (String(pathname).startsWith(prefix) && prefix.length > bestLen) {
        bestKey = item.key;
        bestLen = prefix.length;
      }
    }
  }
  return bestKey;
};

export const buildModuleAccessMap = (moduleAccess = []) => {
  const map = new Map();
  for (const row of moduleAccess || []) {
    map.set(String(row.module_key || "").toLowerCase(), Boolean(row.is_enabled));
  }
  return map;
};

export const isPathEnabledForUser = ({ pathname, moduleAccess, moduleCatalog }) => {
  const key = resolveModuleKeyForPath(pathname, moduleCatalog);
  if (!key) return true;
  const map = buildModuleAccessMap(moduleAccess);
  if (!map.has(key)) return true;
  return map.get(key);
};

// ── Global status helpers ─────────────────────────────────────────────────────

export const buildGlobalStatusMap = (moduleGlobalStatus = []) => {
  const map = new Map();
  for (const row of moduleGlobalStatus || []) {
    map.set(String(row.module_key || '').toLowerCase(), {
      stage:        row.stage || 'production',
      in_whitelist: Boolean(row.in_whitelist),
    });
  }
  return map;
};

// Returns { stage, in_whitelist } for a path. stage defaults to 'production' if unknown.
export const getModuleStatusForPath = ({ pathname, moduleGlobalStatus, moduleCatalog }) => {
  const key = resolveModuleKeyForPath(pathname, moduleCatalog);
  if (!key) return { stage: 'production', in_whitelist: false };
  const map = buildGlobalStatusMap(moduleGlobalStatus);
  return map.get(key) || { stage: 'production', in_whitelist: false };
};

// Módulos cuya etapa aplica también a TI (pedido 2026-12-15: el SGD en construcción lo ven todos).
const NO_TI_BYPASS = new Set(["sgd"]);

// Returns true if the user should see the "under construction" page
export const isModuleUnderConstruction = ({ pathname, moduleGlobalStatus, moduleCatalog, isTiAdmin = false }) => {
  const key = resolveModuleKeyForPath(pathname, moduleCatalog);
  if (isTiAdmin && !NO_TI_BYPASS.has(key)) return false; // TI always passes through, salvo estos módulos
  const { stage, in_whitelist } = getModuleStatusForPath({ pathname, moduleGlobalStatus, moduleCatalog });
  if (stage === 'construction') return true;
  if (stage === 'testing' && !in_whitelist) return true;
  return false;
};
