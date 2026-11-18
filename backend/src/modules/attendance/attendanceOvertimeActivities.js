// Traduce una fila de auditoria.logs a una frase corta en lenguaje de negocio, con el modulo al que pertenece.
// Devuelve null cuando la accion no describe trabajo: telemetria de la interfaz o intentos fallidos.
//
// Entrada: { modulo, accion, descripcion, datos_nuevos }. `descripcion` es "METODO ruta (estado)".
// Salida: { label: "Business Case", text: "registro valores de inversion" } (sin identificadores internos).

const MODULE_LABELS = {
  "business-case": "Business Case",
  "crm-fam": "CRM Fam",
  "signature-workflows": "Firmas de documentos",
  "ti-assets": "Activos de TI",
  "support-tickets": "Tickets de soporte",
  "collab-deliveries": "Entregas a colaboradores",
  collaborators: "Colaboradores",
  permisos: "Permisos",
  vacaciones: "Vacaciones",
  mantenimientos: "Mantenimientos",
  requests: "Solicitudes",
  equipment_purchases: "Compras de equipos",
  "equipment-purchases": "Compras de equipos",
  client_requests: "Solicitudes de clientes",
  "process-notes": "Notas de proceso",
  gmail_context: "Correo",
  "gmail-context": "Correo",
};

// Cada regla: [modulo, patron sobre la ruta sin prefijo, funcion que arma la frase]. La primera que coincide gana.
const RULES = [
  ["business-case", /observability\//, () => null],
  ["business-case", /investments\/values\/sync-sheet/i, () => "actualizo la hoja de inversiones"],
  ["business-case", /investments\/selections/i, () => "selecciono inversiones"],
  ["business-case", /investments\/values/i, () => "registro valores de inversion"],
  ["business-case", /sheets\/generate/i, () => "genero la hoja de oferta"],
  ["business-case", /pricing-lab/i, () => "simulo precios"],
  ["business-case", /^POST\s+business-case\/\d+\b/i, () => "creo un Business Case"],
  ["business-case", /business-case\//i, () => "trabajo en una oferta"],
  ["crm-fam", /opportunities\/[^/\s]+\/stage/i, () => "cambio la etapa de una oportunidad"],
  ["crm-fam", /blue-sheet/i, () => "actualizo una ficha de oportunidad"],
  ["crm-fam", /accounts\/[^/\s]+\/plans/i, () => "gestiono el plan de una cuenta"],
  ["crm-fam", /accounts\//i, () => "actualizo datos de una cuenta"],
  ["crm-fam", /email-campaigns/i, () => "gestiono campanas de correo"],
  ["equipment-purchases", /compliance\/procedure/i, () => "actualizo el cumplimiento de una compra"],
  ["gmail-context", /communications\/[^/\s]+\/link/i, () => "vinculo correos a registros"],
  ["gmail_context", /^/, (m, row) => (row.accion === "link" || row.accion === "register" ? "vinculo correos a registros" : null)],
  ["client_requests", /^/, () => "reviso solicitudes de clientes"],
  ["process-notes", /^/, () => "registro notas de proceso"],
  ["signature-workflows", /validate-signer-profiles/i, () => "valido firmantes"],
  ["signature-workflows", /^/, () => "firmo documentos"],
  ["support-tickets", /support-tickets\/(\d+)/i, (m, row) => {
    // resuelto/cerrado ya se listan aparte con su titulo.
    if (["resuelto", "cerrado"].includes(row.datos_nuevos?.status)) return null;
    return `actualizo el ticket TK-${String(m[1]).padStart(6, "0")}`;
  }],
  ["ti-assets", /maintenance\/generate/i, () => "genero el plan de mantenimientos"],
  ["ti-assets", /maintenance\/refresh/i, () => "actualizo el cronograma de mantenimientos"],
  ["ti-assets", /maintenance/i, (m, row) => (row.accion === "eliminar" ? "depuro mantenimientos" : "gestiono mantenimientos")],
  ["ti-assets", /reports\/generate/i, () => "genero reportes de activos"],
  ["ti-assets", /ti-assets\/\d+/i, (m, row) => (row.accion === "firmar" ? "firmo actas de activos" : "gestiono activos")],
  ["ti-assets", /^/, (m, row) => (row.accion === "crear" ? "registro un activo" : "gestiono activos")],
  ["permisos", /^/, () => "registro una solicitud de permiso"],
];

function describeAction(row = {}) {
  const accion = String(row.accion || "");
  if (accion.endsWith("_failed") || accion === "idempotent_replay") return null;
  const label = MODULE_LABELS[row.modulo] || row.modulo;
  const route = String(row.descripcion || "").replace(/\/api\/v1\//, " ").replace(/\s+\(\d{3}\)\s*$/, "");
  for (const [modulo, pattern, build] of RULES) {
    if (modulo !== row.modulo) continue;
    const match = pattern.exec(route);
    if (!match) continue;
    const text = build(match, row);
    return text ? { label, text } : null;
  }
  return label ? { label, text: "realizo actividad" } : null;
}

module.exports = { describeAction };
