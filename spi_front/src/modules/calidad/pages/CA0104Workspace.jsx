import React from "react";
import { FiAlertTriangle, FiCalendar, FiClock, FiDroplet, FiMapPin, FiTruck, FiHome } from "react-icons/fi";
import QualityModuleWorkspace, { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-04 Control de plagas (procedimiento V09).
 * - Visitas: bodega 4 al año (2 proveedor externo + 2 control interno), camioneta 2 al año (7.2.4).
 *   En cada una se revisa lámpara, trampas y ausencia de plagas; el responsable técnico revisa el informe (7.2.5).
 * - Estaciones: plano de trampas (Anexo 2): estaciones fijas para roedores y lámparas atrapa moscas.
 * - Productos químicos: fichas técnicas / MSDS del proveedor (7.1).
 */
const SITES = [{ value: "bodega", label: "Bodega" }, { value: "camioneta", label: "Camioneta" }];
const VISIT_TYPES = [{ value: "proveedor_externo", label: "Proveedor externo" }, { value: "control_interno", label: "Control interno" }];
const LEVELS = [{ value: "low", label: "Bajo" }, { value: "medium", label: "Medio" }, { value: "high", label: "Alto" }, { value: "critical", label: "Crítico" }];
const label = (list, v) => list.find((o) => o.value === v)?.label || v || "";
const GOAL = { bodega: 4, camioneta: 2 };
const thisYear = (r) => new Date(r.inspection_date || r.created_at).getFullYear() === new Date().getFullYear();
const today = () => new Date().toISOString().slice(0, 10);

const config = {
  code: "ca0104",
  base: "/calidad/pest-control",
  eyebrow: "CA-01-04 · Calidad",
  title: "Control de plagas",
  subtitle: "Visitas del proveedor y controles internos, estaciones del plano y fichas de los productos químicos.",
  icon: FiAlertTriangle,
  accents: [FiCalendar, FiMapPin, FiDroplet],
  chips: (d) => {
    const pest = (d.visitas || []).filter((v) => v.pest_evidence && thisYear(v)).length;
    return [pest ? { icon: FiAlertTriangle, label: `${pest} visita${pest === 1 ? "" : "s"} con indicios de plagas este año` } : null];
  },
  indicators: (d) => {
    const v = (d.visitas || []).filter(thisYear);
    const count = (site) => v.filter((x) => x.site === site).length;
    const pending = ["visitas", "estaciones", "quimicos"].reduce((n, k) => n + (d[k] || []).filter((r) => r.status === "draft" || r.status === "review").length, 0);
    return [
      { label: "Visitas a bodega", value: `${count("bodega")} de ${GOAL.bodega}`, hint: "Este año", icon: FiHome, tone: count("bodega") >= GOAL.bodega ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600", lane: "visitas" },
      { label: "Visitas a camioneta", value: `${count("camioneta")} de ${GOAL.camioneta}`, hint: "Este año", icon: FiTruck, tone: count("camioneta") >= GOAL.camioneta ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600", lane: "visitas" },
      { label: "Con indicios de plagas", value: v.filter((x) => x.pest_evidence).length, hint: "Este año", icon: FiAlertTriangle, tone: "bg-rose-50 text-rose-600", lane: "visitas" },
      { label: "Por revisar", value: pending, hint: "Registros sin aprobar", icon: FiClock, tone: "bg-blue-50 text-blue-600" },
    ];
  },
  lanes: [
    {
      key: "visitas",
      flow: "inspections",
      endpoint: "inspections",
      label: "Visitas",
      singular: "Visita",
      icon: FiCalendar,
      description: "Cada visita del proveedor o control interno, con lo revisado y su informe",
      empty: "Aún no hay visitas registradas",
      formIntro: "Bodega: 2 visitas del proveedor externo y 2 controles internos al año. Camioneta: 2 al año. El responsable técnico revisa el informe.",
      fields: [
        { name: "inspectionDate", label: "Fecha de la visita", type: "date", required: true, default: today },
        { name: "site", label: "Lugar", type: "select", options: SITES, required: true, default: "bodega" },
        { name: "visitType", label: "Tipo de visita", type: "select", options: VISIT_TYPES, required: true, default: "proveedor_externo" },
        { name: "inspectorName", label: "Quién la hizo", required: true, placeholder: "Proveedor o responsable de bodega" },
        { name: "checks", label: "Lo revisado", type: "checks", options: [
          { value: "lampara_ok", label: "Lámpara atrapa moscas funcionando" },
          { value: "trampas_ok", label: "Estaciones para roedores en buen estado" },
          { value: "sin_plagas", label: "Sin presencia de plagas" },
        ] },
        { name: "pestEvidence", label: "Se encontraron indicios de plagas (avisar al responsable técnico)", type: "checkbox" },
        { name: "findings", label: "Hallazgos y acciones", type: "textarea", placeholder: "Qué se encontró y qué se hizo" },
        { name: "reportUrl", label: "Enlace al informe", type: "url", wide: true, placeholder: "https://drive.google.com/…", hint: "Informe del proveedor o del control interno" },
      ],
      toPayload: (f) => ({ ...f, findings: f.findings || null, reportUrl: f.reportUrl || null }),
      row: (r) => ({
        title: `${label(SITES, r.site)} · ${label(VISIT_TYPES, r.visit_type)}`,
        detail: `${dateLabel(r.inspection_date)} · ${r.inspector_name || ""}`,
        note: r.findings,
        link: r.report_url,
        tags: [
          r.pest_evidence ? { label: "Indicios de plagas", tone: "bg-rose-50 text-rose-700", alert: true } : null,
          r.checks && Object.keys(r.checks).length ? { label: `${Object.values(r.checks).filter(Boolean).length} de 3 puntos conformes`, tone: "bg-slate-100 text-slate-700" } : null,
        ],
      }),
    },
    {
      key: "estaciones",
      flow: "traps_map",
      endpoint: "traps-map",
      label: "Estaciones",
      singular: "Estación",
      icon: FiMapPin,
      description: "Plano de estaciones para roedores y lámparas atrapa moscas (Anexo 2)",
      empty: "Aún no hay estaciones en el plano",
      fields: [
        { name: "trapCode", label: "Código", required: true, placeholder: "Ej. E-1 o L-1" },
        { name: "pestType", label: "Tipo", type: "select", required: true, options: [{ value: "Roedores", label: "Estación fija para roedores" }, { value: "Insectos voladores", label: "Lámpara atrapa moscas" }] },
        { name: "areaName", label: "Ubicación", required: true, placeholder: "Ej. Bodega interior, exterior, camioneta" },
        { name: "riskLevel", label: "Nivel de riesgo", type: "select", options: LEVELS, required: true, default: "medium" },
        { name: "coordinates", label: "Referencia en el plano", wide: true, placeholder: "Ej. junto a la puerta de ingreso" },
        { name: "description", label: "Notas", type: "textarea" },
      ],
      row: (r) => ({
        title: `${r.trap_code} · ${r.pest_type === "Insectos voladores" ? "Lámpara atrapa moscas" : "Estación para roedores"}`,
        detail: [r.area_name, r.coordinates?.texto].filter(Boolean).join(" · "),
        note: r.description,
        tags: [{ label: `Riesgo ${label(LEVELS, r.risk_level).toLowerCase()}`, tone: ["high", "critical"].includes(r.risk_level) ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700" }],
      }),
    },
    {
      key: "quimicos",
      flow: "toxicity",
      endpoint: "toxicity",
      label: "Productos químicos",
      singular: "Producto",
      icon: FiDroplet,
      description: "Cebos e insecticidas que usa el proveedor, con su ficha técnica (MSDS)",
      empty: "Aún no hay productos registrados",
      fields: [
        { name: "chemicalName", label: "Producto", required: true, placeholder: "Nombre comercial y principio activo" },
        { name: "toxicityLevel", label: "Toxicidad", type: "select", options: LEVELS, required: true },
        { name: "exposureNotes", label: "Precauciones de la ficha técnica", type: "textarea" },
      ],
      row: (r) => ({
        title: r.chemical_name,
        detail: r.inspection_date ? `Usado en la visita del ${dateLabel(r.inspection_date)}` : "",
        note: r.exposure_notes,
        tags: [{ label: `Toxicidad ${({ low: "baja", medium: "media", high: "alta", critical: "crítica" })[r.toxicity_level] || r.toxicity_level}`, tone: ["high", "critical"].includes(r.toxicity_level) ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700" }],
      }),
    },
  ],
};

export default function CA0104Workspace() {
  return <QualityModuleWorkspace config={config} />;
}
