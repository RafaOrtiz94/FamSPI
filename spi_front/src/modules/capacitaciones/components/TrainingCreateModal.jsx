import React, { useEffect, useState } from "react";
import {
  FiAlertCircle,
  FiBookOpen,
  FiCheck,
  FiChevronLeft,
  FiChevronRight,
  FiUsers,
  FiX,
} from "react-icons/fi";
import { listTrainingParticipants } from "../../../core/api/trainingsApi";
import Modal from "../../../core/ui/components/Modal";
import TrainingPeoplePicker from "./TrainingPeoplePicker";

// Un solo formulario para registrar (mode="create") y editar (mode="edit").
// Al editar no se cambia el tipo (define el flujo de firmas) y la lista de
// personas se compara en la página: quita, actualiza y agrega.

const STEPS = [
  { id: 1, label: "Datos", icon: FiBookOpen },
  { id: 2, label: "Personas", icon: FiUsers },
];

const EVENT_TYPE_OPTS = [
  { value: "capacitacion", label: "Capacitación" },
  { value: "induccion",    label: "Inducción" },
  { value: "charla",       label: "Charla" },
  { value: "reunion",      label: "Reunión" },
];

const DELIVERY_TYPE_OPTS = [
  { value: "interna",                label: "La dicta alguien de la empresa", desc: "Quien la registra es responsable. Todos firman el registro de forma digital." },
  { value: "externa_instructor",     label: "Viene un instructor externo",    desc: "El instructor firma en papel; los participantes firman de forma digital después." },
  { value: "externa_desplazamiento", label: "El equipo va a otro lugar",      desc: "Se capacitan fuera de la empresa. No requiere firma digital." },
];

const MODALITY_OPTS = [
  { value: "presencial", label: "Presencial" },
  { value: "virtual",    label: "Virtual" },
  { value: "hibrida",    label: "Híbrida" },
];

const EMPTY_FORM = {
  event_type: "capacitacion",
  type: "interna",
  title: "",
  scheduled_date: "",
  scheduled_time_start: "08:00",
  scheduled_time_end: "09:00",
  location: "",
  area: "",
  modality: "presencial",
  trainer_name: "",
  objectives: "",
  scope: "",
  agenda: "",
  material: "",
};

function formFromTraining(t) {
  if (!t) return EMPTY_FORM;
  return {
    ...EMPTY_FORM,
    event_type: t.event_type || "capacitacion",
    type: t.type || "interna",
    title: t.title || "",
    scheduled_date: t.scheduled_date ? String(t.scheduled_date).slice(0, 10) : "",
    scheduled_time_start: String(t.scheduled_time_start || "").slice(0, 5) || "08:00",
    scheduled_time_end: String(t.scheduled_time_end || "").slice(0, 5) || "09:00",
    location: t.location || "",
    area: t.area || "",
    modality: t.modality || "presencial",
    trainer_name: t.trainer_name || "",
    objectives: t.objectives || "",
    scope: t.description || "",
    agenda: (t.topics || []).filter(Boolean).join("\n"),
    material: t.material || "",
  };
}

const inputCls =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition " +
  "placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20";

function Field({ label, required, hint, children }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">
        {label} {required && <span className="text-rose-600">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-600">{hint}</span>}
    </label>
  );
}

function Group({ title, children }) {
  return (
    <section className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">{title}</p>
      {children}
    </section>
  );
}

