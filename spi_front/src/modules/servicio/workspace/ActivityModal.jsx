import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { FiArrowUpRight, FiCalendar, FiUser, FiFileText, FiClipboard, FiChevronLeft, FiEdit2, FiTrash2 } from "react-icons/fi";
import Modal from "../../../core/ui/components/Modal";
import Button from "../../../core/ui/components/Button";
import { useUI } from "../../../core/ui/UIContext";
import Fst07ResultPanel from "../components/solicitudes/Fst07ResultPanel";
import { updateTechnicalActivity, registerTechnicalActivityResult, reviewTechnicalActivityReschedule } from "../../../core/api/availabilityApi";
import { ServiceFormBody, FormTile } from "./ServiceForms";
import { SERVICE_FORMS, formsForCategory, formContextFor, formPrefillFor } from "./formRegistry";
import {
  TONE_STYLE,
  categoryOf,
  queueMetaOf,
  inspectionRegistrarOf,
  formatDayLong,
  relativeDay,
} from "./activityModel";

const STATUS_LABEL = {
  programado: "Programado",
  confirmado: "Confirmado",
  en_proceso: "En proceso",
  pendiente: "Pendiente",
  completado: "Completado",
};

// Normaliza un evento del cronograma o un ítem de la cola a lo que el modal muestra.
export const activityFromEvent = (event) => {
  const meta = categoryOf(event);
  return {
    key: event.id,
    meta,
    title: event.title,
    kindLabel: event.source_label || meta.label,
    date: event.activity_date,
    owner: event.user_name,
    ownerId: event.user_id,
    notes: event.notes,
    status: event.status,
    sourcePath: event.source_path,
    registrar: inspectionRegistrarOf(event),
    sourceId: event.source_id,
    sourceType: event.source_type,
    category: event.category,
    activityId: event.activity_id || null,
    executionStatus: event.execution_status || "pendiente",
    executionObservations: event.execution_observations || "",
    rescheduleDate: event.reschedule_proposed_date || "",
    rescheduleStatus: event.reschedule_status || "none",
    // true = abierta desde el día nuevo de una reprogramación pendiente (solo ahí se registra el resultado).
    rescheduleTarget: Boolean(event.reschedule_target),
  };
};

export const activityFromQueue = (item) => {
  const meta = queueMetaOf(item);
  return {
    key: item.id,
    meta,
    title: item.title,
    kindLabel: meta.label,
    date: item.created_at ? String(item.created_at).slice(0, 10) : null,
    dateLabel: "Ingresó",
    client: item.client_name,
    notes: item.meta,
    status: item.urgency === "urgent" ? "urgente" : null,
    sourcePath: item.source_path,
    primaryLabel: item.primary_action,
    registrar: null,
    category: ["withdrawal", "corrective"].includes(item.type) ? item.type : null,
  };
};

const Detail = ({ icon: Icon, label, value }) =>
  value ? (
    <div className="flex items-start gap-3 rounded-[var(--st-radius-md)] px-3 py-2.5" style={{ background: "var(--st-surface-sunken)" }}>
      <Icon size={15} className="mt-0.5 shrink-0" style={{ color: "var(--st-text-faint)" }} />
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--st-text-faint)" }}>{label}</p>
        <p className="mt-0.5 text-sm" style={{ color: "var(--st-text)" }}>{value}</p>
      </div>
    </div>
  ) : null;

const inputClass = "mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2";
const inputStyle = { borderColor: "var(--st-border)", color: "var(--st-text)", background: "var(--st-surface)" };

