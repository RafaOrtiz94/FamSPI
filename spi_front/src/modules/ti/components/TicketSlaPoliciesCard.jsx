import React, { useEffect, useState } from "react";
import { FiBell, FiClock, FiSave } from "react-icons/fi";
import { SectionCard } from "../../../core/ui/components/PageKit";
import { useUI } from "../../../core/ui/UIContext";
import { getTiSlaPolicies, updateTiSlaPolicies } from "../../../core/api/supportTicketsApi";

const TYPES = [
  { key: "fallo", label: "Fallo", hint: "Algo dejó de funcionar" },
  { key: "problema", label: "Problema", hint: "Causa de fallos repetidos" },
  { key: "requerimiento", label: "Requerimiento", hint: "Pedido puntual" },
];
const PRIORITIES = [
  { key: "critica", label: "Crítica" },
  { key: "alta", label: "Alta" },
  { key: "media", label: "Media" },
  { key: "baja", label: "Baja" },
];

const keyOf = (type, priority) => `${type}:${priority}`;
// 9 h laborables = 1 día (L-V 09:00-18:00).
const asDays = (hours) => {
  const h = Number(hours);
  if (!(h >= 9)) return null;
  const days = Math.round((h / 9) * 10) / 10;
  return `≈ ${String(days).replace(".", ",")} ${days === 1 ? "día lab." : "días lab."}`;
};

// Plazo de resolución por tipo y prioridad. Solo jefe_ti (mismo guard que /support-tickets/admin).
export default function TicketSlaPoliciesCard({ index = 2 }) {
  const { showToast } = useUI();
  const [values, setValues] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);

  const applyRows = (rows) => setValues(Object.fromEntries(rows.map((r) => [keyOf(r.ticket_type, r.priority), r.resolution_hours])));

  useEffect(() => {
    let alive = true;
    getTiSlaPolicies()
      .then((rows) => { if (alive) applyRows(rows); })
      .catch(() => { if (alive) setLoadError(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const save = async () => {
    const policies = TYPES.flatMap((t) => PRIORITIES.map((p) => ({
      ticket_type: t.key, priority: p.key, resolution_hours: Number(values[keyOf(t.key, p.key)]),
    })));
    const bad = policies.find((p) => !(p.resolution_hours > 0));
    if (bad) {
      const t = TYPES.find((x) => x.key === bad.ticket_type)?.label;
      const pr = PRIORITIES.find((x) => x.key === bad.priority)?.label;
      setFormError(`Revisa ${t} / ${pr}: las horas deben ser mayores que 0.`);
      return;
    }
    setSaving(true);
    try {
      applyRows(await updateTiSlaPolicies(policies));
      showToast("Plazos guardados. Aplican a los tickets nuevos.", "success");
    } catch (err) {
      setFormError(err?.response?.data?.message || "No se pudieron guardar los plazos. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard
      index={index}
      icon={FiClock}
      tone="bg-amber-50 text-amber-600"
      title="Plazos de resolución (SLA)"
      subtitle="Horas laborables para resolver, según el tipo de ticket y su prioridad"
      actions={
        <button
          type="button"
          onClick={save}
          disabled={saving || loading || loadError}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60 sm:min-h-[36px]"
        >
          <FiSave size={14} /> {saving ? "Guardando…" : "Guardar plazos"}
        </button>
      }
    >
      <div className="space-y-3 p-4">
        {loadError ? (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            No se pudieron cargar los plazos. Recarga la página para intentarlo de nuevo.
          </div>
        ) : loading ? (
          <div className="h-56 animate-pulse rounded-2xl bg-slate-100" />
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[640px]">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Tipo</th>
                  {PRIORITIES.map((p) => <th key={p.key} className="px-3 py-2 text-left">{p.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {TYPES.map((t) => (
                  <tr key={t.key} className="border-t border-slate-100">
                    <td className="px-3 py-2 align-top">
                      <p className="text-sm font-semibold text-slate-900">{t.label}</p>
                      <p className="text-xs text-slate-600">{t.hint}</p>
                    </td>
                    {PRIORITIES.map((p) => {
                      const k = keyOf(t.key, p.key);
                      return (
                        <td key={p.key} className="px-3 py-2 align-top">
                          <div className="flex items-center gap-1">
                            <input
                              type="number" min="1" step="1" inputMode="numeric"
                              aria-label={`Horas para resolver ${t.label} de prioridad ${p.label}`}
                              value={values[k] ?? ""}
                              onChange={(e) => { setFormError(null); setValues((prev) => ({ ...prev, [k]: e.target.value })); }}
                              className="min-h-[40px] w-20 rounded-xl border border-slate-200 px-2 text-sm text-slate-900 focus:border-blue-400 focus:outline-none sm:min-h-[36px]"
                            />
                            <span className="text-xs text-slate-600">h</span>
                          </div>
                          <p className="mt-1 h-4 text-xs text-slate-600">{asDays(values[k]) || ""}</p>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="border-t border-slate-100 bg-slate-50/60">
                  <td className="px-3 py-2 align-top">
                    <p className="text-sm font-semibold text-slate-900">Implementación</p>
                    <p className="text-xs text-slate-600">Proyecto o desarrollo nuevo</p>
                  </td>
                  <td colSpan={PRIORITIES.length} className="px-3 py-2 align-middle text-sm text-slate-700">
                    Sin SLA: toma el tiempo que el equipo de desarrollo pueda solventar. TI fija la fecha comprometida desde el detalle del ticket.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {formError ? (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{formError}</div>
        ) : null}
        <p className="flex items-start gap-2 text-xs text-slate-600">
          <FiBell size={12} className="mt-0.5 shrink-0" aria-hidden />
          Plazo inicial de los tickets nuevos en horas laborables (lunes a viernes de 09:00 a 18:00, sin feriados; 9 h = 1 día): no corre de noche,
          fines de semana ni feriados. Quien crea el ticket ve su plazo. Si el alcance es mayor, TI fija la fecha comprometida desde el detalle del ticket. Recibes un push al 75 % del plazo (por vencer), al vencer y al pasar del doble (SLA muy alto).
        </p>
      </div>
    </SectionCard>
  );
}
