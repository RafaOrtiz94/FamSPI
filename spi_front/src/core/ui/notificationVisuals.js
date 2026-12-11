import {
  FiAlertTriangle,
  FiBell,
  FiBriefcase,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiFileText,
  FiInbox,
  FiInfo,
  FiLayers,
  FiMonitor,
  FiPackage,
  FiShoppingCart,
  FiTarget,
  FiTool,
  FiTruck,
  FiUsers,
} from "react-icons/fi";

/*
 * Cómo se ve cada notificación (campana y Centro de notificaciones), según de dónde viene.
 * Tonos claros de la skill diseno-ui-spi; clases completas para que Tailwind las conserve.
 */

const TONES = {
  blue: "bg-blue-50 text-blue-600",
  sky: "bg-sky-50 text-sky-600",
  indigo: "bg-indigo-50 text-indigo-600",
  cyan: "bg-cyan-50 text-cyan-600",
  emerald: "bg-emerald-50 text-emerald-600",
  amber: "bg-amber-50 text-amber-600",
  rose: "bg-rose-50 text-rose-600",
  teal: "bg-teal-50 text-teal-600",
  slate: "bg-slate-100 text-slate-600",
};

// Orden importa: el primer prefijo que coincide gana.
const BY_SOURCE = [
  ["servicio.cronograma.mantenimiento", FiTool, "emerald", "Mantenimiento"],
  ["servicio.cronograma.capacitacion", FiUsers, "indigo", "Capacitación"],
  ["servicio.cronograma", FiCalendar, "sky", "Cronograma"],
  ["corrective_cases", FiTool, "rose", "Correctivo"],
  ["servicio.withdrawal", FiTruck, "amber", "Retiro de equipo"],
  ["servicio.external_cases", FiTool, "rose", "Caso externo"],
  ["maintenance", FiTool, "emerald", "Mantenimiento"],
  ["private_purchase", FiShoppingCart, "cyan", "Compra privada"],
  ["equipment_purchase", FiPackage, "indigo", "Compra pública"],
  ["business_case", FiBriefcase, "indigo", "Business Case"],
  ["consumable", FiLayers, "teal", "Consumibles"],
  ["crm", FiTarget, "blue", "CRM"],
  ["requests", FiInbox, "indigo", "Solicitudes"],
  ["approvals", FiInbox, "indigo", "Aprobaciones"],
  ["ti_assets", FiMonitor, "slate", "Activos TI"],
  ["attendance", FiClock, "sky", "Asistencia"],
  ["applicants", FiUsers, "emerald", "Talento Humano"],
  ["collaborator", FiUsers, "emerald", "Talento Humano"],
  ["talento", FiUsers, "emerald", "Talento Humano"],
];

const BY_TYPE = {
  alert: [FiAlertTriangle, "amber", "Alerta"],
  error: [FiAlertTriangle, "rose", "Error"],
  task: [FiCheckCircle, "blue", "Tarea"],
  info: [FiInfo, "sky", "Aviso"],
};

const metaValue = (n, key) => n?.meta?.[key] ?? n?.meta?.data?.[key] ?? null;

/** { Icon, tone (clases), area } de una notificación. */
export function notificationVisual(n) {
  const source = String(n?.source || "").trim().toLowerCase();
  if (source.startsWith("permisos_vacaciones") || source.startsWith("vacaciones")) {
    const isVacation = source.startsWith("vacaciones") || String(metaValue(n, "tipo_solicitud") || "").toLowerCase() === "vacaciones";
    return isVacation
      ? { Icon: FiCalendar, tone: TONES.emerald, area: "Vacaciones" }
      : { Icon: FiFileText, tone: TONES.amber, area: "Permisos" };
  }
  const hit = BY_SOURCE.find(([prefix]) => source.startsWith(prefix));
  if (hit) return { Icon: hit[1], tone: TONES[hit[2]], area: hit[3] };
  const [Icon, tone, area] = BY_TYPE[n?.type] || [FiBell, "slate", "General"];
  return { Icon, tone: TONES[tone], area };
}

/** "hace 5 min", "hace 2 h", "ayer 14:30", "12 nov". */
export function relativeTime(value) {
  if (!value) return "";
  const date = new Date(value);
  const diff = (Date.now() - date.getTime()) / 1000;
  if (diff < 60) return "ahora";
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  const time = date.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (dayGroup(value) === "Hoy") return `hace ${Math.floor(diff / 3600)} h`;
  if (dayGroup(value) === "Ayer") return `ayer ${time}`;
  return date.toLocaleDateString("es-EC", { day: "numeric", month: "short", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

/** Grupo por día para listas: Hoy / Ayer / Esta semana / Anteriores. */
export function dayGroup(value) {
  const d = new Date(value);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  const days = Math.round((today - day) / 86400000);
  if (days <= 0) return "Hoy";
  if (days === 1) return "Ayer";
  if (days < 7) return "Esta semana";
  return "Anteriores";
}

export const DAY_GROUPS = ["Hoy", "Ayer", "Esta semana", "Anteriores"];
