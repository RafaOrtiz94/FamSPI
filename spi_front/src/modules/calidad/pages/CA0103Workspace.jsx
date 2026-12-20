import React from "react";
import { FiAlertTriangle, FiCheckSquare, FiClipboard, FiPackage, FiShield, FiUserCheck } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-03 Buenas prácticas de almacenamiento (V09).
 * Inspecciones (6.4.1 c y 6.4.6): autoinspección mensual BPADT (F.CA-02) e inspección mensual de instalaciones.
 * Controles de seguridad (6.4.8–6.4.12): extintores, botiquines, detectores de humo, vías de evacuación e
 *   iluminación de emergencia cada mes; punto de hidratación cada 15 días.
 * Uniformes y EPP (6.4.5 f-g, Anexo 2): entrega anual con acta firmada.
 */
const CONTROLS = {
  extintores: { label: "Extintores", days: 31 },
  botiquines: { label: "Botiquines", days: 31 },
  detectores: { label: "Detectores de humo", days: 31 },
  evacuacion: { label: "Vías de evacuación", days: 31 },
  iluminacion: { label: "Iluminación de emergencia", days: 31 },
  hidratacion: { label: "Punto de hidratación", days: 15 },
};
const INSPECTION = { autoinspeccion: "Autoinspección BPADT", instalaciones: "Estado de instalaciones" };
const AREA = { todas: "Todas las áreas", recepcion: "Recepción", cuarentena: "Cuarentena", aprobado: "Aprobado", rechazado: "Rechazado", devoluciones: "Devoluciones y retiro", despacho: "Despacho", cadena_frio: "Cadena de frío", oficina: "Oficina" };
const today = () => new Date().toLocaleDateString("en-CA"); // AAAA-MM-DD local
const daysSince = (iso) => Math.floor((new Date(`${today()}T00:00:00`) - new Date(`${iso}T00:00:00`)) / 86400000);
const lastOf = (list, pred) => (list || []).filter(pred).map((r) => r.fecha).filter(Boolean).sort().pop();
const overdueControls = (controls) =>
  Object.entries(CONTROLS).filter(([key, c]) => {
    const last = lastOf(controls, (r) => r.control === key);
    return !last || daysSince(last) > c.days;
  }).map(([, c]) => c.label);

const presentation = {
  eyebrow: "CA-01-03 · Calidad",
  title: "Buenas prácticas de almacenamiento",
  subtitle: "Autoinspecciones e inspecciones mensuales, los controles de seguridad de la bodega y la entrega de uniformes y equipos de protección.",
  icon: FiShield,
  accents: [FiClipboard, FiCheckSquare, FiPackage],
  chips: (d) => {
    const late = overdueControls(d.control);
    return [late.length ? { icon: FiAlertTriangle, label: late.length === 1 ? `Falta revisar: ${late[0]}` : `${late.length} controles sin revisar a tiempo` } : null];
  },
  indicators: (d) => {
    const month = today().slice(0, 7);
    const selfDone = (d.inspeccion || []).some((r) => r.tipo === "autoinspeccion" && String(r.fecha).startsWith(month));
    const late = overdueControls(d.control);
    const total = Object.keys(CONTROLS).length;
    return [
      { label: "Autoinspección del mes", value: selfDone ? "Hecha" : "Pendiente", hint: "Una vez al mes (F.CA-02)", icon: FiClipboard, tone: selfDone ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600", lane: "inspeccion" },
      { label: "Controles al día", value: `${total - late.length} de ${total}`, hint: late.length ? `Falta: ${late.slice(0, 2).join(", ")}${late.length > 2 ? "…" : ""}` : "Todos revisados a tiempo", icon: FiCheckSquare, tone: late.length ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600", lane: "control" },
      { label: "Hallazgos abiertos", value: (d.inspeccion || []).filter((r) => r.status === "abierta").length + (d.control || []).filter((r) => r.status === "registrado").length, hint: "Inspecciones y controles por corregir", icon: FiAlertTriangle, tone: "bg-rose-50 text-rose-600", lane: "inspeccion" },
      { label: "Actas sin firmar", value: (d.entrega || []).filter((r) => r.status === "entregada").length, hint: "Uniformes y EPP", icon: FiUserCheck, tone: "bg-indigo-50 text-indigo-600", lane: "entrega" },
    ];
  },
  kinds: {
    inspeccion: {
      icon: FiClipboard,
      description: "Personal, instalaciones, almacenamiento, documentación, orden, limpieza y transporte",
      empty: "No hay inspecciones registradas",
      formIntro: "La hace cada mes el personal de Calidad o el Responsable Técnico. Si hay hallazgos, pide acciones inmediatas al responsable del área; sin hallazgos, la inspección queda cerrada.",
      row: (r) => ({
        title: `${INSPECTION[r.tipo] || r.tipo} · ${dateLabel(r.fecha)}`,
        detail: [AREA[r.area], r.inspector].filter(Boolean).join(" · "),
        note: r.hallazgos ? `Hallazgos: ${r.hallazgos}` : "Sin hallazgos",
        link: r.checklist_url,
        tags: [Number(r.no_conformidades) > 0 ? { label: `${r.no_conformidades} no conformidad${Number(r.no_conformidades) === 1 ? "" : "es"}`, tone: "bg-rose-50 text-rose-700", alert: true } : null],
      }),
    },
    control: {
      icon: FiCheckSquare,
      description: "Extintores, botiquines, detectores, evacuación, iluminación e hidratación",
      empty: "No hay controles registrados",
      formIntro: "Registra cada revisión. Si todo está conforme, el control se cierra solo; si hay algo que corregir, queda pendiente hasta que se reponga.",
      row: (r) => ({
        title: `${CONTROLS[r.control]?.label || r.control} · ${dateLabel(r.fecha)}`,
        detail: [r.ubicacion, r.responsable].filter(Boolean).join(" · "),
        note: r.observaciones,
        tags: [r.resultado === "no_conforme" ? { label: "No conforme", tone: "bg-rose-50 text-rose-700", alert: true } : null],
      }),
    },
    entrega: {
      icon: FiUserCheck,
      description: "Entrega anual de uniformes y equipos de protección (Anexo 2)",
      empty: "No hay entregas registradas",
      formIntro: "Gerencia General entrega los uniformes una vez al año. La persona firma el acta y se compromete a usarlos solo en el trabajo y a cuidarlos.",
      row: (r) => ({
        title: `${r.persona}${r.cargo ? ` · ${r.cargo}` : ""}`,
        detail: `Entregado el ${dateLabel(r.fecha)}`,
        note: r.prendas,
        link: r.acta_url,
      }),
    },
  },
};

export default function CA0103Workspace() {
  return <QualityRecordsModule module="CA0103" presentation={presentation} />;
}
