import React, { useCallback, useEffect, useMemo, useState } from "react";
import { HeroButton, PageHero } from "../../../core/ui/components/PageKit";
import { FiAlertTriangle, FiCheck, FiCheckCircle, FiChevronDown, FiChevronUp, FiCreditCard, FiDollarSign, FiDownload, FiFileText, FiRefreshCw, FiTruck, FiUsers, FiX } from "react-icons/fi";
import {
  listViaticosFinanceReview,
  approveViaticoSegment,
  batchPayViaticos,
  requestViaticoCorrection,
  exportViaticosUserReport,
  getViaticoConfigPolicy,
  listViaticoKmRates,
  setViaticoKmRate,
  listViaticoFuelPrices,
  setViaticoFuelPrice,
} from "../../../core/api/viaticosApi";
import { useAuth } from "../../../core/auth/AuthContext";
import { useConfirmDialog } from "../../../core/ui/components/ReasonModal";
import { useUI } from "../../../core/ui/UIContext";
import { DATA_UPDATE_SCOPES, useScopedAutoUpdate } from "../../../core/api";
import { WORKSPACE_PAGE_CLASS } from "../../../core/ui/workspaceLayout";
import ViaticosMonthBatchModal from "../components/viaticos/ViaticosMonthBatchModal";
import ViaticosActionModal from "../components/viaticos/ViaticosActionModal";
import ViaticosCorporateCardsPanel from "../components/viaticos/ViaticosCorporateCardsPanel";
import {
  toMoney, fmtDate, currentMonthKey, monthRange, groupByCollaborator,
  groupByMonth, exportToCsv,
  SURFACE, FOCUS, CONTROL,
  BTN_PRIMARY, BTN_SECONDARY, BTN_SUCCESS, BTN_WARN,
  Spinner, EmptyState, StatusBadge, WorkflowBadge, AvatarInitials,
  ProcessingBadge, getSegmentByType, getSegmentAmount, segmentNeedsReview, segmentAwaitingApproval, segmentIsLiquidated,
} from "../components/viaticos/viaticosShared";

// ── Month selector ─────────────────────────────────────────────────────────────

function buildMonthOptions() {
  const options = [];
  const now = new Date();
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = d.toISOString().slice(0, 7);
    const [yr, mo] = key.split("-");
    const label = new Date(Number(yr), Number(mo) - 1, 1)
      .toLocaleString("es-EC", { month: "long", year: "numeric" });
    options.push({ key, label: label.charAt(0).toUpperCase() + label.slice(1) });
  }
  return options;
}

// ── Collaborator row ───────────────────────────────────────────────────────────

