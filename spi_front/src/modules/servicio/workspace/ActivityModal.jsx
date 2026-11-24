import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { FiArrowUpRight, FiCalendar, FiUser, FiFileText, FiClipboard, FiChevronLeft } from "react-icons/fi";
import Modal from "../../../core/ui/components/Modal";
import Button from "../../../core/ui/components/Button";
import { useUI } from "../../../core/ui/UIContext";
import Fst07ResultPanel from "../components/solicitudes/Fst07ResultPanel";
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

/**
 * Modal de una actividad del área. canAct: quien puede ejecutar la acción
 * (el técnico asignado o la jefatura); el resto solo consulta.
 */
const ActivityModal = ({ activity, open, onClose, onDone, canAct = false }) => {
  const navigate = useNavigate();
  const { showToast } = useUI();
  const [step, setStep] = useState("detail");
  const [saving, setSaving] = useState(false);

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

  const formKey = step.startsWith("form:") ? step.slice(5) : null;
  const form = formKey ? SERVICE_FORMS[formKey] : null;
  const forms = canAct ? formsForCategory(activity.category) : [];
  const modalWidth = form ? form.maxWidth : step === "result" ? "max-w-2xl" : "max-w-lg";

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
      title={form ? `${form.code} · ${form.label}` : activity.kindLabel}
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
            {activity.registrar && !canAct ? (
              <p className="text-xs" style={{ color: "var(--st-text-faint)" }}>
                Solo el técnico asignado o la jefatura de servicio registran el resultado.
              </p>
            ) : null}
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
