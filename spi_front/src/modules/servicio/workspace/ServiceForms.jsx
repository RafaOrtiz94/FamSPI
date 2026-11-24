import React, { Suspense } from "react";
import { motion } from "framer-motion";
import Modal from "../../../core/ui/components/Modal";
import { SERVICE_FORMS } from "./formRegistry";
import { TONE_STYLE } from "./activityModel";
import { LoadingState } from "./WorkspaceUi";

/** Cuerpo de un formulario de campo (sin marco): se usa dentro del modal de actividad o de ServiceFormModal. */
export const ServiceFormBody = ({ formKey, workflowContext = null, prefill = null, onCompleted }) => {
  const form = SERVICE_FORMS[formKey];
  if (!form) return null;
  const { Component } = form;
  return (
    <Suspense fallback={<LoadingState label={`Abriendo ${form.code}…`} />}>
      <Component workflowContext={workflowContext} prefill={prefill} onCompleted={onCompleted} hideHeader />
    </Suspense>
  );
};

/** Modal de un formulario de campo lanzado desde la agenda, el inicio o Aplicaciones. */
export const ServiceFormModal = ({ formKey, open, onClose, workflowContext = null, prefill = null, onCompleted }) => {
  const form = SERVICE_FORMS[formKey];
  if (!form) return null;
  return (
    <Modal open={open} onClose={onClose} title={`${form.code} · ${form.label}`} maxWidth={form.maxWidth}>
      <div className="st-scope">
        <ServiceFormBody formKey={formKey} workflowContext={workflowContext} prefill={prefill} onCompleted={onCompleted} />
      </div>
    </Modal>
  );
};

/** Botón de formulario: ícono con su tono, código y descripción corta. */
export const FormTile = ({ formKey, onOpen, index = 0, compact = false }) => {
  const form = SERVICE_FORMS[formKey];
  if (!form) return null;
  const tone = TONE_STYLE[form.tone] || TONE_STYLE.neutral;
  const Icon = form.Icon;
  return (
    <motion.button
      type="button"
      onClick={() => onOpen(formKey)}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05 }}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.98 }}
      className={`group flex w-full items-start gap-3 rounded-[var(--st-radius-md)] border text-left ${compact ? "p-2.5" : "p-3"}`}
      style={{ borderColor: "var(--st-border)", background: "var(--st-surface)" }}
    >
      <motion.span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
        style={{ background: tone.soft, color: tone.color }}
        whileHover={{ rotate: -8, scale: 1.08 }}
      >
        <Icon size={17} />
      </motion.span>
      <span className="min-w-0">
        <span className="block text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: tone.color }}>{form.code}</span>
        <span className="block text-sm font-medium leading-snug" style={{ color: "var(--st-text)" }}>{form.label}</span>
        {!compact ? <span className="mt-0.5 block text-xs" style={{ color: "var(--st-text-muted)" }}>{form.hint}</span> : null}
      </span>
    </motion.button>
  );
};
