import React, { useCallback, useEffect, useState } from "react";
import { FiRotateCcw } from "react-icons/fi";
import { listExpiredViaticos, reopenExpiredViatico } from "../../../../core/api/viaticosApi";
import { useUI } from "../../../../core/ui/UIContext";
import ViaticosActionModal from "./ViaticosActionModal";
import { SURFACE, BTN_SECONDARY, fmtDate } from "./viaticosShared";

// Talento Humano: salidas vencidas por no enviarse hasta el domingo 23:59. Se puede reabrir cada una una sola vez.
export default function ViaticosExpiredPanel({ onReopened }) {
  const { showToast } = useUI();
  const [items, setItems] = useState([]);
  const [target, setTarget] = useState(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => listExpiredViaticos().then(setItems).catch(() => setItems([])), []);
  useEffect(() => { load(); }, [load]);

  const confirm = async () => {
    setSaving(true);
    try {
      await reopenExpiredViatico(target.id, reason.trim());
      showToast("Viatico reabierto hasta el proximo domingo 23:59", "success");
      setTarget(null);
      setReason("");
      await load();
      onReopened?.();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo reabrir", "error");
    } finally {
      setSaving(false);
    }
  };

  if (!items.length) return null;
  return (
    <div className={`${SURFACE} p-4`}>
      <h2 className="text-sm font-semibold text-slate-900">Viaticos vencidos ({items.length})</h2>
      <p className="mt-0.5 text-xs text-slate-600">No se enviaron hasta el domingo 23:59 de la semana del viaje. Reabre solo con un motivo justificado; cada salida admite una reapertura.</p>
      <ul className="mt-3 divide-y divide-slate-200">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
            <span className="text-slate-900">
              <strong>{item.requester_name}</strong> · {fmtDate(item.visit_date)} {item.city || ""} · {item.invoices} factura(s) · vencio {fmtDate(item.expired_at)}
            </span>
            {Number(item.expired_reopen_count || 0) > 0
              ? <span className="text-slate-600">Ya se reabrio una vez</span>
              : (
                <button type="button" className={BTN_SECONDARY} onClick={() => setTarget(item)}>
                  <FiRotateCcw size={12} /> Reabrir
                </button>
              )}
          </li>
        ))}
      </ul>
      <ViaticosActionModal
        open={Boolean(target)}
        title="Reabrir viatico vencido"
        description="El colaborador tendra hasta el proximo domingo 23:59 para enviarlo. Queda registrado con tu motivo."
        label="Motivo de la reapertura"
        value={reason}
        onChange={setReason}
        onClose={() => { if (!saving) { setTarget(null); setReason(""); } }}
        onConfirm={confirm}
        confirmLabel="Reabrir"
        required
        multiline
        loading={saving}
      />
    </div>
  );
}
