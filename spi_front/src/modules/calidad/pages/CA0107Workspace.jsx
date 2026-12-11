import React from "react";
import { FiAlertTriangle, FiCheckCircle, FiClock, FiMail, FiMessageSquare, FiPhone, FiSearch } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-07 Quejas y reclamos (V07) · F.CA-11.
 * Recepción (correo o teléfono) → evaluación inicial (proceso, responsable, desviación) →
 * investigación (lluvia de ideas / 5 por qué) → acciones con fecha (>72 h: ampliación y aviso al cliente) →
 * verificación y cierre del Responsable Técnico. Si el cliente rechaza las acciones, la queja sigue abierta.
 */
const DEVIATION = { critica: "Crítica", mayor: "Mayor", menor: "Menor" };
const CHANNEL = { correo: "Correo", telefono: "Teléfono", otro: "Otro medio" };
const PROCESS = { comercial: "Comercial", servicio: "Servicio técnico", bodega: "Bodega y logística", operaciones: "Operaciones", calidad: "Calidad", administracion: "Administración", otro: "Otro proceso" };
const today = () => new Date().toLocaleDateString("en-CA"); // AAAA-MM-DD local
const open = (r) => r.status !== "cerrada";
const overdue = (r) => open(r) && r.fecha_limite && r.fecha_limite < today();
const thisSemester = (r) => {
  const d = new Date(r.created_at);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && (d.getMonth() < 6) === (now.getMonth() < 6);
};

const presentation = {
  eyebrow: "CA-01-07 · Calidad",
  title: "Quejas y reclamos",
  subtitle: "Cada queja de un cliente, desde que llega por correo o teléfono hasta que el responsable técnico verifica las acciones y la cierra.",
  icon: FiMessageSquare,
  accents: [FiMail, FiPhone, FiSearch],
  chips: (d) => {
    const late = (d.queja || []).filter(overdue).length;
    const arcsa = (d.queja || []).filter((r) => open(r) && r.notificar_arcsa).length;
    return [
      late ? { icon: FiClock, label: `${late} con plazo vencido` } : null,
      arcsa ? { icon: FiAlertTriangle, label: `${arcsa} por evaluar con ARCSA` } : null,
    ];
  },
  indicators: (d) => {
    const q = d.queja || [];
    return [
      { label: "Abiertas", value: q.filter(open).length, hint: "Sin cerrar", icon: FiMessageSquare, tone: "bg-sky-50 text-sky-600", lane: "queja" },
      { label: "Críticas abiertas", value: q.filter((r) => open(r) && r.desviacion === "critica").length, hint: "Desviación crítica", icon: FiAlertTriangle, tone: "bg-rose-50 text-rose-600", lane: "queja" },
      { label: "Plazo vencido", value: q.filter(overdue).length, hint: "Pasó la fecha límite", icon: FiClock, tone: "bg-amber-50 text-amber-600", lane: "queja" },
      { label: "Cerradas este semestre", value: q.filter((r) => !open(r) && thisSemester(r)).length, hint: "Para el seguimiento semestral", icon: FiCheckCircle, tone: "bg-emerald-50 text-emerald-600", lane: "queja" },
    ];
  },
  kinds: {
    queja: {
      icon: FiMessageSquare,
      description: "Registro F.CA-11: evaluación, causa raíz, acciones y cierre",
      empty: "No hay quejas registradas",
      formIntro: "Registra la queja como llegó. La causa raíz y las acciones se completan después con «Completar datos». Si las acciones pasan de 72 horas, pide la ampliación al Jefe Administrativo y avisa al cliente.",
      row: (r) => ({
        title: `${r.cliente} · ${r.producto_servicio}`,
        detail: [`QR-${String(r.id).padStart(4, "0")}`, dateLabel(r.fecha_recepcion), CHANNEL[r.canal], PROCESS[r.proceso], r.responsable].filter(Boolean).join(" · "),
        note: r.causa_raiz ? `Causa raíz: ${r.causa_raiz}` : r.descripcion,
        tags: [
          { label: `Desviación ${(DEVIATION[r.desviacion] || r.desviacion || "").toLowerCase()}`, tone: r.desviacion === "critica" ? "bg-rose-50 text-rose-700" : r.desviacion === "mayor" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-700", alert: r.desviacion === "critica" },
          r.fecha_limite && open(r) ? { label: `${overdue(r) ? "Venció" : "Vence"} el ${dateLabel(r.fecha_limite)}`, tone: overdue(r) ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-700", alert: overdue(r) } : null,
          r.ampliacion_plazo ? { label: "Plazo ampliado", tone: "bg-indigo-50 text-indigo-700" } : null,
          r.notificar_arcsa ? { label: "Evaluar aviso a ARCSA", tone: "bg-amber-50 text-amber-700", alert: true } : null,
        ],
      }),
    },
  },
};

export default function CA0107Workspace() {
  return <QualityRecordsModule module="CA0107" presentation={presentation} />;
}
