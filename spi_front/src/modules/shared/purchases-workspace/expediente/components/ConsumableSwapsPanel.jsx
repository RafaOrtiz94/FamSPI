import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiCheck, FiPlus, FiRepeat, FiTrash2, FiX, FiZap } from "react-icons/fi";
import Modal from "../../../../../core/ui/components/Modal";
import { useUI } from "../../../../../core/ui/UIContext";
import {
  createConsumableSwap,
  listConsumableSwaps,
  previewConsumableSwap,
  reviewConsumableSwap,
  suggestConsumableSwap,
} from "../../../../../core/api/consumableFilesApi";
import { fmtQty } from "../../../consumables/UnitEquivalence";

const fmt = fmtQty;
const money = (value) => Number(value || 0).toLocaleString("es-EC", { style: "currency", currency: "USD" });
const apiMessage = (error, fallback) => error?.response?.data?.message || fallback;
const STATUS = {
  pending: ["por aprobar", "bg-amber-100 text-amber-800"],
  approved: ["aprobado", "bg-emerald-100 text-emerald-800"],
  rejected: ["rechazado", "bg-red-100 text-red-700"],
  cancelled: ["cancelado", "bg-slate-100 text-slate-600"],
};
const INPUT = "min-h-10 rounded-xl border border-slate-300 px-3 text-sm focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20";

/**
 * Canjes: reforzar un item cediendo saldo libre de otros del mismo expediente.
 * showMoney: solo operaciones/gerencia ven montos; el comercial ve el % de cobertura.
 */