/** Corrección de una actividad agendada (solo jefatura de servicio). */
const EditActivityForm = ({ activity, team = [], onSaved, onBack, saving, setSaving }) => {
  const { showToast } = useUI();
  const [form, setForm] = useState({
    activity_date: activity.date || "",
    title: activity.title || "",
    notes: activity.notes || "",
    user_id: activity.ownerId ? String(activity.ownerId) : "",
  });
  const [confirmCancel, setConfirmCancel] = useState(false);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const ownerMissing = form.user_id && !team.some((row) => String(row.user_id) === form.user_id);

  const save = async (payload, message) => {
    setSaving(true);
    try {
      await updateTechnicalActivity(activity.activityId, payload);
      showToast(message, "success");
      onSaved?.();
    } catch (err) {
      showToast(err?.response?.data?.error || err?.response?.data?.message || "No se pudo guardar la corrección", "error");
    } finally {
      setSaving(false);
    }
  };

  const submit = (event) => {
    event.preventDefault();
    save(
      {
        activity_date: form.activity_date,
        title: form.title.trim(),
        notes: form.notes.trim(),
        user_id: form.user_id ? Number(form.user_id) : null,
      },
      "Actividad corregida",
    );
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="rounded-[var(--st-radius-md)] px-3 py-2 text-xs" style={{ background: "var(--st-surface-sunken)", color: "var(--st-text-muted)" }}>
        Corrige la fecha, el técnico o el detalle si se agendó con un error. El cambio queda en la auditoría.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
          Fecha
          <input type="date" required value={form.activity_date} onChange={set("activity_date")} className={inputClass} style={inputStyle} />
        </label>
        <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
          Técnico
          <select value={form.user_id} onChange={set("user_id")} className={inputClass} style={inputStyle}>
            <option value="">Sin técnico</option>
            {ownerMissing ? <option value={form.user_id}>{activity.owner || "Técnico actual"}</option> : null}
            {team.map((row) => (
              <option key={row.user_id} value={String(row.user_id)}>{row.fullname || row.name || row.email}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
        Título
        <input required maxLength={120} value={form.title} onChange={set("title")} className={inputClass} style={inputStyle} />
      </label>
      <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
        Notas
        <textarea rows={3} value={form.notes} onChange={set("notes")} className={inputClass} style={inputStyle} />
      </label>

      <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
        {confirmCancel ? (
          <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: "var(--st-text-muted)" }}>
            ¿Quitarla del cronograma?
            <Button type="button" variant="danger" loading={saving} onClick={() => save({ status: "cancelado" }, "Actividad quitada del cronograma")}>Sí, quitar</Button>
            <Button type="button" variant="secondary" disabled={saving} onClick={() => setConfirmCancel(false)}>No</Button>
          </div>
        ) : (
          <Button type="button" variant="ghost" leftIcon={FiTrash2} disabled={saving} onClick={() => setConfirmCancel(true)} className="whitespace-nowrap">
            Quitar del cronograma
          </Button>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="secondary" disabled={saving} onClick={onBack} className="whitespace-nowrap">Cancelar</Button>
          <Button type="submit" loading={saving} disabled={!form.title.trim() || !form.activity_date} className="whitespace-nowrap">Guardar corrección</Button>
        </div>
      </div>
    </form>
  );
};

/**
 * Modal de una actividad del área. canAct: quien puede ejecutar la acción
 * (el técnico asignado o la jefatura); el resto solo consulta.
 */
const EXECUTION_LABEL = { realizada: "Realizada", no_realizada: "No realizada", reprogramada: "Reprogramada", cancelada: "Cancelada" };

const ActivityModal = ({ activity, open, onClose, onDone, canAct = false, canEdit = false, team = [] }) => {
  const navigate = useNavigate();
  const { showToast } = useUI();
  const [step, setStep] = useState("detail");
  const [saving, setSaving] = useState(false);
  const [executionStatus, setExecutionStatus] = useState(activity?.executionStatus || "pendiente");
  const [executionObservations, setExecutionObservations] = useState(activity?.executionObservations || "");
  const [rescheduleDate, setRescheduleDate] = useState(activity?.rescheduleDate || "");

  // El modal queda montado entre actividades: al cambiar de actividad se recargan sus propios datos
  // (antes la observación y el estado de la anterior seguían en pantalla).
  useEffect(() => {
    setStep("detail");
    // Reprogramada: el formulario arranca vacío para registrar el resultado final.
    const rescheduled = activity?.executionStatus === "reprogramada";
    setExecutionStatus(rescheduled ? "pendiente" : activity?.executionStatus || "pendiente");
    setExecutionObservations(rescheduled ? "" : activity?.executionObservations || "");
    setRescheduleDate(activity?.rescheduleDate || "");
  }, [activity?.key, open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!activity) return null;
  const { meta } = activity;
  const tone = TONE_STYLE[meta.tone] || TONE_STYLE.neutral;
  const Icon = meta.Icon;

  const close = () => {
    if (saving) return;
    setStep("detail");
    onClose?.();
  };

  const submitResult = async (payload) => {
    setSaving(true);
    try {
      await activity.registrar.register(activity.sourceId, payload);
      showToast(
        payload.result === "compliant" ? "Inspección conforme registrada" : "Re-inspección reagendada: se generó el F.ST-07",
        "success",
      );
      setStep("detail");
      onDone?.();
      onClose?.();
    } catch (err) {
      showToast(err?.response?.data?.message || err?.message || "No se pudo registrar el resultado", "error");
    } finally {
      setSaving(false);
    }
  };

  const saveExecution = async () => {
    setSaving(true);
    try {
      await registerTechnicalActivityResult(activity.activityId, { result: executionStatus, observations: executionObservations, proposed_date: rescheduleDate });
      showToast("Resultado de actividad registrado", "success");
      onDone?.();
      onClose?.();
    } catch (err) { showToast(err?.response?.data?.error || err?.response?.data?.message || "No se pudo registrar el resultado", "error"); }
    finally { setSaving(false); }
  };

  // Realizada, no realizada o cancelada: solo lectura. Reprogramada sigue abierta para registrar el resultado final.
  // En la fecha original de una reprogramada pendiente también es solo lectura: el resultado va en el día nuevo.
  const isRescheduled = activity.executionStatus === "reprogramada";
  const onOriginalOfPending = isRescheduled && activity.rescheduleStatus === "pending" && !activity.rescheduleTarget;
  const resultRegistered = onOriginalOfPending || !["pendiente", "reprogramada", "", null, undefined].includes(activity.executionStatus);

  const formKey = step.startsWith("form:") ? step.slice(5) : null;
  const form = formKey ? SERVICE_FORMS[formKey] : null;
  const forms = canAct ? formsForCategory(activity.category) : [];
  const modalWidth = form ? form.maxWidth : step === "result" ? "max-w-2xl" : "max-w-lg";
  const editable = canEdit && Boolean(activity.activityId);

  const backButton = (
    <button
      type="button"
      onClick={() => setStep("detail")}
      disabled={saving}
      className="inline-flex items-center gap-1 text-sm font-medium"
      style={{ color: "var(--st-text-muted)" }}
    >
      <FiChevronLeft size={15} /> {activity.title}
    </button>
  );

  return (
    <Modal
      open={open}
      onClose={close}
      disableClose={saving}
      title={form ? `${form.code} · ${form.label}` : step === "edit" ? "Corregir actividad" : activity.kindLabel}
      maxWidth={modalWidth}
    >
      <AnimatePresence mode="wait">
        {step === "detail" ? (
          <motion.div key="detail" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} className="space-y-4">
            <div className="flex items-start gap-4">
              <motion.span
                initial={{ scale: 0.6, rotate: -12 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 300, damping: 16 }}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
                style={{ background: tone.soft, color: tone.color }}
              >
                <Icon size={22} />
              </motion.span>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold leading-snug" style={{ color: "var(--st-text)" }}>{activity.title}</h3>
                <p className="mt-1 text-sm" style={{ color: "var(--st-text-muted)" }}>
                  {activity.date ? `${relativeDay(activity.date)} · ${formatDayLong(activity.date)}` : "Sin fecha"}
                  {activity.status ? ` · ${STATUS_LABEL[activity.status] || activity.status}` : ""}
                </p>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <Detail icon={FiUser} label="Responsable" value={activity.owner} />
              <Detail icon={FiClipboard} label="Cliente" value={activity.client} />
              <Detail icon={FiCalendar} label={activity.dateLabel || "Fecha"} value={activity.date ? formatDayLong(activity.date) : null} />
            </div>
            <Detail icon={FiFileText} label="Notas" value={activity.notes} />
            {activity.activityId && canAct ? (
              <div className="space-y-2 rounded-[var(--st-radius-md)] border p-3" style={{ borderColor: "var(--st-border)", background: "var(--st-surface-sunken)" }}>
                <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--st-text-muted)" }}>Resultado de la actividad</p>
                {resultRegistered ? (
                  <div className="space-y-1 text-sm" style={{ color: "var(--st-text)" }}>
                    <p className="font-semibold">{EXECUTION_LABEL[activity.executionStatus] || activity.executionStatus}</p>
                    {activity.executionStatus === "reprogramada" && activity.rescheduleDate ? (
                      <p style={{ color: "var(--st-text-muted)" }}>Nueva fecha propuesta: {formatDayLong(String(activity.rescheduleDate).slice(0, 10))}{activity.rescheduleStatus === "pending" ? " · pendiente de aprobación" : ""}</p>
                    ) : null}
                    {activity.executionObservations ? <p style={{ color: "var(--st-text-muted)" }}>{activity.executionObservations}</p> : null}
                  </div>
                ) : (<>
                {isRescheduled ? (
                  <p className="text-xs" style={{ color: "var(--st-text-muted)" }}>
                    Reprogramada{activity.rescheduleDate ? ` para ${formatDayLong(String(activity.rescheduleDate).slice(0, 10))}` : ""}{activity.rescheduleStatus === "pending" ? " · pendiente de aprobación" : ""}.
                    {activity.executionObservations ? ` ${activity.executionObservations}` : ""} Registra aquí el resultado final.
                  </p>
                ) : null}
                <select value={executionStatus} onChange={(e) => setExecutionStatus(e.target.value)} className={inputClass} style={inputStyle}>
                  <option value="pendiente">Pendiente</option><option value="realizada">Realizada</option><option value="no_realizada">No realizada</option><option value="reprogramada">Reprogramada</option><option value="cancelada">Cancelada</option>
                </select>
                {executionStatus === "reprogramada" ? <input type="date" value={rescheduleDate} onChange={(e) => setRescheduleDate(e.target.value)} className={inputClass} style={inputStyle} /> : null}
                <textarea rows={2} value={executionObservations} onChange={(e) => setExecutionObservations(e.target.value)} placeholder="Observaciones" className={inputClass} style={inputStyle} />
                <Button onClick={saveExecution} loading={saving} disabled={executionStatus === "pendiente"}>Guardar resultado</Button>
                </>)}
                {activity.rescheduleStatus === "pending" && canEdit ? <div className="flex gap-2"><Button variant="primary" onClick={async () => { await reviewTechnicalActivityReschedule(activity.activityId, "approved"); onDone?.(); onClose?.(); }}>Aprobar fecha</Button><Button variant="secondary" onClick={async () => { await reviewTechnicalActivityReschedule(activity.activityId, "rejected"); onDone?.(); onClose?.(); }}>Rechazar</Button></div> : null}
              </div>
            ) : null}

            {forms.length ? (
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--st-text-faint)" }}>
                  Formularios de campo
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {forms.map((key, i) => (
                    <FormTile key={key} formKey={key} index={i} compact onOpen={(k) => setStep(`form:${k}`)} />
                  ))}
                </div>
              </div>
            ) : null}

            <div className="flex flex-col gap-2 pt-1 sm:flex-row-reverse">
              {editable ? (
                <Button variant="secondary" leftIcon={FiEdit2} onClick={() => setStep("edit")} className="w-full justify-center sm:w-auto">
                  Corregir actividad
                </Button>
              ) : null}
              {activity.registrar && canAct ? (
                <Button leftIcon={FiClipboard} onClick={() => setStep("result")} className="w-full justify-center sm:w-auto">
                  Registrar resultado F.ST-07
                </Button>
              ) : null}
              {activity.sourcePath ? (
                <Button
                  rightIcon={FiArrowUpRight}
                  variant={activity.registrar && canAct ? "secondary" : "primary"}
                  onClick={() => {
                    close();
                    navigate(activity.sourcePath);
                  }}
                  className="w-full justify-center sm:w-auto"
                >
                  {activity.primaryLabel || "Abrir expediente"}
                </Button>
              ) : null}
            </div>
            {canEdit && !activity.activityId && activity.sourcePath ? (
              <p className="text-xs" style={{ color: "var(--st-text-faint)" }}>
                Esta actividad viene de su propio proceso: si tiene un error, corrígela en su expediente.
              </p>
            ) : null}
            {activity.registrar && !canAct ? (
              <p className="text-xs" style={{ color: "var(--st-text-faint)" }}>
                Solo el técnico asignado o la jefatura de servicio registran el resultado.
              </p>
            ) : null}
          </motion.div>
        ) : step === "edit" ? (
          <motion.div key="edit" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} className="space-y-3">
            {backButton}
            <EditActivityForm
              activity={activity}
              team={team}
              saving={saving}
              setSaving={setSaving}
              onBack={() => setStep("detail")}
              onSaved={() => {
                setStep("detail");
                onDone?.();
                onClose?.();
              }}
            />
          </motion.div>
        ) : form ? (
          <motion.div key={step} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} className="space-y-3">
            {backButton}
            <ServiceFormBody
              formKey={formKey}
              workflowContext={formContextFor(activity)}
              prefill={formPrefillFor(activity)}
              onCompleted={() => onDone?.()}
            />
          </motion.div>
        ) : (
          <motion.div key="result" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} className="space-y-3">
            {backButton}
            <Fst07ResultPanel minDate={activity.date} saving={saving} allowUpload={activity.registrar.allowUpload} onSubmit={submitResult} />
          </motion.div>
        )}
      </AnimatePresence>
    </Modal>
  );
};

export default ActivityModal;
