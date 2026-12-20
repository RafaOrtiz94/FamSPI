// Piezas compartidas del SGD: etiquetas, tonos y plazos (mismos estados que backend/src/modules/sgd/sgd.service.js).
export const STATUS = {
  borrador: { label: "En elaboración", chip: "border-sky-200 bg-sky-50 text-sky-700" },
  revision: { label: "En revisión", chip: "border-amber-200 bg-amber-50 text-amber-700" },
  correccion: { label: "En corrección", chip: "border-rose-200 bg-rose-50 text-rose-700" },
  aprobacion: { label: "En aprobación", chip: "border-indigo-200 bg-indigo-50 text-indigo-700" },
  firmas: { label: "En firmas", chip: "border-blue-200 bg-blue-50 text-blue-700" },
  vigente: { label: "Vigente", chip: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  obsoleto: { label: "Obsoleto", chip: "border-slate-200 bg-slate-50 text-slate-600" },
  anulado: { label: "Anulado", chip: "border-slate-200 bg-slate-50 text-slate-600" },
};
export const statusOf = (s) => STATUS[s] || { label: s || "—", chip: "border-slate-200 bg-slate-50 text-slate-600" };

export const OPEN = new Set(["borrador", "revision", "correccion", "aprobacion", "firmas"]);

export const AREAS = [
  { value: "CA", label: "CA · Calidad" },
  { value: "BO", label: "BO · Bodega" },
  { value: "ST", label: "ST · Servicio Técnico" },
  { value: "RH", label: "RH · Talento Humano" },
  { value: "AD", label: "AD · Adquisiciones y Compras" },
  { value: "VE", label: "VE · Ventas" },
  { value: "CP", label: "CP · Compras Públicas" },
  { value: "TI", label: "TI · Tecnología" },
];

export const DOC_TYPES = [
  { value: "procedimiento", label: "Procedimiento (SOP)" },
  { value: "protocolo", label: "Protocolo" },
  { value: "instructivo", label: "Instructivo" },
  { value: "manual", label: "Manual" },
  { value: "registro", label: "Registro / formato" },
  { value: "externo", label: "Documento externo" },
  { value: "otro", label: "Otro" },
];

export const SLA_TEXT = { revision: "48 h laborables", correccion: "24 h laborables", aprobacion: "48 h laborables" };

export const ACTION_TEXT = {
  borrador: "Termina de elaborarlo y envíalo a revisión",
  revision: "Revísalo y deja tus observaciones",
  correccion: "Atiende las observaciones y envíalo a aprobación",
  aprobacion: "Apruébalo o devuélvelo con observaciones",
};

const fmt = new Intl.DateTimeFormat("es-EC", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Guayaquil" });
export const formatDate = (value) => (value ? fmt.format(new Date(value)) : "");

export function dueInfo(dueAt, now = Date.now()) {
  if (!dueAt) return null;
  const ms = new Date(dueAt).getTime() - now;
  const abs = Math.abs(ms);
  const span = abs < 3600000 ? `${Math.max(1, Math.round(abs / 60000))} min` : abs < 172800000 ? `${Math.round(abs / 3600000)} h` : `${Math.round(abs / 86400000)} días`;
  return { overdue: ms < 0, text: ms < 0 ? `Vencido hace ${span}` : `Vence ${formatDate(dueAt)}`, short: ms < 0 ? "Vencido" : `en ${span}` };
}

export function responsibleName(row) {
  if (row.status === "revision") return row.reviewer_name;
  if (row.status === "aprobacion") return row.approver_name;
  if (row.status === "borrador" || row.status === "correccion") return row.author_name;
  return null;
}

// Mismos roles que el servidor: SEE_ALL_ROLES (ver todo, cumplimiento) y QUALITY_MANAGERS (subir existentes, copias, externos).
const SEE_ALL = new Set(["calidad", "jefe_calidad", "gerencia", "gerencia_general", "admin", "administrador"]);
const QUALITY = new Set(["calidad", "jefe_calidad", "admin", "administrador"]);
const rolesOf = (user) => [user?.role, ...(Array.isArray(user?.extra_roles) ? user.extra_roles : [])].filter(Boolean).map((r) => String(r).toLowerCase());
export const canSeeAll = (user) => rolesOf(user).some((r) => SEE_ALL.has(r));
export const isQuality = (user) => rolesOf(user).some((r) => QUALITY.has(r));

// Fechas sin hora (DATE de Postgres): se toma el día tal cual, sin zona horaria.
export const formatDay = (value) => {
  if (!value) return "";
  const [y, m, d] = String(value).slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : "";
};
export const daysUntil = (value) => {
  if (!value) return null;
  const target = new Date(`${String(value).slice(0, 10)}T12:00:00-05:00`).getTime();
  return Math.round((target - Date.now()) / 86400000);
};
export const reviewInfo = (value) => {
  const days = daysUntil(value);
  if (days === null) return null;
  if (days < 0) return { tone: "rose", label: `Revisión vencida (${formatDay(value)})` };
  if (days <= 60) return { tone: "amber", label: `Revisar antes de ${formatDay(value)}` };
  return { tone: "emerald", label: `Próxima revisión ${formatDay(value)}` };
};
export const REVIEW_CHIP = { rose: "border-rose-200 bg-rose-50 text-rose-700", amber: "border-amber-200 bg-amber-50 text-amber-700", emerald: "border-emerald-100 bg-emerald-50 text-emerald-700" };
export const ARCHIVE_MODES = [
  { value: "fisico", label: "Físico" }, { value: "electronico", label: "Electrónico" }, { value: "ambos", label: "Físico y electrónico" },
];
