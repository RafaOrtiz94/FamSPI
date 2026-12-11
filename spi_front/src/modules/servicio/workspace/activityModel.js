import {
  FiClipboard,
  FiTool,
  FiAlertTriangle,
  FiTruck,
  FiBookOpen,
  FiLock,
  FiCalendar,
  FiCheckSquare,
  FiFileText,
  FiServer,
} from "react-icons/fi";
import { registerBcInspectionResult } from "../../../core/api/businessCaseApi";
import { registerInspectionResult } from "../../../core/api/requestsApi";
import { registerPrivatePurchaseSiteInspection } from "../../../core/api/privatePurchasesApi";
import { registerPublicPurchaseSiteInspection } from "../../../core/api/equipmentPurchasesApi";

// Categorías del feed del cronograma (backend: servicio/technicalSchedule.service.js -> category).
export const CATEGORY_META = {
  inspection: { label: "Inspección de ambiente", short: "Inspección", Icon: FiClipboard, tone: "info" },
  maintenance: { label: "Mantenimiento preventivo", short: "Preventivo", Icon: FiTool, tone: "success" },
  corrective: { label: "Caso correctivo", short: "Correctivo", Icon: FiAlertTriangle, tone: "danger" },
  withdrawal: { label: "Retiro de equipo", short: "Retiro", Icon: FiTruck, tone: "warning" },
  training: { label: "Capacitación", short: "Capacitación", Icon: FiBookOpen, tone: "accent" },
  manual: { label: "Bloqueo / actividad", short: "Bloqueo", Icon: FiLock, tone: "neutral" },
};

// Tipos de la cola de acciones (backend: servicio/actionQueue.service.js -> type).
export const QUEUE_META = {
  approval: { label: "Solicitud por decidir", Icon: FiCheckSquare, tone: "warning" },
  withdrawal: CATEGORY_META.withdrawal,
  corrective: CATEGORY_META.corrective,
  preventive_offer: { label: "Oferta preventiva", Icon: FiFileText, tone: "success" },
  external_case: { label: "Caso externo", Icon: FiServer, tone: "info" },
};

export const TONE_STYLE = {
  info: { color: "var(--st-info)", soft: "var(--st-info-soft)" },
  success: { color: "var(--st-success)", soft: "var(--st-success-soft)" },
  danger: { color: "var(--st-danger)", soft: "var(--st-danger-soft)" },
  warning: { color: "var(--st-warning)", soft: "var(--st-warning-soft)" },
  accent: { color: "var(--st-accent)", soft: "var(--st-accent-soft)" },
  neutral: { color: "var(--st-text-muted)", soft: "var(--st-surface-sunken)" },
};

export const categoryOf = (event) => CATEGORY_META[event?.category] || { ...CATEGORY_META.manual, Icon: FiCalendar };
export const queueMetaOf = (item) => QUEUE_META[item?.type] || { label: "Pendiente", Icon: FiCheckSquare, tone: "neutral" };

// F.ST-07 desde el cronograma: a qué API va cada tipo de inspección (source_id = id del proceso).
// allowUpload: solo BC e independientes aceptan el documento firmado como archivo.
const INSPECTION_REGISTRARS = {
  inspeccion_bc: { register: registerBcInspectionResult, allowUpload: true },
  solicitud_inspeccion: { register: registerInspectionResult, allowUpload: true },
  inspeccion_compra_privada: { register: registerPrivatePurchaseSiteInspection, allowUpload: false },
  private_purchase_reinspection: { register: registerPrivatePurchaseSiteInspection, allowUpload: false },
  inspeccion_compra_publica: { register: registerPublicPurchaseSiteInspection, allowUpload: false },
  public_purchase_reinspection: { register: registerPublicPurchaseSiteInspection, allowUpload: false },
};
export const inspectionRegistrarOf = (event) =>
  event?.category === "inspection" && event?.source_id ? INSPECTION_REGISTRARS[event.source_type] || null : null;

// ---- Fechas (claves AAAA-MM-DD en hora local) ----
const pad = (n) => String(n).padStart(2, "0");
export const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const todayKey = () => dateKey(new Date());
export const addDays = (date, days) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};
export const parseKey = (key) => {
  const [y, m, d] = String(key || "").slice(0, 10).split("-").map(Number);
  return y ? new Date(y, m - 1, d) : null;
};
const DAY_FMT = new Intl.DateTimeFormat("es-EC", { weekday: "long", day: "numeric", month: "long" });
const SHORT_FMT = new Intl.DateTimeFormat("es-EC", { weekday: "short", day: "numeric" });
export const formatDayLong = (key) => {
  const date = parseKey(key);
  return date ? DAY_FMT.format(date) : "Sin fecha";
};
export const formatDayShort = (key) => {
  const date = parseKey(key);
  return date ? SHORT_FMT.format(date) : "—";
};
export const relativeDay = (key) => {
  const date = parseKey(key);
  if (!date || Number.isNaN(date.getTime())) return "";
  const diff = Math.round((date - parseKey(todayKey())) / 86400000);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Mañana";
  if (diff === -1) return "Ayer";
  return diff > 1 ? `En ${diff} días` : `Hace ${-diff} días`;
};

export const groupByDay = (events = []) => {
  const map = new Map();
  events.forEach((event) => {
    const key = event.activity_date || "sin-fecha";
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(event);
  });
  return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
};

export const isAvailable = (status) => ["disponible", "available", "on", "true"].includes(String(status || "").toLowerCase());
