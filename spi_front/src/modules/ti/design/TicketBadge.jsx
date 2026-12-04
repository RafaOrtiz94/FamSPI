import React from "react";

const TONE_CLASS = {
  success: "bg-emerald-50 text-emerald-700",
  warning: "bg-amber-50 text-amber-700",
  danger: "bg-rose-50 text-rose-700",
  info: "bg-sky-50 text-sky-700",
  neutral: "bg-slate-100 text-slate-600",
};

// Estado del ticket -> tono semantico (badges de estado, nunca decorativos).
const STATUS_TONE = {
  abierto: "warning",
  reabierto: "danger",
  triage: "info",
  en_progreso: "info",
  en_espera: "warning",
  resuelto: "success",
  cerrado: "neutral",
};

export function statusToTone(status) {
  return STATUS_TONE[String(status || "").trim().toLowerCase()] || "neutral";
}

const TicketBadge = ({ tone = "neutral", children, className = "" }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold capitalize leading-none ${TONE_CLASS[tone] || TONE_CLASS.neutral} ${className}`}
  >
    {children}
  </span>
);

export default TicketBadge;
