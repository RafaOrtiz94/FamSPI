// "¿Cómo te fue?": resultado de una visita o actividad comercial. Lo usan la salida del cliente en
// Asistencia y el cierre de actividades del CRM; el backend (crm.service#applyActivityOutcome) guarda
// calificación 1-5, lo conseguido (achievements → outcome), detalle, próximo paso y seguimiento.
export const OUTCOME_RATINGS = [
  { value: 1, label: "Muy mal", emoji: "😞" },
  { value: 2, label: "Mal", emoji: "🙁" },
  { value: 3, label: "Regular", emoji: "😐" },
  { value: 4, label: "Bien", emoji: "🙂" },
  { value: 5, label: "Excelente", emoji: "🤩" },
];

export const OUTCOME_ACHIEVEMENTS = [
  "Interés confirmado",
  "Pidió proforma o cotización",
  "Demo o prueba agendada",
  "Pedido o compra confirmada",
  "Requerimiento técnico levantado",
  "Reclamo o problema resuelto",
  "Visita de relación / seguimiento",
  "Sin interés por ahora",
  "No me atendieron",
];

const FOLLOW_UP_OPTIONS = [
  ["llamada", "Llamada"], ["visita", "Visita"], ["reunion", "Reunión"], ["demo", "Demo"],
  ["propuesta", "Propuesta"], ["email", "Correo"], ["seguimiento", "Seguimiento"],
];

// Fecha/hora local actual en formato de <input type="datetime-local"> (YYYY-MM-DDTHH:mm).
const nowLocalInput = () => {
  const d = new Date();
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export const ratingLabel = (value) => OUTCOME_RATINGS.find((r) => r.value === Number(value))?.label || "";

export const emptyOutcome = (activity = {}) => ({
  rating: Number(activity.outcome_rating) || null,
  achievements: [],
  outcome: activity.outcome || "",
  notes: activity.outcome_notes || "",
  nextStep: activity.next_step || "",
  followUpType: "",
  followUpAt: "",
});

export const outcomeError = (v) => {
  if (!v.rating && !v.achievements.length && !v.outcome.trim()) return "Cuenta cómo te fue o qué se consiguió.";
  return "";
};

export const outcomePayload = (v) => ({
  outcome_rating: v.rating || null,
  achievements: v.achievements,
  outcome: v.outcome.trim() || null,
  outcome_notes: v.notes.trim() || null,
  next_step: v.nextStep.trim() || null,
  // Sin fecha elegida se toma la del día (no se bloquea la salida del cliente).
  follow_up: v.followUpType
    ? { activity_type: v.followUpType, scheduled_at: new Date(v.followUpAt || nowLocalInput()).toISOString() }
    : null,
});

const label = "mb-1.5 block text-sm font-semibold text-slate-800";
const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";

export default function VisitOutcomeFields({ value, onChange, showNotes = true, showFollowUp = true, autoFocus = false }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const toggle = (a) => set({
    achievements: value.achievements.includes(a) ? value.achievements.filter((x) => x !== a) : [...value.achievements, a],
  });

  return (
    <div className="space-y-4">
      <div>
        <span className={label}>¿Cómo te fue?</span>
        <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Cómo te fue">
          {OUTCOME_RATINGS.map((r, i) => {
            const on = value.rating === r.value;
            return (
              <button
                key={r.value}
                type="button"
                role="radio"
                aria-checked={on}
                autoFocus={autoFocus && i === 3}
                onClick={() => set({ rating: on ? null : r.value })}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-xl border px-1 text-xs font-medium transition active:scale-[0.97] ${
                  on ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <span className="text-lg leading-none" aria-hidden>{r.emoji}</span>
                {r.label}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span className={label}>¿Qué se consiguió? <span className="font-normal text-slate-500">(elige las que apliquen)</span></span>
        <div className="flex flex-wrap gap-2">
          {OUTCOME_ACHIEVEMENTS.map((a) => {
            const on = value.achievements.includes(a);
            return (
              <button
                key={a}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(a)}
                className={`min-h-[40px] rounded-full border px-3 py-1.5 text-sm transition active:scale-[0.97] sm:min-h-[34px] ${
                  on ? "border-blue-500 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {a}
              </button>
            );
          })}
        </div>
      </div>

      <label className="block">
        <span className={label}>Detalle <span className="font-normal text-slate-500">(opcional)</span></span>
        <textarea rows={2} className={input} value={value.outcome} onChange={(e) => set({ outcome: e.target.value })} placeholder="Con quién hablaste, qué pidió, montos o equipos mencionados…" />
      </label>

      {showNotes && (
        <label className="block">
          <span className={label}>Comentarios <span className="font-normal text-slate-500">(opcional)</span></span>
          <textarea rows={2} className={input} value={value.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Acuerdos, objeciones y contexto." />
        </label>
      )}

      <label className="block">
        <span className={label}>Próximo paso <span className="font-normal text-slate-500">(opcional)</span></span>
        <input className={input} value={value.nextStep} onChange={(e) => set({ nextStep: e.target.value })} placeholder="Enviar cotización, coordinar demo…" />
      </label>

      {showFollowUp && (
        <div className="rounded-2xl border border-sky-100 bg-sky-50/60 p-3">
          <span className={label}>Agendar seguimiento en el CRM <span className="font-normal text-slate-500">(opcional)</span></span>
          <div className="grid gap-2 sm:grid-cols-2">
            <select className={input} value={value.followUpType} onChange={(e) => set({ followUpType: e.target.value, followUpAt: e.target.value ? (value.followUpAt || nowLocalInput()) : "" })} aria-label="Tipo de seguimiento">
              <option value="">Sin seguimiento</option>
              {FOLLOW_UP_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <input type="datetime-local" className={input} value={value.followUpAt} disabled={!value.followUpType} onChange={(e) => set({ followUpAt: e.target.value })} aria-label="Fecha del seguimiento" />
          </div>
        </div>
      )}
    </div>
  );
}
