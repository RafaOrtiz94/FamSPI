import React from "react";
import { FiActivity, FiAlertTriangle, FiCheckCircle, FiGrid, FiShield, FiUsers } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-10 Gestión de riesgos (V04).
 * Matriz F.CA-14: cada riesgo con probabilidad e impacto de 1 a 4; valor = probabilidad × impacto.
 *   Hasta 4 aceptable, 6–8 tolerable (se vigila), 9 o más alto (acciones o CAPA F.CA-15).
 * Revisión anual (7.2.6) con los jefes de área y el Responsable Técnico.
 */
const AREA = { gerencia: "Gerencia general", administrativa: "Administrativa y financiera", calidad: "Calidad", bodega: "Bodega y logística", comercial: "Comercial", servicio: "Servicio técnico", ti: "Tecnología" };
const TYPE = { estrategico: "Estratégico", financiero: "Financiero", operacional: "Operacional", cumplimiento: "Cumplimiento" };
const value = (r) => Number(r.probabilidad || 0) * Number(r.impacto || 0);
const level = (v) =>
  v >= 9 ? { label: `Alto · ${v}`, tone: "bg-rose-50 text-rose-700", alert: true }
    : v >= 5 ? { label: `Tolerable · ${v}`, tone: "bg-amber-50 text-amber-700" }
      : { label: `Aceptable · ${v}`, tone: "bg-emerald-50 text-emerald-700" };
const active = (r) => r.status !== "retirado";
const year = () => new Date().toLocaleDateString("en-CA").slice(0, 4);

const presentation = {
  eyebrow: "CA-01-10 · Calidad",
  title: "Gestión de riesgos",
  subtitle: "La matriz de riesgos por área con su probabilidad, impacto y control, y la revisión anual con los jefes de área.",
  icon: FiShield,
  accents: [FiGrid, FiAlertTriangle, FiUsers],
  chips: (d) => {
    const high = (d.riesgo || []).filter((r) => r.status === "tratamiento").length;
    const reviewed = (d.revision || []).some((r) => String(r.fecha).startsWith(year()));
    return [
      high ? { icon: FiAlertTriangle, label: high === 1 ? "1 riesgo alto sin acciones" : `${high} riesgos altos sin acciones` } : null,
      reviewed ? null : { icon: FiUsers, label: `Falta la revisión ${year()}` },
    ];
  },
  indicators: (d) => {
    const list = (d.riesgo || []).filter(active);
    const reviewed = (d.revision || []).some((r) => String(r.fecha).startsWith(year()));
    return [
      { label: "Riesgos en la matriz", value: list.length, hint: `${new Set(list.map((r) => r.area)).size} áreas`, icon: FiGrid, tone: "bg-sky-50 text-sky-600", lane: "riesgo" },
      { label: "Riesgos altos", value: list.filter((r) => value(r) >= 9).length, hint: "Valor 9 o más", icon: FiAlertTriangle, tone: "bg-rose-50 text-rose-600", lane: "riesgo" },
      { label: "Tolerables", value: list.filter((r) => value(r) >= 5 && value(r) < 9).length, hint: "Se evalúan continuamente", icon: FiActivity, tone: "bg-amber-50 text-amber-600", lane: "riesgo" },
      { label: `Revisión ${year()}`, value: reviewed ? "Hecha" : "Pendiente", hint: "Una vez al año", icon: FiCheckCircle, tone: reviewed ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600", lane: "revision" },
    ];
  },
  kinds: {
    riesgo: {
      icon: FiGrid,
      description: "Identificación, valoración y control de cada riesgo",
      empty: "No hay riesgos en la matriz",
      formIntro: "El Responsable Técnico y el jefe del área identifican el riesgo y lo valoran de 1 a 4. Si el valor llega a 9, el riesgo queda pidiendo acciones hasta que se implementen o pase a CAPA.",
      row: (r) => ({
        title: r.riesgo,
        detail: [AREA[r.area], r.proceso, r.responsable].filter(Boolean).join(" · "),
        note: r.control ? `Control: ${r.control}` : "Sin control definido",
        tags: [level(value(r)), { label: TYPE[r.tipo] || r.tipo, tone: "bg-slate-100 text-slate-700" }, r.documento ? { label: r.documento, tone: "bg-indigo-50 text-indigo-700" } : null],
      }),
    },
    revision: {
      icon: FiUsers,
      description: "Reunión anual de seguimiento de la matriz",
      empty: "No hay revisiones registradas",
      formIntro: "Una vez al año se revisa con los jefes de área si los controles funcionan y si cambió la prioridad de los riesgos.",
      row: (r) => ({ title: `Revisión del ${dateLabel(r.fecha)}`, detail: r.participantes, note: r.conclusiones, link: r.acta_url }),
    },
  },
};

export default function CA0110Workspace() {
  return <QualityRecordsModule module="CA0110" presentation={presentation} />;
}
