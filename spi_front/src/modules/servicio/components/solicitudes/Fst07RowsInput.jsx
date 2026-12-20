import React from "react";

// Filas del F.ST-07 (requerimientos adicionales, observaciones, recomendaciones): la plantilla tiene 4 renglones.
export const FST07_ROWS = 4;
export const emptyFst07Rows = () => Array(FST07_ROWS).fill("");
export const fst07RowsToList = (rows = []) => rows.map((row) => String(row || "").trim()).filter(Boolean);

const Fst07RowsInput = ({ label, values, onChange, placeholder, numbered = false }) => (
  <div>
    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
    <div className="mt-1 space-y-1.5">
      {values.map((value, index) => (
        <div key={index} className="flex items-center gap-2">
          {numbered ? <span className="w-4 shrink-0 text-right text-xs text-slate-400">{index + 1}</span> : null}
          <input
            value={value}
            onChange={(event) => onChange(values.map((item, i) => (i === index ? event.target.value : item)))}
            placeholder={`${placeholder} ${index + 1}`}
            className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-700 outline-none focus:border-slate-400"
          />
        </div>
      ))}
    </div>
  </div>
);

export default Fst07RowsInput;
