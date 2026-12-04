import React, { useCallback, useEffect, useState } from "react";
import { FiAlertTriangle } from "react-icons/fi";
import Modal from "./Modal";

// Un modal = una decision. Sustituye a window.confirm / window.prompt:
// - sin `minLength`: solo confirma ("¿Continuar?").
// - con `minLength`: pide un motivo obligatorio, validado junto al campo.
// `destructive` pone el boton de confirmar con borde rosa (nunca relleno rojo).
const ReasonModal = ({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  busyLabel = "Guardando…",
  reasonLabel = "Motivo (obligatorio)",
  placeholder = "",
  minLength = 0,
  destructive = false,
  busy = false,
  onCancel,
  onConfirm,
}) => {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const needsReason = minLength > 0;
  const trimmed = reason.trim();
  const tooShort = needsReason && trimmed.length > 0 && trimmed.length < minLength;
  const canSubmit = !busy && (!needsReason || trimmed.length >= minLength);

  const submit = (event) => {
    event.preventDefault();
    if (canSubmit) onConfirm(trimmed);
  };

  return (
    <Modal open={open} onClose={busy ? undefined : onCancel} title={title} maxWidth="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <div className={`flex items-start gap-3 rounded-2xl border p-3 ${destructive ? "border-rose-100 bg-rose-50/60" : "border-sky-100 bg-sky-50/60"}`}>
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${destructive ? "bg-rose-50 text-rose-600" : "bg-sky-50 text-sky-600"}`}>
            <FiAlertTriangle size={18} aria-hidden="true" />
          </span>
          <p className="text-sm text-slate-700">{description}</p>
        </div>

        {needsReason ? (
          <label className="flex flex-col gap-2 text-sm">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{reasonLabel}</span>
            <textarea
              autoFocus
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              placeholder={placeholder}
              aria-invalid={tooShort}
              className={`w-full resize-none rounded-xl border bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:ring-2 ${
                tooShort ? "border-rose-300 focus:ring-rose-100" : "border-slate-200 focus:border-blue-400 focus:ring-blue-100"
              }`}
            />
            {tooShort ? <span className="text-xs text-rose-700">El motivo debe tener al menos {minLength} caracteres.</span> : null}
          </label>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] disabled:opacity-60"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition active:scale-[0.97] disabled:opacity-50 ${
              destructive ? "border border-rose-200 bg-white text-rose-700 hover:bg-rose-50" : "bg-blue-600 text-white hover:bg-blue-700"
            }`}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default ReasonModal;

// Reemplazo directo de window.confirm: `if (!(await confirm({ title, description }))) return;`
// y dibujar `dialog` en el JSX del componente.
export function useConfirmDialog() {
  const [state, setState] = useState(null);
  const confirm = useCallback((options = {}) => new Promise((resolve) => setState({ ...options, resolve })), []);
  const close = (value) => {
    state?.resolve(value);
    setState(null);
  };
  const dialog = (
    <ReasonModal
      open={Boolean(state)}
      title={state?.title || "Confirmar"}
      description={state?.description}
      confirmLabel={state?.confirmLabel || "Confirmar"}
      destructive={Boolean(state?.destructive)}
      onCancel={() => close(false)}
      onConfirm={() => close(true)}
    />
  );
  return [confirm, dialog];
}
