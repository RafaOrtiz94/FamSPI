import React from "react";
import { FiAlertTriangle, FiCheckCircle, FiInbox, FiMail, FiSend, FiUsers } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-13 Comunicación interna y externa (V05).
 * Cada comunicado (Roche QN/MKT/SBN, ARCSA, interno) se revisa, se distribuye a los clientes del producto
 * o al personal y se registra en F.CA-16. Plazo: máximo 10 días hábiles desde que se recibe.
 */
const CLASS = { qn: "QN", mkt: "MKT", sbn: "SBN", arcsa: "Autoridad", otro: "Otro" };
const MEDIUM = { fisico: "Físico", email: "Correo", memorando: "Memorando", cartelera: "Cartelera", telefono: "Teléfono", quipux: "Quipux" };
const AREA = { comercial: "Comercial", servicio: "Servicio técnico", bodega: "Bodega", operaciones: "Operaciones", calidad: "Calidad", administracion: "Administración", finanzas: "Finanzas", ti: "Tecnología", otro: "Otra área" };
const today = () => new Date().toLocaleDateString("en-CA");
// Suma días hábiles (lunes a viernes) a una fecha AAAA-MM-DD.
const addBusinessDays = (iso, days) => {
  const d = new Date(`${iso}T00:00:00`);
  for (let left = days; left > 0;) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) left -= 1;
  }
  return d.toLocaleDateString("en-CA");
};
const deadline = (r) => (r.fecha_recepcion ? addBusinessDays(r.fecha_recepcion, 10) : null);
const overdue = (r) => r.status !== "distribuido" && deadline(r) && deadline(r) < today();

const presentation = {
  eyebrow: "CA-01-13 · Calidad",
  title: "Comunicación interna y externa",
  subtitle: "Los comunicados de proveedores, autoridades y gerencia: a quién se envían, por qué medio y la evidencia de que llegaron.",
  icon: FiMail,
  accents: [FiInbox, FiSend, FiUsers],
  chips: (d) => {
    const late = (d.comunicado || []).filter(overdue).length;
    return [late ? { icon: FiAlertTriangle, label: late === 1 ? "1 comunicado pasó los 10 días hábiles" : `${late} comunicados pasaron los 10 días hábiles` } : null];
  },
  indicators: (d) => {
    const list = d.comunicado || [];
    const yr = today().slice(0, 4);
    return [
      { label: "Por revisar", value: list.filter((r) => r.status === "recibido").length, hint: "Recién recibidos", icon: FiInbox, tone: "bg-amber-50 text-amber-600", lane: "comunicado" },
      { label: "En distribución", value: list.filter((r) => r.status === "distribucion").length, hint: "Falta la evidencia", icon: FiSend, tone: "bg-sky-50 text-sky-600", lane: "comunicado" },
      { label: "Fuera de plazo", value: list.filter(overdue).length, hint: "Más de 10 días hábiles", icon: FiAlertTriangle, tone: "bg-rose-50 text-rose-600", lane: "comunicado" },
      { label: "Distribuidos en el año", value: list.filter((r) => r.status === "distribuido" && String(r.fecha_recepcion).startsWith(yr)).length, hint: "Se archivan 6 años", icon: FiCheckCircle, tone: "bg-emerald-50 text-emerald-600", lane: "comunicado" },
    ];
  },
  kinds: {
    comunicado: {
      icon: FiMail,
      description: "Distribución de comunicados (F.CA-16)",
      empty: "No hay comunicados registrados",
      formIntro: "Los de Roche se envían en 2 copias a cada cliente que recibió el producto o lote: una queda con el cliente y la otra vuelve firmada con fecha y hora. Si no se puede entregar en físico, va por correo y se archivan los correos.",
      row: (r) => ({
        title: r.asunto,
        detail: [r.origen, `recibido el ${dateLabel(r.fecha_recepcion)}`, AREA[r.area]].filter(Boolean).join(" · "),
        note: [r.productos, r.destinatarios].filter(Boolean).join(" — "),
        link: r.evidencia_url,
        tags: [
          r.clase ? { label: CLASS[r.clase] || r.clase, tone: "bg-indigo-50 text-indigo-700" } : null,
          { label: r.tipo === "interna" ? "Interna" : "Externa", tone: "bg-slate-100 text-slate-700" },
          MEDIUM[r.medio] ? { label: MEDIUM[r.medio], tone: "bg-sky-50 text-sky-700" } : null,
          r.status !== "distribuido" && deadline(r) ? { label: overdue(r) ? `Venció el ${dateLabel(deadline(r))}` : `Hasta el ${dateLabel(deadline(r))}`, tone: overdue(r) ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700", alert: overdue(r) } : null,
        ],
      }),
    },
  },
};

export default function CA0113Workspace() {
  return <QualityRecordsModule module="CA0113" presentation={presentation} />;
}
