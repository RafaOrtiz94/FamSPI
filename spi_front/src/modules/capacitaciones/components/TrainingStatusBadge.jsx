import React from "react";

// Estados reales de trainings.status (mig 222): draft, scheduled, in_progress, completed, cancelled.
export const TRAINING_STATUS = {
  draft:       { label: "Borrador",  cls: "border-slate-200 bg-slate-50 text-slate-600" },
  scheduled:   { label: "Agendada",  cls: "border-blue-200 bg-blue-50 text-blue-700" },
  in_progress: { label: "En cierre", cls: "border-amber-200 bg-amber-50 text-amber-700" },
  completed:   { label: "Realizada", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  cancelled:   { label: "Cancelada", cls: "border-rose-200 bg-rose-50 text-rose-700" },
};

export const TRAINING_TYPE = {
  interna:                "Instructor interno",
  externa_instructor:     "Instructor externo",
  externa_desplazamiento: "Desplazamiento",
};

export const TRAINING_MODALITY = {
  presencial: "Presencial",
  virtual:    "Virtual",
  hibrida:    "Híbrida",
};

const pill = "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold";

export function TrainingStatusBadge({ status, className = "" }) {
  const cfg = TRAINING_STATUS[status] || { label: "Sin estado", cls: "border-slate-200 bg-slate-50 text-slate-600" };
  return <span className={`${pill} ${cfg.cls} ${className}`}>{cfg.label}</span>;
}

export function TrainingTypeBadge({ type, className = "" }) {
  return (
    <span className={`${pill} border-slate-200 bg-white text-slate-700 ${className}`}>
      {TRAINING_TYPE[type] || "Sin tipo"}
    </span>
  );
}

export function TrainingSignatureProgress({ total = 0, signed = 0, label = "personas han firmado" }) {
  const pct = total > 0 ? Math.round((signed / total) * 100) : 0;
  const allDone = pct === 100;
  return (
    <div className="w-full">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-xs text-slate-600">{label}</span>
        <span className={`text-xs font-semibold ${allDone ? "text-emerald-700" : "text-slate-700"}`}>
          {signed} de {total}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-2 rounded-full transition-all duration-500 ${allDone ? "bg-emerald-500" : "bg-blue-500"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
