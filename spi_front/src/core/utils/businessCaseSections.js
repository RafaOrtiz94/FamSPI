// Unica fuente de las etiquetas legibles de seccion del Business Case --
// antes vivian solo dentro de BusinessCaseWorkspace.jsx (SECTION_LABELS) y
// otros puntos (CaseHeader.jsx, modales de reapertura) mostraban el id crudo
// (ej. "general", "investment_values_fin") o una heuristica debil
// (replace(/_/g, " ")) en vez de reusar el mismo diccionario.
export const SECTION_LABELS = {
  general: "Datos generales",
  lab: "Entorno del laboratorio",
  laboratory_environment: "Entorno del laboratorio",
  requirement: "Condiciones del BC",
  equipment: "Equipamiento",
  lis: "Integración LIS",
  determinations: "Determinaciones",
  investments: "Inversiones",
  investment_values: "Precios de inversiones",
  investment_values_op: "Precio operativo",
  investment_values_fin: "Precio financiero",
  consumption_export: "Resumen",
  offer_workspace: "Oferta comercial",
  dispatch_workspace: "Cantidades máximas",
  feasibility: "Factibilidad",
};

export const getSectionLabel = (sectionId) => SECTION_LABELS[sectionId] || String(sectionId || "Seccion");
