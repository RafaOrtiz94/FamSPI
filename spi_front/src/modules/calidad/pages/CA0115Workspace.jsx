import React from "react";
import { FiAlertTriangle, FiCalendar, FiCheckCircle, FiClipboard, FiFlag, FiSearch } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-15 Auditorías internas y externas (V02).
 * Auditorías e inspecciones: internas (anuales, el auditor no revisa su propia área), de clientes,
 *   proveedores, acreditación y gubernamentales (ARCSA: 90 días para solventar). Informe F.CA-22 en máx. 15 días.
 * Plan de acción F.CA-23: un hallazgo por fila, con responsable y fecha; si no se cumple al 100 % se reagenda.
 */
const TYPE = { interna: "Auditoría interna", cliente: "Auditoría de cliente", proveedor: "Auditoría de proveedor", acreditacion: "Acreditación", arcsa: "Inspección ARCSA", gubernamental: "Inspección gubernamental" };
const CLASS = { observacion: "Observación", menor: "NC menor", mayor: "NC mayor", critica: "NC crítica", recomendacion: "Recomendación" };
const today = () => new Date().toLocaleDateString("en-CA");
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };
const lateFinding = (r) => r.status === "abierto" && r.fecha_compromiso < today();
// ARCSA da 90 días para solventar las no conformidades.
const arcsaLimit = (r) => (r.tipo === "arcsa" && ["realizada", "plan"].includes(r.status) ? addDays(r.fecha, 90) : null);

const presentation = {
  eyebrow: "CA-01-15 · Calidad",
  title: "Auditorías internas y externas",
  subtitle: "Las auditorías internas, de clientes y proveedores, las inspecciones de la ARCSA y el plan de acción de cada hallazgo.",
  icon: FiSearch,
  accents: [FiClipboard, FiFlag, FiCalendar],
  chips: (d) => {
    const yr = today().slice(0, 4);
    const internal = (d.auditoria || []).some((r) => r.tipo === "interna" && String(r.fecha).startsWith(yr));
    const late = (d.hallazgo || []).filter(lateFinding).length;
    return [
      late ? { icon: FiAlertTriangle, label: late === 1 ? "1 hallazgo pasó su fecha" : `${late} hallazgos pasaron su fecha` } : null,
      internal ? null : { icon: FiCalendar, label: `Falta programar la auditoría interna ${yr}` },
    ];
  },
  indicators: (d) => {
    const aud = d.auditoria || [];
    const findings = d.hallazgo || [];
    const yr = today().slice(0, 4);
    return [
      { label: "Auditorías del año", value: aud.filter((r) => String(r.fecha).startsWith(yr)).length, hint: `${aud.filter((r) => r.status === "programada").length} programadas`, icon: FiClipboard, tone: "bg-sky-50 text-sky-600", lane: "auditoria" },
      { label: "Sin plan de acción", value: aud.filter((r) => r.status === "realizada").length, hint: "Auditorías realizadas", icon: FiFlag, tone: "bg-amber-50 text-amber-600", lane: "auditoria" },
      { label: "Hallazgos abiertos", value: findings.filter((r) => r.status === "abierto").length, hint: `${findings.filter((r) => ["mayor", "critica"].includes(r.clase) && r.status === "abierto").length} mayores o críticos`, icon: FiAlertTriangle, tone: "bg-rose-50 text-rose-600", lane: "hallazgo" },
      { label: "Hallazgos cumplidos", value: findings.filter((r) => r.status === "cumplido").length, hint: `de ${findings.length} en total`, icon: FiCheckCircle, tone: "bg-emerald-50 text-emerald-600", lane: "hallazgo" },
    ];
  },
  kinds: {
    auditoria: {
      icon: FiClipboard,
      description: "Auditorías e inspecciones, programadas o sin anuncio",
      empty: "No hay auditorías registradas",
      formIntro: "Pide la agenda cuanto antes y compártela con los jefes de área. El auditor se identifica y va acompañado siempre. Sin hallazgos, la auditoría es satisfactoria; con hallazgos, cada jefe presenta su plan de acción.",
      row: (r) => {
        const limit = arcsaLimit(r);
        return {
          title: `${TYPE[r.tipo] || r.tipo} · ${dateLabel(r.fecha)}`,
          detail: [r.auditor, r.sin_anuncio ? "Sin anuncio" : ""].filter(Boolean).join(" · "),
          note: r.resultado || r.alcance,
          link: r.informe_url,
          tags: [limit ? { label: `Solventar hasta el ${dateLabel(limit)}`, tone: limit < today() ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700", alert: limit < today() } : null],
        };
      },
    },
    hallazgo: {
      icon: FiFlag,
      description: "Plan de acción post-auditoría (F.CA-23)",
      empty: "No hay hallazgos registrados",
      formIntro: "Registra cada hallazgo con su acción, el jefe responsable y la fecha. Si no se cumple al 100 %, cambia la fecha con «Completar datos».",
      row: (r) => ({
        title: r.descripcion,
        detail: [r.parent ? `${TYPE[r.parent.tipo] || r.parent.tipo} del ${dateLabel(r.parent.fecha)}` : "", r.responsable, `hasta el ${dateLabel(r.fecha_compromiso)}`].filter(Boolean).join(" · "),
        note: r.accion,
        tags: [
          { label: CLASS[r.clase] || r.clase, tone: ["mayor", "critica"].includes(r.clase) ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700" },
          lateFinding(r) ? { label: "Vencido", tone: "bg-rose-50 text-rose-700", alert: true } : null,
        ],
      }),
    },
  },
};

export default function CA0115Workspace() {
  return <QualityRecordsModule module="CA0115" presentation={presentation} />;
}
