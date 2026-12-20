import React from "react";
import { FiAlertOctagon, FiCheckCircle, FiClock, FiPackage, FiPhoneCall, FiUsers } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-06 Retiro del producto del mercado (V06).
 * Retiro: comunicado del titular / ARCSA / MSP, clase I-II-III, producto y lotes; avanza hasta el informe y el cierre.
 * Clientes (F.CA-10): clientes de la lista de distribución (SILVER), su confirmación y lo recolectado.
 * Simulacro: una vez al año (7.4).
 */
const CLASS = { I: "Clase I · urgente", II: "Clase II · no urgente", III: "Clase III · sin riesgo" };
const thisYear = (r) => new Date(r.fecha_notificacion || r.created_at).getFullYear() === new Date().getFullYear();
const n = (v) => Number(v || 0);

const presentation = {
  eyebrow: "CA-01-06 · Calidad",
  title: "Retiro del producto del mercado",
  subtitle: "Retiros comunicados por el titular, ARCSA o el MSP, la notificación a cada cliente y lo recolectado. Incluye el simulacro anual.",
  icon: FiAlertOctagon,
  accents: [FiPackage, FiUsers, FiPhoneCall],
  chips: (d) => {
    const urgent = (d.retiro || []).filter((r) => r.clase === "I" && r.status !== "cerrado").length;
    return [urgent ? { icon: FiAlertOctagon, label: `${urgent} retiro${urgent === 1 ? "" : "s"} clase I abierto${urgent === 1 ? "" : "s"}` } : null];
  },
  indicators: (d) => {
    const retiros = d.retiro || [];
    const clientes = d.cliente || [];
    const drill = retiros.some((r) => r.tipo === "simulacro" && thisYear(r));
    const facturado = clientes.reduce((s, c) => s + n(c.cantidad_facturada), 0);
    const recolectado = clientes.reduce((s, c) => s + n(c.cantidad_recolectada), 0);
    return [
      { label: "Retiros abiertos", value: retiros.filter((r) => r.status !== "cerrado").length, hint: "Sin cerrar", icon: FiAlertOctagon, tone: "bg-rose-50 text-rose-600", lane: "retiro" },
      { label: "Clientes sin confirmar", value: clientes.filter((c) => c.status === "notificado").length, hint: "Hay que darles seguimiento", icon: FiPhoneCall, tone: "bg-amber-50 text-amber-600", lane: "cliente" },
      { label: "Recolectado", value: facturado ? `${Math.round((recolectado / facturado) * 100)} %` : "—", hint: `${recolectado} de ${facturado} unidades facturadas`, icon: FiPackage, tone: "bg-sky-50 text-sky-600", lane: "cliente" },
      { label: "Simulacro del año", value: drill ? "Hecho" : "Pendiente", hint: "Una vez al año", icon: drill ? FiCheckCircle : FiClock, tone: drill ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600", lane: "retiro" },
    ];
  },
  kinds: {
    retiro: {
      icon: FiAlertOctagon,
      description: "Cada retiro real o simulacro, desde el comunicado hasta el cierre",
      empty: "No hay retiros registrados",
      formIntro: "El titular del registro sanitario comunica el retiro (motivo, producto, lotes y clase). La lista de clientes sale de SILVER por número de lote.",
      row: (r) => ({
        title: `${r.producto} · lote ${r.lotes}`,
        detail: `${r.tipo === "simulacro" ? "Simulacro" : "Retiro real"} · ${dateLabel(r.fecha_notificacion)} · ${r.responsable || ""}`,
        note: r.motivo,
        link: r.comunicado_url,
        tags: [{ label: CLASS[r.clase] || r.clase, tone: r.clase === "I" ? "bg-rose-50 text-rose-700" : r.clase === "II" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-700", alert: r.clase === "I" }],
      }),
    },
    cliente: {
      icon: FiUsers,
      description: "Clientes del lote: notificación, confirmación y cantidades (F.CA-10)",
      empty: "No hay clientes registrados",
      formIntro: "Notifica por teléfono y correo, pide confirmación y registra lo recolectado para conciliar con lo facturado.",
      row: (r) => ({
        title: r.cliente,
        detail: [r.parent ? `${r.parent.producto} · lote ${r.parent.lotes}` : "", r.contacto, r.factura ? `factura ${r.factura}` : ""].filter(Boolean).join(" · "),
        note: r.fecha_retiro ? `Retirado el ${dateLabel(r.fecha_retiro)}${r.lugar_retiro ? ` en ${r.lugar_retiro}` : ""}${r.responsable_retiro ? ` por ${r.responsable_retiro}` : ""}` : "",
        tags: [r.cantidad_facturada ? { label: `${n(r.cantidad_recolectada)} de ${n(r.cantidad_facturada)} recolectadas`, tone: n(r.cantidad_recolectada) >= n(r.cantidad_facturada) ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700" } : null],
      }),
    },
  },
};

export default function CA0106Workspace() {
  return <QualityRecordsModule module="CA0106" presentation={presentation} />;
}