const ConsumableSwapsPanel = ({ fileId, lines, canRequest, canReview, showMoney, onApplied }) => {
  const { showToast } = useUI();
  const [swaps, setSwaps] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [targetUnits, setTargetUnits] = useState("");
  const [sources, setSources] = useState([]);
  const [reason, setReason] = useState("");

  const load = useCallback(() => {
    listConsumableSwaps(fileId).then(setSwaps).catch(() => setSwaps([]));
  }, [fileId]);
  useEffect(() => { load(); }, [load]);

  // Sin acceso a montos el servidor solo envia has_price; la cobertura la calcula el servidor.
  const priced = useMemo(() => lines.filter((line) => (Number(line.unit_price) > 0 || line.has_price) && Number(line.max_units) > 0), [lines]);
  const byId = useMemo(() => new Map(priced.map((line) => [String(line.id), line])), [priced]);
  const target = byId.get(String(targetId));
  const targetValue = target ? Number(targetUnits || 0) * Number(target.unit_price) : 0;
  const givenValue = sources.reduce((sum, s) => sum + Number(s.units || 0) * Number(byId.get(String(s.line_id))?.unit_price || 0), 0);
  const [remoteCoverage, setRemoteCoverage] = useState(0);
  const previewKey = !showMoney && targetId && Number(targetUnits) > 0 ? JSON.stringify([targetId, targetUnits, sources]) : "";
  useEffect(() => {
    if (!previewKey) { setRemoteCoverage(0); return undefined; }
    let alive = true;
    const timer = setTimeout(() => {
      const [t, u, src] = JSON.parse(previewKey);
      previewConsumableSwap(fileId, { targetLineId: t, targetUnits: Number(u), sources: src.map((x) => ({ line_id: x.line_id, units: Number(x.units || 0) })) })
        .then((r) => alive && setRemoteCoverage(Math.round(Number(r.coverage_pct || 0))))
        .catch(() => alive && setRemoteCoverage(0));
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [previewKey, fileId]);
  const coverage = showMoney ? (targetValue > 0 ? Math.round((givenValue / targetValue) * 100) : 0) : remoteCoverage;
  const invalidSource = sources.some((s) => {
    const line = byId.get(String(s.line_id));
    return !line || !(Number(s.units) > 0) || Number(s.units) > Number(line.available_units) || String(s.line_id) === String(targetId);
  });
  const canSubmit = !busy && target && Number(targetUnits) > 0 && sources.length && !invalidSource && coverage >= 100;

  const reset = () => { setTargetId(""); setTargetUnits(""); setSources([]); setReason(""); };

  const suggest = async () => {
    if (!target || !(Number(targetUnits) > 0)) return;
    setBusy(true);
    try {
      const result = await suggestConsumableSwap(fileId, { targetLineId: target.id, targetUnits: Number(targetUnits) });
      if (!result.covered) showToast(result.message, "error");
      setSources((result.sources || []).map((s) => ({ line_id: String(s.line_id), units: String(s.units) })));
    } catch (error) {
      showToast(apiMessage(error, "No se pudo sugerir el canje"), "error");
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    setBusy(true);
    try {
      await createConsumableSwap(fileId, {
        targetLineId: target.id,
        targetUnits: Number(targetUnits),
        sources: sources.map((s) => ({ line_id: Number(s.line_id), units: Number(s.units) })),
        reason,
      });
      showToast("Canje enviado a operaciones para aprobacion", "success");
      setOpen(false);
      reset();
      load();
    } catch (error) {
      showToast(apiMessage(error, "No se pudo solicitar el canje"), "error");
    } finally {
      setBusy(false);
    }
  };

  const review = async (swap, decision) => {
    // Rechazo: motivo obligatorio (el asesor necesita saber por que). Aprobacion: nota opcional.
    const notes = window.prompt(decision === "rejected" ? "Motivo del rechazo (obligatorio)" : "Nota para el asesor (opcional)");
    if (notes === null) return;
    if (decision === "rejected" && notes.trim().length < 5) {
      showToast("Escribe el motivo del rechazo (minimo 5 caracteres)", "error");
      return;
    }
    try {
      const result = await reviewConsumableSwap(swap.id, { decision, notes });
      showToast(decision === "approved" ? "Canje aprobado: maximos ajustados" : "Canje rechazado", "success");
      load();
      if (decision === "approved") onApplied?.(result.detail);
    } catch (error) {
      showToast(apiMessage(error, "No se pudo revisar el canje"), "error");
    }
  };

  if (!canRequest && !swaps.length) return null;

  return (
    <section className="rounded-2xl border border-soft-border bg-white p-5 shadow-ambient">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <FiRepeat className="text-action-blue" size={16} />
            <h4 className="text-base font-semibold text-ink-slate">Canjes</h4>
          </div>
          <p className="mt-1 text-sm text-warm-ash">Refuerza un item cediendo saldo que no se va a usar de otros, por igual o mayor valor.</p>
        </div>
        {canRequest && (
          <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-10 items-center gap-2 self-start rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700">
            <FiPlus size={14} /> Solicitar canje
          </button>
        )}
      </div>

      {swaps.length > 0 && (
        <ul className="mt-4 divide-y divide-soft-border rounded-2xl border border-soft-border">
          {swaps.map((swap) => {
            const [label, tone] = STATUS[swap.status] || [swap.status, "bg-slate-100"];
            return (
              <li key={swap.id} className="flex flex-col gap-2 px-4 py-3 text-sm lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <p className="text-ink-slate">
                    <span className={`mr-2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>
                    <b>+{fmt(swap.target_units)} u</b> {swap.target_item_name}
                    {showMoney && <span className="text-warm-ash"> · {money(swap.target_value)}</span>}
                  </p>
                  <p className="mt-1 text-xs text-warm-ash">
                    Cede: {swap.sources.map((s) => `${s.item_name} (−${fmt(s.units)} u)`).join(", ")}
                    {showMoney && ` · ${money(swap.given_value)}`}
                  </p>
                  <p className="text-[11px] text-warm-ash">
                    #{swap.id} · {swap.requested_by_name || "—"} · {new Date(swap.requested_at).toLocaleDateString("es-EC")}
                    {swap.reason && ` · "${swap.reason}"`}
                    {swap.review_notes && ` · Revision: ${swap.review_notes}`}
                  </p>
                </div>
                {canReview && swap.status === "pending" && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => review(swap, "approved")} className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-operative-green px-3 text-xs font-semibold text-white hover:bg-green-700">
                      <FiCheck size={13} /> Aprobar
                    </button>
                    <button type="button" onClick={() => review(swap, "rejected")} className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-red-200 px-3 text-xs font-semibold text-red-700 hover:bg-red-50">
                      <FiX size={13} /> Rechazar
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={open} onClose={() => { if (!busy) { setOpen(false); reset(); } }} title="Solicitar canje" maxWidth="max-w-3xl">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
            <label className="space-y-1">
              <span className="text-xs font-medium text-ink-slate">Item que necesitas reforzar *</span>
              <select value={targetId} onChange={(e) => { setTargetId(e.target.value); setSources([]); }} className={`${INPUT} w-full`}>
                <option value="">Selecciona…</option>
                {priced.map((line) => (
                  <option key={line.id} value={line.id}>{line.item_name} (saldo del contrato {fmt(line.available_units)} u)</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-ink-slate">Unidades extra *</span>
              <input type="number" min="1" step="1" value={targetUnits} onChange={(e) => setTargetUnits(e.target.value)} className={`${INPUT} w-full text-right font-mono`} />
            </label>
          </div>
          {lines.length > priced.length && (
            <p className="text-xs text-warm-ash">Solo aparecen items con precio. Si falta alguno, pide a operaciones que lo fije.</p>
          )}

          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-ink-slate">Items que cedes</p>
            <div className="flex gap-3">
              <button type="button" onClick={suggest} disabled={!target || !(Number(targetUnits) > 0) || busy} className="inline-flex items-center gap-1 text-xs font-semibold text-action-blue hover:underline disabled:opacity-50">
                <FiZap size={13} /> Sugerir automaticamente
              </button>
              <button type="button" onClick={() => setSources((prev) => [...prev, { line_id: "", units: "" }])} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-slate hover:underline">
                <FiPlus size={13} /> Agregar item
              </button>
            </div>
          </div>
          {!sources.length ? (
            <p className="rounded-xl border border-dashed border-soft-border px-4 py-4 text-center text-xs text-warm-ash">
              Usa "Sugerir automaticamente" o agrega items que no se van a usar.
            </p>
          ) : (
            <ul className="space-y-2">
              {sources.map((source, index) => {
                const line = byId.get(String(source.line_id));
                const over = line && Number(source.units) > Number(line.available_units);
                return (
                  <li key={index} className="grid gap-2 sm:grid-cols-[1fr_120px_auto]">
                    <select
                      value={source.line_id}
                      onChange={(e) => setSources((prev) => prev.map((s, i) => (i === index ? { ...s, line_id: e.target.value } : s)))}
                      className={INPUT}
                    >
                      <option value="">Selecciona…</option>
                      {priced.filter((l) => String(l.id) !== String(targetId) && Number(l.available_units) > 0).map((l) => (
                        <option key={l.id} value={l.id}>{l.item_name} (libre {fmt(l.available_units)} u)</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={source.units}
                      onChange={(e) => setSources((prev) => prev.map((s, i) => (i === index ? { ...s, units: e.target.value } : s)))}
                      className={`${INPUT} text-right font-mono ${over ? "border-red-400" : ""}`}
                    />
                    <button type="button" aria-label="Quitar" onClick={() => setSources((prev) => prev.filter((_, i) => i !== index))} className="inline-flex min-h-10 items-center justify-center rounded-xl border border-soft-border px-3 text-alert-red hover:bg-red-50">
                      <FiTrash2 size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className={`rounded-2xl border px-4 py-3 text-sm ${coverage >= 100 ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
            <div className="flex items-center justify-between">
              <span>Cobertura del valor necesario</span>
              <b className="font-mono">{coverage} %</b>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white">
              <div className={`h-full ${coverage >= 100 ? "bg-emerald-500" : "bg-amber-500"}`} style={{ width: `${Math.min(100, coverage)}%` }} />
            </div>
            {showMoney && <p className="mt-1 text-xs">Necesario {money(targetValue)} · Cedido {money(givenValue)}</p>}
            {coverage > 100 && <p className="mt-1 text-xs">Lo que excede el 100 % no se aprovecha.</p>}
            {invalidSource && sources.length > 0 && <p className="mt-1 text-xs text-red-700">Revisa los items cedidos: hay cantidades mayores al saldo del contrato o sin seleccionar.</p>}
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-ink-slate">Motivo</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej. el cliente consume mas ALB2 y no usa CREA" className={`${INPUT} w-full`} />
          </label>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setOpen(false); reset(); }} disabled={busy} className="min-h-10 rounded-2xl border border-soft-border px-4 text-sm font-semibold text-ink-slate">
              Cancelar
            </button>
            <button type="button" onClick={submit} disabled={!canSubmit} className="min-h-10 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white disabled:opacity-50">
              Enviar a aprobacion
            </button>
          </div>
        </div>
      </Modal>
    </section>
  );
};

export default ConsumableSwapsPanel;
