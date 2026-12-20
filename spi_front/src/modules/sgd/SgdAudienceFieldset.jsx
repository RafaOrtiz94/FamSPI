import React from "react";

// Quién debe conocer el documento: todo el personal o áreas del organigrama (form.audience_all / audience_area_ids).
export default function SgdAudienceFieldset({ form, areas, onChange,
  legend = "Difusión cuando quede vigente",
  hint = "Se avisa por correo a estas personas y se les pide confirmar «Leí y entendí»." }) {
  const toggleArea = (id) => onChange((f) => {
    const ids = f.audience_area_ids || [];
    return { ...f, audience_area_ids: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] };
  });
  return (
    <fieldset className="rounded-2xl border border-slate-200 p-3">
      <legend className="px-1 text-sm font-medium text-slate-700">{legend}</legend>
      <p className="text-xs text-slate-600">{hint}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label className="flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm text-slate-700">
          <input type="radio" name="sgd-audience" checked={!!form.audience_all} onChange={() => onChange((f) => ({ ...f, audience_all: true }))} /> Todo el personal
        </label>
        <label className="flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm text-slate-700">
          <input type="radio" name="sgd-audience" checked={!form.audience_all} onChange={() => onChange((f) => ({ ...f, audience_all: false }))} /> Áreas del organigrama
        </label>
      </div>
      {!form.audience_all && (
        <div className="mt-2 flex flex-wrap gap-2">
          {areas.length === 0 && <p className="text-xs text-slate-600">No hay áreas en el organigrama.</p>}
          {areas.map((a) => {
            const on = (form.audience_area_ids || []).includes(a.id);
            return (
              <button type="button" key={a.id} aria-pressed={on} onClick={() => toggleArea(a.id)}
                className={`min-h-[40px] rounded-full border px-3 text-sm ${on ? "border-blue-300 bg-blue-50 font-medium text-blue-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
                {a.name}
              </button>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}
