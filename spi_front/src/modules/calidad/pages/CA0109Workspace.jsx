import React from "react";
import { FiActivity, FiCheckCircle, FiClipboard, FiClock, FiRepeat, FiSearch, FiTool } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-09 Acciones correctivas y preventivas (V05).
 * CAPA (F.CA-15): desviaciones críticas o mayores. Código AC/AP/PM + año + secuencial (lo asigna el backend).
 *   Investigar → analizar (5 por qué / Ishikawa) → plan de acción → seguimiento → cierre si fue eficaz;
 *   si no fue eficaz, el Responsable Técnico la marca así y se abre un nuevo desvío.
 * Incidencias (F.CA-25): desviaciones menores, código AAAAMM##. Repetidas más de 3 veces → se escalan a CAPA (7.4).
 * Si quien detecta es el cliente, va por Quejas (CA-01-07), no por aquí.
 */
const TYPE = { AC: "Correctiva", AP: "Preventiva", PM: "Propuesta de mejora" };
const ORIGIN = { auditoria_interna: "Auditoría interna", auditoria_externa: "Auditoría externa", autoinspeccion: "Autoinspección", inspeccion: "Inspección de ente regulador", proceso: "Operación del proceso", incidencia_recurrente: "Incidencia repetida", otro: "Otro origen" };
const PROCESS = { comercial: "Comercial", servicio: "Servicio técnico", bodega: "Bodega y logística", operaciones: "Operaciones", calidad: "Calidad", administracion: "Administración", finanzas: "Finanzas", ti: "Tecnología", otro: "Otro proceso" };
const DONE = new Set(["cerrada", "no_eficaz", "escalada"]);
const today = () => new Date().toLocaleDateString("en-CA"); // AAAA-MM-DD local
const open = (r) => !DONE.has(r.status);
const overdue = (r) => open(r) && r.fecha_compromiso && r.fecha_compromiso < today();
const thisYear = (r) => String(r.created_at || "").slice(0, 4) === today().slice(0, 4);

const presentation = {
  eyebrow: "CA-01-09 · Calidad",
  title: "Acciones correctivas y preventivas",
  subtitle: "Desviaciones de los procedimientos internos: su causa raíz, el plan de acción y la verificación de que no se repitan. Las quejas de clientes van por CA-01-07.",
  icon: FiTool,
  accents: [FiSearch, FiClipboard, FiCheckCircle],
  chips: (d) => {
    const late = (d.capa || []).filter(overdue).length;
    const rec = (d.incidencia || []).filter((r) => open(r) && r.recurrente).length;
    return [
      late ? { icon: FiClock, label: `${late} acción${late === 1 ? "" : "es"} con fecha vencida` } : null,
      rec ? { icon: FiRepeat, label: `${rec} incidencia${rec === 1 ? "" : "s"} repetida${rec === 1 ? "" : "s"}` } : null,
    ];
  },
  indicators: (d) => {
    const capa = d.capa || [];
    const inc = d.incidencia || [];
    const closedYear = capa.filter((r) => ["cerrada", "no_eficaz"].includes(r.status) && thisYear(r));
    const effective = closedYear.filter((r) => r.status === "cerrada").length;
    return [
      { label: "Acciones abiertas", value: capa.filter(open).length, hint: `${capa.filter((r) => open(r) && r.criticidad === "critica").length} críticas`, icon: FiTool, tone: "bg-sky-50 text-sky-600", lane: "capa" },
      { label: "Fecha vencida", value: capa.filter(overdue).length, hint: "Pasó la fecha comprometida", icon: FiClock, tone: "bg-amber-50 text-amber-600", lane: "capa" },
      { label: "Eficacia del año", value: closedYear.length ? `${Math.round((effective / closedYear.length) * 100)} %` : "—", hint: `${effective} de ${closedYear.length} cerradas fueron eficaces`, icon: FiCheckCircle, tone: "bg-emerald-50 text-emerald-600", lane: "capa" },
      { label: "Incidencias abiertas", value: inc.filter(open).length, hint: "Desviaciones menores", icon: FiActivity, tone: "bg-indigo-50 text-indigo-600", lane: "incidencia" },
    ];
  },
  kinds: {
    capa: {
      icon: FiTool,
      description: "Desviaciones críticas o mayores y propuestas de mejora (F.CA-15)",
      empty: "No hay acciones registradas",
      formIntro: "Notifica la desviación al responsable del proceso (con copia a Gerencia y al Responsable Técnico). La causa raíz, el plan y la evidencia se completan después con «Completar datos».",
      row: (r) => ({
        title: `${r.codigo || "Sin código"} · ${r.hallazgo}`,
        detail: [TYPE[r.tipo], PROCESS[r.proceso], ORIGIN[r.origen], dateLabel(r.fecha_deteccion), r.responsable].filter(Boolean).join(" · "),
        note: r.causa_raiz ? `Causa raíz: ${r.causa_raiz}` : r.accion_inmediata ? `Acción inmediata: ${r.accion_inmediata}` : "",
        link: r.evidencia_url,
        tags: [
          { label: r.criticidad === "critica" ? "Crítica" : "Mayor", tone: r.criticidad === "critica" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700", alert: r.criticidad === "critica" },
          r.fecha_compromiso && open(r) ? { label: `${overdue(r) ? "Venció" : "Vence"} el ${dateLabel(r.fecha_compromiso)}`, tone: overdue(r) ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-700", alert: overdue(r) } : null,
          r.status === "no_eficaz" ? { label: "Abre un nuevo desvío", tone: "bg-rose-50 text-rose-700", alert: true } : null,
        ],
      }),
    },
    incidencia: {
      icon: FiActivity,
      description: "Desviaciones menores o incidencias (F.CA-25)",
      empty: "No hay incidencias registradas",
      formIntro: "Problemas o imprevistos que no afectan la calidad del producto o servicio. Si se repiten más de 3 veces en la autoinspección, escálalos a CAPA.",
      row: (r) => ({
        title: `${r.codigo || "Sin código"} · ${r.descripcion}`,
        detail: [PROCESS[r.proceso], dateLabel(r.fecha), r.responsable].filter(Boolean).join(" · "),
        note: r.accion_tomada ? `Acción: ${r.accion_tomada}` : "",
        tags: [r.recurrente ? { label: "Repetida", tone: "bg-amber-50 text-amber-700", alert: true } : null],
      }),
    },
  },
};

export default function CA0109Workspace() {
  return <QualityRecordsModule module="CA0109" presentation={presentation} />;
}
