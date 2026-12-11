import React, { useEffect, useState } from "react";
import { FiPauseCircle } from "react-icons/fi";
import Modal from "../../../core/ui/components/Modal";
import { toStatusLabel } from "../../../core/utils/workflowUi";

// Captura el motivo de espera (u otro comentario obligatorio de cambio de
// estado) con validacion inline. Reemplaza window.prompt(). Un modal = una
// decision: el motivo queda registrado en el historial del ticket.
const TicketStatusChangeModal = ({ open, ticketCode, nextStatus, onCancel, onConfirm, submitting = false }) => {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const trimmed = reason.trim();
  const tooShort = trimmed.length > 0 && trimmed.length < 3;
  const canSubmit = trimmed.length >= 3 && !submitting;

  return (
    <Modal open={open} onClose={onCancel} title={`Pasar a ${toStatusLabel(nextStatus).toLowerCase()}`}>
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-2xl border border-amber-100 bg-amber-50/60 p-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            <FiPauseCircle size={18} aria-hidden="true" />
          </span>
          <p className="text-sm text-slate-700">
            Vas a mover el ticket <span className="font-mono font-semibold text-slate-900">{ticketCode}</span> a{" "}
            <span className="font-semibold text-slate-900">{toStatusLabel(nextStatus)}</span>. Cuéntanos por qué para que quede en el historial.
          </p>
        </div>

        <label className="flex flex-col gap-2 text-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Motivo (obligatorio)</span>
          <textarea
            autoFocus
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            placeholder="Ej. En espera de respuesta del proveedor"
            aria-invalid={tooShort}
            className={`w-full resize-none rounded-xl border bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:ring-2 ${
              tooShort ? "border-rose-300 focus:ring-rose-100" : "border-slate-200 focus:border-blue-400 focus:ring-blue-100"
            }`}
          />
          {tooShort ? <span className="text-xs text-rose-700">El motivo debe tener al menos 3 caracteres.</span> : null}
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] disabled:opacity-60"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => onConfirm(trimmed)}
            className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:opacity-50"
          >
            {submitting ? "Guardando…" : "Confirmar cambio"}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default TicketStatusChangeModal;