function Choice({ active, onClick, children, className = "" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[40px] rounded-xl border px-3 py-2 text-sm font-medium transition active:scale-[0.97] ${
        active ? "border-blue-500 bg-blue-50 text-blue-700 ring-1 ring-blue-500/30" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
      } ${className}`}
    >
      {children}
    </button>
  );
}

export default function TrainingCreateModal({ open, onClose, onSubmit, busy, mode = "create", training = null }) {
  const isEdit = mode === "edit";
  // "repeat": nueva capacitación con los datos y participantes de otra; solo falta la fecha.
  const isRepeat = mode === "repeat";
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(EMPTY_FORM);
  const [collabs, setCollabs] = useState([]);
  const [selected, setSelected] = useState([]);
  const [loadingC, setLoadingC] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setError(null);
    setForm(isEdit ? formFromTraining(training) : isRepeat ? { ...formFromTraining(training), scheduled_date: "" } : EMPTY_FORM);
    setSelected(
      isEdit || isRepeat
        ? (training?.attendees || [])
            .filter((a) => a.user_id && !a.is_external)
            .map((a) => ({ id: a.user_id, fullname: a.user_fullname_current || a.name_snapshot, cargo: a.cargo_snapshot }))
        : []
    );
  }, [open, isEdit, isRepeat, training]);

  useEffect(() => {
    if (!open || collabs.length > 0) return;
    setLoadingC(true);
    listTrainingParticipants()
      .then((res) => setCollabs(Array.isArray(res) ? res : []))
      .catch(() => setCollabs([]))
      .finally(() => setLoadingC(false));
  }, [open, collabs.length]);

  const field = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const validateStep1 = () => {
    if (!form.title.trim()) return "Escribe el tema de la capacitación.";
    if (!form.scheduled_date) return "Elige la fecha en que se realizará.";
    if (form.scheduled_time_start && form.scheduled_time_end && form.scheduled_time_end <= form.scheduled_time_start) {
      return "La hora de fin debe ser posterior a la de inicio.";
    }
    return null;
  };

  const goNext = () => {
    const err = validateStep1();
    if (err) { setError(err); return; }
    setError(null);
    setStep(2);
  };

  const handleSubmit = async () => {
    const err = validateStep1() || (selected.length === 0 ? "Elige al menos una persona que participará." : null);
    if (err) { setError(err); return; }
    setError(null);
    let totalHours = null;
    if (form.scheduled_time_start && form.scheduled_time_end) {
      const [sh, sm] = form.scheduled_time_start.split(":").map(Number);
      const [eh, em] = form.scheduled_time_end.split(":").map(Number);
      totalHours = eh + em / 60 - (sh + sm / 60);
    }
    const payload = {
      title: form.title.trim(),
      scheduled_date: form.scheduled_date || null,
      scheduled_time_start: form.scheduled_time_start || null,
      scheduled_time_end: form.scheduled_time_end || null,
      duration_hours: totalHours > 0 ? totalHours : null,
      location: form.location || null,
      area: form.area || null,
      modality: form.modality,
      trainer_name: form.type === "externa_instructor" ? form.trainer_name || null : null,
      objectives: form.objectives || null,
      description: form.scope || null,
      topics: form.agenda.split("\n").map((t) => t.trim()).filter(Boolean),
      material: form.material || null,
    };
    if (!isEdit) {
      Object.assign(payload, {
        event_type: form.event_type,
        type: form.type,
        trainer_type: form.type === "interna" ? "interno" : "externo",
        attendees: selected.map((s) => s.id),
      });
    }
    try {
      await onSubmit(payload, selected.map((s) => s.id));
    } catch (e) {
      setError(e?.response?.data?.message || e?.message || "No se pudo guardar la capacitación. Intenta de nuevo.");
    }
  };

  return (
    <Modal open={open} onClose={busy ? undefined : onClose} title="" maxWidth="max-w-2xl" hideHeader>
      <div className="flex flex-col pt-[env(safe-area-inset-top)]" style={{ maxHeight: "92dvh" }}>
        {/* Cabecera */}
        <div className="flex flex-none items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">
              {isEdit ? "Editar capacitación" : isRepeat ? "Repetir capacitación" : "Registrar capacitación"}
            </p>
            <h2 className="text-base font-semibold text-slate-900">
              {step === 1 ? "¿Qué se tratará y cuándo?" : "¿Quiénes participan?"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Cerrar"
            className="rounded-xl p-2.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <FiX size={18} />
          </button>
        </div>

        {/* Pasos */}
        <div className="grid flex-none grid-cols-2 gap-2 border-b border-slate-100 bg-slate-50/60 px-5 py-3">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const done = s.id < step;
            const active = s.id === step;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => (s.id === 1 ? setStep(1) : goNext())}
                className={`flex min-h-[40px] items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-medium transition ${
                  active ? "border-blue-200 bg-white text-blue-700 shadow-sm" : done ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-transparent text-slate-600"
                }`}
              >
                <span className={`flex h-7 w-7 flex-none items-center justify-center rounded-lg ${active ? "bg-blue-50" : done ? "bg-white" : "bg-white"}`}>
                  {done ? <FiCheck size={14} /> : <Icon size={14} />}
                </span>
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </div>

        {/* Contenido */}
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {step === 1 && (
            <>
              {!isEdit && (
                <Group title="Tipo de actividad">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {EVENT_TYPE_OPTS.map((o) => (
                      <Choice key={o.value} active={form.event_type === o.value} onClick={() => field("event_type", o.value)}>
                        {o.label}
                      </Choice>
                    ))}
                  </div>
                  <div className="space-y-2">
                    {DELIVERY_TYPE_OPTS.map((o) => {
                      const active = form.type === o.value;
                      return (
                        <button
                          key={o.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => field("type", o.value)}
                          className={`flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-left transition ${
                            active ? "border-blue-500 bg-blue-50 ring-1 ring-blue-500/30" : "border-slate-200 bg-white hover:bg-slate-50"
                          }`}
                        >
                          <span className={`mt-0.5 flex h-4 w-4 flex-none items-center justify-center rounded-full border-2 ${active ? "border-blue-600 bg-blue-600" : "border-slate-300"}`}>
                            {active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                          </span>
                          <span>
                            <span className={`block text-sm font-semibold ${active ? "text-blue-700" : "text-slate-800"}`}>{o.label}</span>
                            <span className="mt-0.5 block text-xs text-slate-600">{o.desc}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </Group>
              )}

              <Group title="Lo que recibirán los participantes">
                <Field label="Tema" required>
                  <input type="text" className={inputCls} placeholder="Ej. Taller de seguridad industrial"
                    value={form.title} onChange={(e) => field("title", e.target.value)} />
                </Field>
                <Field label="Objetivo">
                  <textarea rows={2} className={`${inputCls} resize-none`} placeholder="¿Qué aprenderán o lograrán los participantes?"
                    value={form.objectives} onChange={(e) => field("objectives", e.target.value)} />
                </Field>
                <Field label="Alcance">
                  <textarea rows={2} className={`${inputCls} resize-none`} placeholder="Ej. Aplica a todo el personal técnico de la regional Sierra"
                    value={form.scope} onChange={(e) => field("scope", e.target.value)} />
                </Field>
                <Field label="Agenda a tratar" hint="Un punto por línea; se envía numerada en la invitación.">
                  <textarea rows={4} className={`${inputCls} resize-none`} placeholder={"Bienvenida\nRevisión del procedimiento\nPreguntas"}
                    value={form.agenda} onChange={(e) => field("agenda", e.target.value)} />
                </Field>
              </Group>

              <Group title="Cuándo y dónde">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label="Fecha" required>
                    <input type="date" className={inputCls} value={form.scheduled_date} onChange={(e) => field("scheduled_date", e.target.value)} />
                  </Field>
                  <Field label="Hora de inicio">
                    <input type="time" className={inputCls} value={form.scheduled_time_start} onChange={(e) => field("scheduled_time_start", e.target.value)} />
                  </Field>
                  <Field label="Hora de fin">
                    <input type="time" className={inputCls} value={form.scheduled_time_end} onChange={(e) => field("scheduled_time_end", e.target.value)} />
                  </Field>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {MODALITY_OPTS.map((o) => (
                    <Choice key={o.value} active={form.modality === o.value} onClick={() => field("modality", o.value)}>
                      {o.label}
                    </Choice>
                  ))}
                </div>
                <Field label="Lugar">
                  <input type="text" className={inputCls} placeholder="Sala de reuniones, plataforma virtual, dirección…"
                    value={form.location} onChange={(e) => field("location", e.target.value)} />
                </Field>
              </Group>

              <Group title="Otros datos">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Área responsable">
                    <input type="text" className={inputCls} placeholder="Ej. Producción, Ventas…"
                      value={form.area} onChange={(e) => field("area", e.target.value)} />
                  </Field>
                  <Field label="Material">
                    <input type="text" className={inputCls} placeholder="Ej. Presentación, manual impreso…"
                      value={form.material} onChange={(e) => field("material", e.target.value)} />
                  </Field>
                </div>
                {form.type === "externa_instructor" && (
                  <Field label="Nombre del instructor externo">
                    <input type="text" className={inputCls} placeholder="Nombre completo"
                      value={form.trainer_name} onChange={(e) => field("trainer_name", e.target.value.toUpperCase())} />
                  </Field>
                )}
              </Group>
            </>
          )}

          {step === 2 && (
            <div className="space-y-3">
              {isEdit && (
                <p className="rounded-2xl border border-sky-100 bg-sky-50 px-4 py-3 text-sm text-sky-800">
                  Las personas que agregues reciben la invitación; a quienes quites se les retira del evento.
                </p>
              )}
              <TrainingPeoplePicker collabs={collabs} loading={loadingC} selected={selected} onChange={setSelected} />
            </div>
          )}

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              <FiAlertCircle size={16} className="mt-0.5 flex-none" /> {error}
            </div>
          )}
        </div>

        {/* Pie */}
        <div className="flex flex-none flex-col-reverse gap-2 border-t border-slate-100 bg-white px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={step === 1 ? onClose : () => { setError(null); setStep(1); }}
            disabled={busy}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] disabled:opacity-50"
          >
            {step === 1 ? "Cancelar" : <><FiChevronLeft size={15} /> Volver</>}
          </button>
          {step === 1 ? (
            <button type="button" onClick={goNext}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97]">
              Elegir participantes <FiChevronRight size={15} />
            </button>
          ) : (
            <button type="button" onClick={handleSubmit} disabled={busy}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60">
              <FiCheck size={14} />
              {busy ? "Guardando…" : isEdit ? "Guardar y avisar" : "Agendar y enviar invitación"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
