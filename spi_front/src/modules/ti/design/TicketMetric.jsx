import React from "react";

const TONE_TEXT = {
  neutral: "text-slate-800",
  warning: "text-amber-700",
  danger: "text-rose-700",
  success: "text-emerald-700",
};

// Tile de indicador para metas del servicio y el inspector.
const TicketMetric = ({ label, value, tone = "neutral", helper, unit }) => (
  <div className="min-w-[140px] flex-1 rounded-2xl border border-slate-200 bg-white px-4 py-3">
    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
    <p className={`mt-2 text-2xl font-semibold leading-none ${TONE_TEXT[tone] || TONE_TEXT.neutral}`}>
      {value}
      {unit ? <span className="ml-1 text-sm font-medium text-slate-600">{unit}</span> : null}
    </p>
    {helper ? <p className="mt-1 text-xs leading-relaxed text-slate-600">{helper}</p> : null}
  </div>
);

export default TicketMetric;