function CollaboratorRow({ collab, selectedMonth, policy, canPayCash, showToast, showLoader, hideLoader, onRefresh }) {
  const [expanded, setExpanded]             = useState(false);
  const [batchTarget, setBatchTarget]       = useState(null);
  const [actingId, setActingId]             = useState(null);
  const [payingIds, setPayingIds]           = useState({});
  const [paymentTarget, setPaymentTarget]   = useState(null);
  const [paymentReference, setPaymentReference] = useState("");
  const [correctionId, setCorrectionId]     = useState(null);
  const [correctionNote, setCorrectionNote] = useState("");
  const [correctionSaving, setCorrectionSaving] = useState(false);

  const monthItems = useMemo(() =>
    collab.items.filter((a) => String(a.visit_date || "").slice(0, 7) === selectedMonth),
    [collab.items, selectedMonth]
  );

  const pendingCount = monthItems.filter((a) =>
    segmentAwaitingApproval(a, "with_card")
  ).length;

  const readyToPay = monthItems.filter((a) => {
    const cash = getSegmentByType(a, "without_card");
    return canPayCash && String(cash?.workflow_status || "").toLowerCase() === "aprobado";
  });

  const monthGroups = useMemo(() => groupByMonth(collab.items), [collab.items]);

  const monthTotal = monthItems.reduce((s, a) => s + Number(a.amount || 0), 0);
  const cardTotal  = monthItems.reduce((s, a) => s + Number(a.total_with_card || 0), 0);
  const totalPaid  = monthItems.filter((a) => a.status === "paid").reduce((s, a) => s + Number(a.amount || 0), 0);

  const handleApprove = async (viatico) => {
    setActingId(viatico.id); showLoader("Aprobando bloque tarjeta...");
    try {
      await approveViaticoSegment(viatico.id);
      showToast("Aprobado por finanzas", "success");
      onRefresh();
    } catch (err) { showToast(err?.response?.data?.message || "Error", "error"); }
    finally { setActingId(null); hideLoader(); }
  };

  const handlePay = async (viaticoIds, paymentRef = "") => {
    const idKey = viaticoIds.join(",");
    setPayingIds((p) => ({ ...p, [idKey]: true }));
    showLoader("Registrando pago...");
    try {
      await batchPayViaticos({ allowance_ids: viaticoIds, payment_reference: String(paymentRef || "").trim() });
      showToast("Pago registrado", "success");
      setPaymentTarget(null);
      setPaymentReference("");
      onRefresh();
    } catch (err) { showToast(err?.response?.data?.message || "Error registrando pago", "error"); }
    finally { setPayingIds((p) => ({ ...p, [idKey]: false })); hideLoader(); }
  };

  const handleSendCorrection = async (viatico) => {
    if (!correctionNote.trim()) return;
    setCorrectionSaving(true);
    try {
      await requestViaticoCorrection(viatico.id, correctionNote.trim());
      showToast("Correccion solicitada", "success");
      setCorrectionId(null); setCorrectionNote("");
      onRefresh();
    } catch (err) { showToast(err?.response?.data?.message || "Error", "error"); }
    finally { setCorrectionSaving(false); }
  };

  return (
    <>
      <ViaticosActionModal
        open={Boolean(paymentTarget)}
        title="Registrar pago mensual"
        description={paymentTarget ? `Vas a registrar en un solo pago las ${paymentTarget.ids.length} salida(s) aprobadas de ${collab.name} correspondientes a ${paymentTarget.monthLabel}.` : ""}
        label="Referencia de pago"
        value={paymentReference}
        onChange={setPaymentReference}
        onClose={() => {
          if (paymentTarget?.loading) return;
          setPaymentTarget(null);
          setPaymentReference("");
        }}
        onConfirm={() => paymentTarget && handlePay(paymentTarget.ids, paymentReference)}
        confirmLabel="Registrar pago del mes"
        placeholder="Transferencia, cheque o referencia bancaria"
      />
      {batchTarget && (
        <ViaticosMonthBatchModal
          viaticos={batchTarget.viaticos}
          monthLabel={batchTarget.monthLabel}
          collaboratorName={collab.name}
          policy={policy}
          reviewerMode="finance"
          onRequestCorrection={async (vid, obs) => {
            await requestViaticoCorrection(vid, obs);
            onRefresh();
          }}
          onClose={() => setBatchTarget(null)}
          onRefresh={onRefresh}
          showToast={showToast} showLoader={showLoader} hideLoader={hideLoader}
        />
      )}

      <div className="border-b border-slate-200 last:border-0">
        {/* Row header */}
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className={`group flex w-full items-center gap-3 px-5 py-4 text-left transition hover:bg-slate-50 active:bg-slate-50 ${FOCUS}`}>
          <AvatarInitials name={collab.name} />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate">{collab.name}</p>
            <div className="mt-0.5 flex gap-3 text-xs text-slate-600">
              <span>{monthItems.length} salidas</span>
              <span className="font-mono text-slate-600 font-semibold">{toMoney(monthTotal)}</span>
              {cardTotal > 0 && <span className="font-mono text-sky-700">Tarjeta: {toMoney(cardTotal)}</span>}
            </div>
          </div>
          <div className="shrink-0 flex items-center gap-2">
            {pendingCount > 0 && (
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700">
                {pendingCount} por aprobar
              </span>
            )}
            {readyToPay.length > 0 && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">
                {readyToPay.length} listo{readyToPay.length !== 1 ? "s" : ""} para pagar
              </span>
            )}
            {pendingCount === 0 && readyToPay.length === 0 && monthItems.length > 0 && totalPaid > 0 && (
              <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
                <FiCheckCircle size={12} /> Pagado
              </span>
            )}
            {expanded ? <FiChevronUp size={15} className="text-slate-600" /> : <FiChevronDown size={15} className="text-slate-600" />}
          </div>
        </button>

        {/* Expanded content */}
        {expanded && (
          <div className="bg-slate-50 border-t border-slate-200">
            {/* Pay all ready-to-pay CTA */}
            {readyToPay.length > 0 && (
              <div className="mx-5 my-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-emerald-50 px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-emerald-900">
                    {readyToPay.length} viatico{readyToPay.length !== 1 ? "s" : ""} listo{readyToPay.length !== 1 ? "s" : ""} para pagar
                  </p>
                  <p className="text-xs text-emerald-700 font-mono">
                    Total sin tarjeta: {toMoney(readyToPay.reduce((s, a) => s + getSegmentAmount(a, "without_card"), 0))}
                  </p>
                </div>
                <button
                  disabled={payingIds[readyToPay.map((a) => a.id).join(",")]}
                  onClick={() => {
                    setPaymentTarget({ ids: readyToPay.map((a) => a.id), monthLabel: selectedMonth });
                    setPaymentReference("");
                  }}
                  className={`${BTN_SUCCESS} shrink-0`}>
                  {payingIds[readyToPay.map((a) => a.id).join(",")] ? <Spinner size={13} /> : <FiDollarSign size={13} />}
                  Pagar mes completo
                </button>
              </div>
            )}

            {monthItems.length === 0 ? (
              <p className="px-14 py-4 text-xs text-slate-600">Sin salidas en este mes.</p>
            ) : (
              <div className="divide-y divide-slate-200">
                {monthItems.map((v) => {
                  const targetSegment = getSegmentByType(v, "with_card");
                  const cashSegment   = getSegmentByType(v, "without_card");
                  const segmentAmount = getSegmentAmount(v, "with_card");
                  const segmentStatus = String(targetSegment?.workflow_status || "").toLowerCase();
                  const needsApprove  = segmentNeedsReview(v, "with_card") && segmentStatus !== "aprobado" && segmentStatus !== "liquidado";
                  const cashAmount    = getSegmentAmount(v, "without_card");
                  const cashStatus    = String(cashSegment?.workflow_status || "").toLowerCase();
                  const needsPay      = canPayCash && cashStatus === "aprobado";
                  const isPaid        = cashSegment ? cashStatus === "liquidado" : segmentIsLiquidated(v, "with_card");
                  const isCorrecting  = correctionId === v.id;

                  return (
                    <div key={v.id} className="px-5 py-3 ml-9">
                      <div className="flex items-start gap-3">
                        <div className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${isPaid ? "bg-emerald-700" : needsPay ? "bg-emerald-400" : needsApprove ? "bg-amber-700" : "bg-slate-300"}`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-slate-600">{fmtDate(v.visit_date)}</span>
                            {v.city && <span className="text-xs text-slate-900">{v.city}</span>}
                            <StatusBadge status={v.status} />
                            <WorkflowBadge status={v.workflow_status} />
                            <ProcessingBadge status={v.processing_state} />
                            {targetSegment && <WorkflowBadge status={targetSegment.workflow_status} />}
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate-600">
                            <span className="font-mono">{toMoney(v.amount)}</span>
                            {segmentAmount > 0 && (
                              <span className="text-sky-700 font-mono">Hijo con tarjeta: {toMoney(segmentAmount)}</span>
                            )}
                            {cashAmount > 0 && (
                              <span className="text-amber-700 font-mono">Devolucion sin tarjeta (aprobada por Talento): {toMoney(cashAmount)}</span>
                            )}
                            {isPaid && v.payment_reference && (
                              <span className="text-emerald-700">Ref: {v.payment_reference}</span>
                            )}
                            {Number(v.final_balance_amount || 0) > 0 && (
                              <span className={`font-mono ${v.final_balance_result === "por_devolver" ? "text-rose-700" : "text-emerald-700"}`}>
                                Saldo {v.final_balance_result === "por_devolver" ? "a devolver" : "final"}: {toMoney(v.final_balance_amount)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 flex gap-1.5">
                          {needsApprove && (
                            <button disabled={actingId === v.id} onClick={() => handleApprove(v)}
                              className={`${BTN_SUCCESS} text-xs min-h-8 px-3 rounded-lg`}>
                              {actingId === v.id ? <Spinner size={12} /> : <FiCheckCircle size={12} />} Aprobar tarjeta
                            </button>
                          )}
                          {needsPay && <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Incluido en pago mensual</span>}
                          {!isCorrecting && !isPaid && (
                            <button onClick={() => { setCorrectionId(v.id); setCorrectionNote(""); }}
                              className={`${BTN_WARN} text-xs min-h-8 px-2.5 rounded-lg`}>
                              <FiAlertTriangle size={11} />
                            </button>
                          )}
                        </div>
                      </div>

                      {isCorrecting && (
                        <div className="mt-3 ml-4 rounded-xl border border-slate-200 bg-amber-50 p-3 space-y-2">
                          <p className="text-xs font-semibold text-amber-700">Solicitar correccion al declarante</p>
                          <textarea rows={2} value={correctionNote}
                            onChange={(e) => setCorrectionNote(e.target.value)}
                            placeholder="Ej: La factura #001-001-123456789 no corresponde al periodo."
                            className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-amber-300"
                          />
                          <div className="flex gap-2">
                            <button disabled={correctionSaving || !correctionNote.trim()}
                              onClick={() => handleSendCorrection(v)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50">
                              {correctionSaving ? <Spinner size={12} /> : <FiCheck size={12} />} Enviar
                            </button>
                            <button onClick={() => setCorrectionId(null)} className="text-xs text-slate-600 hover:text-slate-900">
                              <FiX size={12} className="inline mr-1" />Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Batch modal per month */}
            <div className="px-5 py-3 border-t border-slate-200">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-600 mb-2">Ver expediente completo</p>
              <div className="flex flex-wrap gap-2">
                {monthGroups.map((mg) => {
                  const mgPending = mg.items.filter((a) => a.requires_finance_approval && a.finance_approval_status === "pending").length;
                  const mgReady   = mg.items.filter((a) => a.workflow_status === "listo_pago" && a.status !== "paid").length;
                  const mgPaid    = mg.items.every((a) => a.status === "paid");
                  return (
                    <button key={mg.key} type="button"
                      onClick={() => setBatchTarget({ viaticos: mg.items, monthLabel: mg.label })}
                      className={`${BTN_SECONDARY} text-xs min-h-9 px-3 rounded-lg gap-1.5`}>
                      {mg.label}
                      {mgPending > 0 && <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-xs font-bold text-amber-700">{mgPending}</span>}
                      {mgReady > 0 && <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-xs font-bold text-emerald-700">{mgReady}</span>}
                      {mgPaid && <FiCheckCircle size={11} className="text-emerald-700" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

// ── Main: ViaticosRevisionFinanzas ─────────────────────────────────────────────

// Valor por km automatico: cada salida operacional con vehiculo personal se paga km x valor vigente en su fecha.
// Solo jefe_financiero registra el valor (con fecha de vigencia); el resto ve el historial.
function KmRatePanel({ canEdit, showToast, onSaved }) {
  const [confirm, confirmDialog] = useConfirmDialog();
  const [rates, setRates] = useState([]);
  const [rate, setRate] = useState("");
  const [validFrom, setValidFrom] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try { setRates(await listViaticoKmRates()); }
    catch (err) { showToast(err?.response?.data?.message || "No se pudo cargar el valor por km", "error"); }
  }, [showToast]);
  useEffect(() => { load(); }, [load]);

  const today = new Date().toISOString().slice(0, 10);
  const current = rates.find((r) => String(r.valid_from).slice(0, 10) <= today) || null;
  const parsedRate = Number(rate);

  const save = async () => {
    if (rate === "" || !Number.isFinite(parsedRate) || parsedRate < 0) { showToast("Ingresa un valor por km valido", "warning"); return; }
    if (!(await confirm({ title: "Cambiar el valor por km", description: `Se registrará ${toMoney(parsedRate)} por km desde el ${fmtDate(validFrom)} y se recalcularán las salidas no pagadas desde esa fecha.`, confirmLabel: "Guardar valor" }))) return;
    setSaving(true);
    try {
      const result = await setViaticoKmRate(parsedRate, validFrom);
      setRates(result?.rates || []);
      setRate("");
      showToast(`Valor por km guardado. ${result?.applied || 0} salida(s) recalculada(s).`, "success");
      onSaved?.();
    } catch (err) { showToast(err?.response?.data?.message || "No se pudo guardar el valor por km", "error"); }
    finally { setSaving(false); }
  };

  return (
    <>
      {confirmDialog}
    <section className="rounded-2xl border border-slate-200 bg-gradient-to-br from-indigo-50 to-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.04)]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-indigo-900"><FiTruck size={16} /><h2 className="text-sm font-bold">Valor por kilómetro</h2></div>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-600">Toda salida operacional genera viatico. Sin tarifa por km vigente se reembolsan facturas categorizadas de cualquier tipo. Cuando se aplica tarifa por km a la salida, solo se reembolsan alimentacion y hospedaje. Si el colaborador registra el consumo de su vehiculo (L/100 km), esa salida no se paga por km: se reconoce la factura de combustible hasta lo calculado.</p>
        </div>
        <div className="rounded-xl bg-white px-3 py-2 text-right ring-1 ring-slate-200">
          <p className="text-xs uppercase tracking-wide text-slate-600">Vigente hoy</p>
          <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">{current ? `${toMoney(current.rate_per_km)} / km` : "Sin valor"}</p>
        </div>
      </div>
      {canEdit && (
        <div className="mt-4 grid gap-3 sm:grid-cols-[160px_170px_auto] sm:items-end">
          <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Valor por km (USD)</span><input type="number" min="0" step="0.0001" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="0.0000" className={[CONTROL, "w-full", "font-mono"].join(" ")} /></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Vigente desde</span><input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} className={[CONTROL, "w-full", "font-mono"].join(" ")} /></label>
          <button onClick={save} disabled={saving || rate === ""} className={BTN_PRIMARY}>{saving ? <Spinner size={13} /> : <FiCheck size={14} />} Guardar valor</button>
        </div>
      )}
      {rates.length > 0 && (
        <div className="mt-4 divide-y divide-slate-200 rounded-xl bg-white ring-1 ring-slate-200">
          {rates.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
              <span className="font-mono font-semibold text-slate-900">{toMoney(r.rate_per_km)} / km</span>
              <span className="text-slate-600">desde {fmtDate(r.valid_from)}{r.created_by_name ? ` · ${r.created_by_name}` : ""}</span>
            </div>
          ))}
        </div>
      )}
    </section>
    </>
  );
}

const FUEL_TYPES = [
  { value: "extra", label: "Extra" },
  { value: "ecopais", label: "Ecopais" },
  { value: "super", label: "Super" },
  { value: "diesel", label: "Diesel" },
];

// Precio del galon por tipo: con el consumo L/100 km de la salida, la factura de combustible se reconoce hasta
// km x consumo / 100 / 3.785 x precio vigente en la fecha de la salida. Solo jefe_financiero registra.
function FuelPricePanel({ canEdit, showToast, onSaved }) {
  const [confirm, confirmDialog] = useConfirmDialog();
  const [prices, setPrices] = useState([]);
  const [fuelType, setFuelType] = useState("extra");
  const [price, setPrice] = useState("");
  const [validFrom, setValidFrom] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try { setPrices(await listViaticoFuelPrices()); }
    catch (err) { showToast(err?.response?.data?.message || "No se pudo cargar el precio del combustible", "error"); }
  }, [showToast]);
  useEffect(() => { load(); }, [load]);

  const today = new Date().toISOString().slice(0, 10);
  const currentFor = (type) => prices.find((p) => p.fuel_type === type && String(p.valid_from).slice(0, 10) <= today) || null;
  const parsedPrice = Number(price);
  const label = (type) => FUEL_TYPES.find((t) => t.value === type)?.label || type;

  const save = async () => {
    if (price === "" || !Number.isFinite(parsedPrice) || parsedPrice <= 0) { showToast("Ingresa un precio por galón válido", "warning"); return; }
    if (!(await confirm({ title: "Cambiar el precio del combustible", description: `Se registrará ${label(fuelType)} a ${toMoney(parsedPrice)} por galón desde el ${fmtDate(validFrom)} y se recalculará el combustible de las salidas abiertas.`, confirmLabel: "Guardar precio" }))) return;
    setSaving(true);
    try {
      const result = await setViaticoFuelPrice(fuelType, parsedPrice, validFrom);
      setPrices(result?.prices || []);
      setPrice("");
      showToast(`Precio guardado. ${result?.applied || 0} salida(s) recalculada(s).`, "success");
      onSaved?.();
    } catch (err) { showToast(err?.response?.data?.message || "No se pudo guardar el precio", "error"); }
    finally { setSaving(false); }
  };

  return (
    <>
      {confirmDialog}
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.04)]">
      <div className="flex items-center gap-2 text-slate-900"><FiTruck size={16} /><h2 className="text-sm font-bold">Precio del galón de combustible</h2></div>
      <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-600">Con el consumo del vehiculo de cada salida, la factura de combustible se reconoce hasta: km x L/100 km / 100 / 3,785 x precio del galon vigente en la fecha de la salida. Lo que exceda no se paga.</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {FUEL_TYPES.map((t) => {
          const current = currentFor(t.value);
          return (
            <div key={t.value} className="rounded-xl bg-slate-50 px-3 py-2">
              <p className="text-xs uppercase tracking-wide text-slate-600">{t.label}</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">{current ? `${toMoney(current.price_per_gallon)} / gal` : "Sin precio"}</p>
            </div>
          );
        })}
      </div>
      {canEdit && (
        <div className="mt-4 grid gap-3 sm:grid-cols-[150px_150px_170px_auto] sm:items-end">
          <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Combustible</span>
            <select value={fuelType} onChange={(e) => setFuelType(e.target.value)} className={[CONTROL, "w-full"].join(" ")}>
              {FUEL_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
          <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Precio por galon (USD)</span><input type="number" min="0" step="0.001" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0.000" className={[CONTROL, "w-full", "font-mono"].join(" ")} /></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Vigente desde</span><input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} className={[CONTROL, "w-full", "font-mono"].join(" ")} /></label>
          <button onClick={save} disabled={saving || price === ""} className={BTN_PRIMARY}>{saving ? <Spinner size={13} /> : <FiCheck size={14} />} Guardar precio</button>
        </div>
      )}
    </section>
    </>
  );
}

const ViaticosRevisionFinanzas = () => {
  const { showToast, showLoader, hideLoader } = useUI();
  const { user } = useAuth();

  const MONTH_OPTIONS = useMemo(() => buildMonthOptions(), []);
  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey());
  const [items, setItems]   = useState([]);
  const [loading, setLoading] = useState(false);
  const [policy, setPolicy] = useState({ km_rate_per_km: 0.12 });

  const { start, end } = useMemo(() => monthRange(selectedMonth), [selectedMonth]);
  const historyRange = useMemo(() => ({
    start: monthRange(MONTH_OPTIONS[MONTH_OPTIONS.length - 1].key).start,
    end: monthRange(MONTH_OPTIONS[0].key).end,
  }), [MONTH_OPTIONS]);
  // Solo jefe_financiero fija el valor por km (el servidor lo vuelve a validar).
  const canEditKmRate = useMemo(() => {
    const roles = user?.roles ?? user?.role_name ?? user?.role ?? [];
    return (Array.isArray(roles) ? roles : [roles])
      .some((role) => ["jefe_financiero", "jefe_finanzas"].includes(String(role || "").toLowerCase().trim()));
  }, [user]);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const [data, policyData] = await Promise.all([
        listViaticosFinanceReview({ start_date: historyRange.start, end_date: historyRange.end }),
        getViaticoConfigPolicy().catch(() => ({})),
      ]);
      setItems(Array.isArray(data) ? data : []);
      if (policyData && typeof policyData === "object") setPolicy((p) => ({ ...p, ...policyData }));
    } catch { showToast("Error cargando cola de revision finanzas", "error"); }
    finally { if (!silent) setLoading(false); }
  }, [historyRange, showToast]);

  useEffect(() => { loadData(); }, [loadData]);
  useScopedAutoUpdate(DATA_UPDATE_SCOPES.VIATICOS, () => loadData({ silent: true }));

  const collaborators = useMemo(() => {
    const monthItems = items.filter((a) => String(a.visit_date || "").slice(0, 7) === selectedMonth);
    return groupByCollaborator(monthItems).filter((c) => c.items.length > 0);
  }, [items, selectedMonth]);

  const pendingApproveCount = useMemo(() =>
    items.filter((a) =>
      String(a.visit_date || "").slice(0, 7) === selectedMonth &&
      segmentAwaitingApproval(a, "with_card")
    ).length, [items, selectedMonth]);

  const readyToPayCount = useMemo(() =>
    items.filter((a) =>
      String(a.visit_date || "").slice(0, 7) === selectedMonth &&
      canEditKmRate && String(getSegmentByType(a, "without_card")?.workflow_status || "").toLowerCase() === "aprobado"
    ).length, [items, selectedMonth, canEditKmRate]);

  const monthTotal = useMemo(() =>
    items.filter((a) => String(a.visit_date || "").slice(0, 7) === selectedMonth)
      .reduce((s, a) => s + Number(a.amount || 0), 0),
    [items, selectedMonth]);

  const handleExport = async () => {
    showLoader("Exportando...");
    try {
      const data = await exportViaticosUserReport({ start_date: start, end_date: end });
      if (!data.length) { showToast("Sin datos para exportar", "warning"); return; }
      exportToCsv(data, `viaticos_finanzas_${selectedMonth}.csv`);
    } catch { showToast("Error exportando", "error"); }
    finally { hideLoader(); }
  };

  return (
    <div className={`${WORKSPACE_PAGE_CLASS} gap-4`}>

      <PageHero
        eyebrow="Viáticos · Finanzas"
        title="Revisión de Finanzas"
        subtitle="Gastos con tarjeta corporativa, reembolsos por pagar y valores de km y combustible."
        icon={FiDollarSign}
        accents={[FiCreditCard, FiTruck, FiCheckCircle]}
        actions={
          <>
            <HeroButton icon={FiDownload} onClick={handleExport}>Exportar CSV</HeroButton>
            <HeroButton icon={FiRefreshCw} onClick={() => loadData()} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>
          </>
        }
      />

      {/* Month selector + summary strip */}
      <div className={`${SURFACE} px-4 py-3`}>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">Mes</span>
            <select value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)}
              className={`${CONTROL} min-w-[180px] font-mono text-sm`}>
              {MONTH_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
          </div>
          <div className="ml-auto flex items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5 text-slate-600">
              <FiUsers size={12} />
              <span>{collaborators.length} colaboradores</span>
            </div>
            <div className="flex items-center gap-1.5 font-mono text-slate-900 font-semibold">
              <FiDollarSign size={12} />
              <span>{toMoney(monthTotal)}</span>
            </div>
            {pendingApproveCount > 0 && (
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700">
                {pendingApproveCount} por aprobar
              </span>
            )}
            {readyToPayCount > 0 && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 flex items-center gap-1">
                <FiDollarSign size={10} /> {readyToPayCount} para pagar
              </span>
            )}
            {pendingApproveCount === 0 && readyToPayCount === 0 && !loading && items.length > 0 && (
              <span className="flex items-center gap-1 text-emerald-700 font-semibold">
                <FiCheckCircle size={12} /> Todo al dia
              </span>
            )}
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {MONTH_OPTIONS.map((month) => {
            const count = items.filter((item) => String(item.visit_date || "").slice(0, 7) === month.key).length;
            const active = selectedMonth === month.key;
            return (
              <button key={month.key} type="button" onClick={() => setSelectedMonth(month.key)}
                className={`rounded-xl border px-3 py-2 text-left transition ${active ? "border-blue-600 bg-blue-600/10 text-blue-600" : "border-slate-200 bg-white text-slate-900 hover:border-blue-600/40"}`}>
                <span className="block text-xs font-semibold">{month.label}</span>
                <span className="mt-0.5 block text-xs text-slate-600">{count} expediente{count !== 1 ? "s" : ""}</span>
              </button>
            );
          })}
        </div>
      </div>

      <KmRatePanel canEdit={canEditKmRate} showToast={showToast} onSaved={() => loadData({ silent: true })} />
      <FuelPricePanel canEdit={canEditKmRate} showToast={showToast} onSaved={() => loadData({ silent: true })} />
      <ViaticosCorporateCardsPanel showToast={showToast} />

      {/* Collaborator list */}
      {loading ? (
        <div className="flex min-h-[220px] items-center justify-center gap-3 text-sm text-slate-600">
          <Spinner /> Cargando cola finanzas...
        </div>
      ) : collaborators.length === 0 ? (
        <div className={`${SURFACE} px-6 py-12`}>
          <EmptyState
            title="Sin pendientes en este mes"
            detail="No hay gastos con tarjeta pendientes de aprobacion o pago para este periodo."
            icon={FiFileText}
          />
        </div>
      ) : (
        <div className={`${SURFACE} overflow-hidden`}>
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
            <div className="flex items-center gap-2">
              <FiUsers size={14} className="text-slate-600" />
              <span className="text-sm font-semibold text-slate-900">
                {collaborators.length} colaborador{collaborators.length !== 1 ? "es" : ""}
              </span>
            </div>
            <span className="text-xs text-slate-600">Expande para aprobar o registrar pago</span>
          </div>
          <div>
            {collaborators.map((c) => (
              <CollaboratorRow
                key={c.email}
                collab={c}
                selectedMonth={selectedMonth}
                policy={policy}
                canPayCash={canEditKmRate}
                showToast={showToast}
                showLoader={showLoader}
                hideLoader={hideLoader}
                onRefresh={() => loadData({ silent: true })}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default ViaticosRevisionFinanzas;
