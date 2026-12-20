import { lazy } from "react";
import { FiDroplet, FiCheckSquare, FiCalendar, FiUsers, FiShield } from "react-icons/fi";

// Formularios de campo del área (steppers). Se cargan solo al abrirse, para no pesar en el inicio.
// Misma fuente para la agenda, el modal de actividad y la página de Aplicaciones.
export const SERVICE_FORMS = {
  desinfeccion: {
    // Quién lo usa principalmente (Aplicaciones lo destaca para ese rol).
    audience: ["ing_servicio"],
    code: "F.ST-02",
    label: "Desinfección de instrumentos",
    hint: "Antes de intervenir, retirar o trasladar un equipo.",
    Icon: FiDroplet,
    tone: "info",
    maxWidth: "max-w-4xl",
    Component: lazy(() => import("../components/DesinfeccionStepper")),
  },
  verificacion: {
    audience: ["ing_servicio"],
    code: "F.ST-09",
    label: "Verificación de equipos nuevos",
    hint: "Resultados, análisis y evidencia de la instalación.",
    Icon: FiCheckSquare,
    tone: "success",
    maxWidth: "max-w-4xl",
    Component: lazy(() => import("../components/VerificacionStepper")),
  },
  trainingWorkflow: {
    audience: ["esp_app"],
    code: "ST-01-01",
    label: "Entrenamiento guiado",
    hint: "Coordinación, asistencia, evaluación, conformidad y certificado.",
    Icon: FiShield,
    tone: "accent",
    maxWidth: "max-w-7xl",
    Component: lazy(() => import("../components/TrainingWorkflowWorkspace")),
  },
  entrenamiento: {
    audience: ["esp_app"],
    code: "F.ST-04",
    label: "Planificación del entrenamiento",
    hint: "Fechas de entrenamiento con firma de compromiso.",
    Icon: FiCalendar,
    tone: "accent",
    maxWidth: "max-w-4xl",
    Component: lazy(() => import("../components/EntrenamientoStepper")),
  },
  asistencia: {
    audience: ["esp_app"],
    code: "F.ST-05",
    label: "Lista de asistencia",
    hint: "Participantes del entrenamiento y firma digital.",
    Icon: FiUsers,
    tone: "accent",
    maxWidth: "max-w-6xl",
    Component: lazy(() => import("../components/AsistenciaStepper")),
  },
};

// Qué formularios ofrece cada tipo de actividad del cronograma (category del feed).
const FORMS_BY_CATEGORY = {
  maintenance: ["desinfeccion"],
  corrective: ["desinfeccion"],
  withdrawal: ["desinfeccion"],
  inspection: ["verificacion"],
  training: ["trainingWorkflow", "asistencia"],
};
export const formsForCategory = (category) => FORMS_BY_CATEGORY[category] || [];

// Contexto documental del formulario: solo cuando el backend sabe enlazar el documento a ese proceso.
export const formContextFor = (activity) => {
  if (activity?.sourceType === "correctivo" && activity?.sourceId) {
    return { source_type: "corrective_case", source_id: String(activity.sourceId) };
  }
  if (activity?.sourceType === "solicitud_inspeccion" && activity?.sourceId) {
    return { source_type: "commercial_request", source_id: String(activity.sourceId), request_id: activity.sourceId };
  }
  return null;
};

// Datos para precargar: el título del feed trae "Tipo - Cliente".
export const formPrefillFor = (activity) => ({
  client_name: activity?.client || String(activity?.title || "").split(" - ").slice(1).join(" - ") || "",
  responsable: activity?.owner || "",
});
