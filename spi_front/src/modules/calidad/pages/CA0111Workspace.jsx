import React from "react";
import { FiAlertOctagon, FiAlertTriangle, FiBriefcase, FiCheckCircle, FiDroplet, FiTruck } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-11 Manejo de producto, derrames e incidentes (V05).
 * Incidentes (F.CA-13): recepción, almacenamiento, despacho o transporte; el Responsable Técnico verifica,
 *   hace el informe y define devolución, baja, nota de crédito o incineración. Más de 1 m² o mala
 *   manipulación → CAPA (F.CA-15).
 * Kit de derrames (Anexo 2): revisión semestral, reposición en máximo 24 h después de usarlo.
 */
const STAGE = { recepcion: "Recepción", almacenamiento: "Almacenamiento", despacho: "Despacho", transporte: "Transporte" };
const KIT = { bodega: "Kit de bodega", vehiculo: "Kit del vehículo" };
const today = () => new Date().toLocaleDateString("en-CA");
const daysSince = (iso) => Math.floor((new Date(`${today()}T00:00:00`) - new Date(`${iso}T00:00:00`)) / 86400000);
const lastReview = (list, where) => (list || []).filter((r) => r.ubicacion === where && r.motivo === "semestral").map((r) => r.fecha).sort().pop();
const lateKits = (list) => Object.keys(KIT).filter((k) => { const l = lastReview(list, k); return !l || daysSince(l) > 183; });

const presentation = {
  eyebrow: "CA-01-11 · Calidad",
  title: "Derrames e incidentes",
  subtitle: "Producto roto, derramado o averiado en la recepción, la bodega o la entrega, y la revisión del kit de derrames.",
  icon: FiDroplet,
  accents: [FiAlertOctagon, FiTruck, FiBriefcase],
  chips: (d) => {
    const missing = (d.kit || []).filter((r) => r.status === "por_reponer").length;
    const late = lateKits(d.kit);
    return [
      missing ? { icon: FiAlertTriangle, label: "Hay un kit por reponer (máx. 24 h)" } : null,
      late.length ? { icon: FiBriefcase, label: late.length === 2 ? "Kits sin revisión semestral" : `${KIT[late[0]]} sin revisión semestral` } : null,
    ];
  },
  indicators: (d) => {
    const inc = d.incidente || [];
    const yr = today().slice(0, 4);
    const late = lateKits(d.kit);
    return [
      { label: "Incidentes abiertos", value: inc.filter((r) => ["registrado", "verificado"].includes(r.status)).length, hint: `${inc.filter((r) => String(r.fecha).startsWith(yr)).length} en el año`, icon: FiAlertOctagon, tone: "bg-rose-50 text-rose-600", lane: "incidente" },
      { label: "Por verificar", value: inc.filter((r) => r.status === "registrado").length, hint: "Responsable Técnico", icon: FiCheckCircle, tone: "bg-amber-50 text-amber-600", lane: "incidente" },
      { label: "Graves", value: inc.filter((r) => r.grave).length, hint: "Más de 1 m² o mala manipulación", icon: FiAlertTriangle, tone: "bg-indigo-50 text-indigo-600", lane: "incidente" },
      { label: "Kits al día", value: `${2 - late.length} de 2`, hint: "Revisión cada 6 meses", icon: FiBriefcase, tone: late.length ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600", lane: "kit" },
    ];
  },
  kinds: {
    incidente: {
      icon: FiAlertOctagon,
      description: "Registro de cada incidente y su destino",
      empty: "No hay incidentes registrados",
      formIntro: "Delimita el área, limpia de lo menos a lo más contaminado con guantes, gafas y mascarilla, y guarda el producto en funda roja rotulado «Producto rechazado para incinerar». Luego regístralo aquí para que el Responsable Técnico lo verifique.",
      row: (r) => ({
        title: `${r.producto} · lote ${r.lote}`,
        detail: [`${STAGE[r.etapa] || r.etapa} · ${dateLabel(r.fecha)}`, r.cliente || r.proveedor, r.factura ? `factura ${r.factura}` : ""].filter(Boolean).join(" · "),
        note: r.descripcion,
        link: r.evidencia_url,
        tags: [
          { label: `${r.cantidad} u.`, tone: "bg-slate-100 text-slate-700" },
          r.grave ? { label: "Requiere CAPA", tone: "bg-rose-50 text-rose-700", alert: r.status !== "capa" && r.status !== "cerrado" } : null,
        ],
      }),
    },
    kit: {
      icon: FiBriefcase,
      description: "Revisión semestral y reposición del kit (Anexo 2)",
      empty: "No hay revisiones del kit",
      formIntro: "El kit lleva pala, cinta delimitadora, papel toalla o aserrín, bolsas rojas, guantes de nitrilo, mascarilla, monogafas, letrero de precaución, jabón, desinfectante y detergente.",
      row: (r) => ({
        title: `${KIT[r.ubicacion] || r.ubicacion} · ${dateLabel(r.fecha)}`,
        detail: [r.motivo === "uso" ? "Después de un incidente" : "Revisión semestral", r.responsable].filter(Boolean).join(" · "),
        note: r.faltantes ? `Falta: ${r.faltantes}` : "",
        tags: [r.status === "por_reponer" && daysSince(r.fecha) >= 1 ? { label: "Pasó el plazo de 24 h", tone: "bg-rose-50 text-rose-700", alert: true } : null],
      }),
    },
  },
};

export default function CA0111Workspace() {
  return <QualityRecordsModule module="CA0111" presentation={presentation} />;
}
