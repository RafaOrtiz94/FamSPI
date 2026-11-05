import React, { useEffect, useMemo, useState } from "react";
import { FiLoader, FiTruck } from "react-icons/fi";
import Modal from "../../../../../core/ui/components/Modal";

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, "0")}-${`${now.getDate()}`.padStart(2, "0")}`;
};

const fmt = (value) => Number(value || 0).toLocaleString("es-EC", { maximumFractionDigits: 3 });

const INPUT = "min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20";

/**
 * Registro de despacho: fecha y numero de egreso obligatorios, cantidades parten en 0
 * y se exige confirmacion explicita porque el despacho no se puede modificar despues.
 */
const ConsumableDispatchModal = ({ order, linesById, submitting, onClose, onSubmit }) => {
  const [dispatchDate, setDispatchDate] = useState(today);
  const [egresoNumber, setEgresoNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [qty, setQty] = useState({});
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    setDispatchDate(today());
    setEgresoNumber("");
    setNotes("");
    setQty({});
    setConfirmed(false);
  }, [order?.id]);

  const rows = useMemo(
    () => (order?.lines || []).filter((line) => Number(line.remaining_dispatch_units || 0) > 0),
    [order],
  );

  const parsed = rows.map((line) => {
    const value = Number(qty[line.id] || 0);
    return { line, value, invalid: !Number.isFinite(value) || value < 0 || value > Number(line.remaining_dispatch_units) };
  });
  const totalUnits = parsed.reduce((sum, row) => sum + (row.invalid ? 0 : row.value), 0);
  const linesWithUnits = parsed.filter((row) => !row.invalid && row.value > 0).length;
  const hasInvalid = parsed.some((row) => row.invalid);
  const canSubmit = !submitting && confirmed && !hasInvalid && totalUnits > 0 && egresoNumber.trim() && dispatchDate;

  const setAll = () => setQty(Object.fromEntries(rows.map((line) => [line.id, String(line.remaining_dispatch_units)])));

  const submit = () => {
    if (!canSubmit) return;
    onSubmit({
      dispatch_date: dispatchDate,
      egreso_number: egresoNumber.trim(),
      notes,
      lines: parsed.filter((row) => row.value > 0).map((row) => ({ order_line_id: row.line.id, sent_units: row.value })),
    });
  };

  return (
    <Modal open={!!order} onClose={onClose} title={order ? `Registrar despacho · Pedido #${order.id} (${order.period})` : ""} maxWidth="max-w-4xl">
      {order && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="space-y-2">
              <span className="text-xs font-medium text-ink-slate">Fecha de envio *</span>
              <input type="date" max={today()} value={dispatchDate} onChange={(e) => setDispatchDate(e.target.value)} className={INPUT} />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-medium text-ink-slate">Numero de egreso *</span>
              <input value={egresoNumber} onChange={(e) => setEgresoNumber(e.target.value)} placeholder="Ej. EG-000123" className={INPUT} />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-medium text-ink-slate">Notas</span>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className={INPUT} />
            </label>
          </div>

          <div className="flex items-center justify-between">
            <p className="text-xs text-warm-ash">Ingresa solo lo que sale fisicamente en este egreso. Lo no enviado queda pendiente.</p>
            <button type="button" onClick={setAll} className="text-xs font-semibold text-action-blue hover:underline">
              Enviar todo el restante
            </button>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-soft-border">
            <table className="min-w-full text-sm">
              <thead className="bg-paper-white text-warm-ash">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Item</th>
                  <th className="px-4 py-3 text-right font-semibold">Restante</th>
                  <th className="px-4 py-3 text-right font-semibold">Enviar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-soft-border">
                {parsed.map(({ line, invalid }) => {
                  const source = linesById.get(line.consumable_file_line_id);
                  return (
                    <tr key={line.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-ink-slate">{source?.item_name || `Linea ${line.consumable_file_line_id}`}</div>
                        <div className="text-xs text-warm-ash">{source?.item_type || ""}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-caution-amber">{fmt(line.remaining_dispatch_units)}</td>
                      <td className="px-4 py-3 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.001"
                          max={line.remaining_dispatch_units}
                          value={qty[line.id] ?? ""}
                          placeholder="0"
                          onChange={(e) => setQty((prev) => ({ ...prev, [line.id]: e.target.value }))}
                          className={`min-h-11 w-28 rounded-xl border px-3 text-right font-mono text-sm focus:outline-none focus:ring-2 ${invalid ? "border-red-400 focus:ring-red-200" : "border-slate-300 focus:border-action-blue focus:ring-sky-signal/20"}`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p>
              Resumen: <strong>{fmt(totalUnits)}</strong> unidades en <strong>{linesWithUnits}</strong> linea(s)
              {egresoNumber.trim() ? <> · egreso <strong>{egresoNumber.trim()}</strong></> : null}
              {dispatchDate ? <> · {dispatchDate}</> : null}
            </p>
            {hasInvalid && <p className="mt-1 text-red-700">Hay cantidades mayores al restante o invalidas.</p>}
            <label className="mt-2 flex items-start gap-2">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
              <span>Confirmo que los datos son correctos. El despacho registrado no se podra modificar.</span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="min-h-11 rounded-2xl border border-soft-border px-4 text-sm font-semibold text-ink-slate hover:bg-paper-white">
              Cancelar
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit}
              className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? <FiLoader className="animate-spin" size={14} /> : <FiTruck size={14} />}
              Confirmar despacho
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default ConsumableDispatchModal;
