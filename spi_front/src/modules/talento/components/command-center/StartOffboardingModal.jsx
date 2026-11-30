import React, { useEffect, useState } from "react";
import { FiAlertTriangle, FiLogOut } from "react-icons/fi";
import Modal from "../../../../core/ui/components/Modal";
import IconIllustration from "../../../../core/ui/components/IconIllustration";

const REASONS = ["Renuncia voluntaria", "Despido", "Fin de contrato", "Mutuo acuerdo", "Otro"];

// Confirma el inicio de una desvinculacion pidiendo el motivo (antes: window.confirm sin motivo)
export default function StartOffboardingModal({ collaborator, starting = false, onCancel, onConfirm }) {
  const [reason, setReason] = useState(REASONS[0]);
  const [detail, setDetail] = useState("");

  useEffect(() => {
    if (collaborator) {
      setReason(REASONS[0]);
      setDetail("");
    }
  }, [collaborator]);

  const name = collaborator?.fullname || collaborator?.email || "el colaborador";
  const fullReason = [reason, detail.trim()].filter(Boolean).join(": ");

  return (
    <Modal isOpen={Boolean(collaborator)} onClose={starting ? undefined : onCancel} title="Iniciar desvinculación" maxWidth="max-w-lg">
      <div className="flex items-center gap-4">
        <IconIllustration icon={FiLogOut} accents={[FiAlertTriangle]} tone="amber" size="sm" />
        <p className="text-sm text-slate-600">
          Se abrirá el proceso de salida de <span className="font-semibold text-slate-900">{name}</span>: etapa operativa
          (equipos y accesos), financiera (liquidación) y cierre del usuario. Sigue activo hasta el cierre.
        </p>
      </div>
      <fieldset className="mt-5">
        <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Motivo</legend>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              aria-pressed={reason === r}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                reason === r ? "bg-blue-600 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="mt-4 block">
        <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">Detalle (opcional)</span>
        <textarea
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          rows={3}
          maxLength={500}
          placeholder="Fecha prevista de salida, observaciones…"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
        />
      </label>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={starting} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => onConfirm(collaborator, fullReason)}
          disabled={starting}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60"
        >
          <FiLogOut size={14} /> {starting ? "Iniciando…" : "Iniciar desvinculación"}
        </button>
      </div>
    </Modal>
  );
}
