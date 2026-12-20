import React, { useState, useCallback, useEffect } from "react";
import {
  FiChevronRight, FiChevronLeft, FiCheck, FiX, FiAlertCircle,
  FiCheckCircle, FiRefreshCw, FiSkipForward,
} from "react-icons/fi";
import {
  listViaticoInvoices,
  createManualNote,
  listManualNotes,
  updateManualNote,
  deleteManualNote,
  createPurchaseNoInvoice,
  updatePurchaseNoInvoice,
  deletePurchaseNoInvoice,
  listPurchasesNoInvoice,
  listViaticos,
  submitViaticoForReview,
  submitViaticoMonth,
} from "../../../../core/api/viaticosApi";
import { useUI } from "../../../../core/ui/UIContext";
import ManualNoteForm from "./ManualNoteForm";
import ManualNotesTable from "./ManualNotesTable";
import PurchaseNoInvoiceForm from "./PurchaseNoInvoiceForm";
import PurchaseNoInvoiceTable from "./PurchaseNoInvoiceTable";
import ConsolidatedSummary from "./ConsolidatedSummary";
import TripInvoiceReview from "./TripInvoiceReview";
import MonthTxtUpload from "./MonthTxtUpload";

// ── Constantes ────────────────────────────────────────────────────────────────


const EXPENSE_MODES = [
  { value: "with_card", label: "Con tarjeta", settlement: "Pago al banco", approver: "Financiero" },
  { value: "without_card", label: "Sin tarjeta", settlement: "Devolucion", approver: "Talento humano" },
];

const STEPS = [
  { id: 1, label: "Facturas" },
  { id: 2, label: "Notas manuales" },
  { id: 3, label: "Compras sin factura" },
  { id: 4, label: "Resumen" },
];

const MONTH_STEPS = [
  { id: 2, label: "Notas" },
  { id: 3, label: "Compras" },
  { id: 4, label: "Resumen mes" },
];

const toMoney = (v) =>
  new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(
    Number.isFinite(Number(v)) ? Number(v) : 0
  );

const fmtDate = (v) => {
  if (!v) return "—";
  return String(v).slice(0, 10);
};

const getModeBreakdown = ({ invoices = [], manualNotes = [], purchases = [] }) => {
  const totals = {
    with_card: { total: 0, count: 0 },
    without_card: { total: 0, count: 0 },
  };

  [...invoices, ...manualNotes, ...purchases].forEach((item) => {
    const mode = item?.expense_mode;
    if (!totals[mode]) return;
    totals[mode].total += Number(item.total || 0);
    totals[mode].count += 1;
  });

  return totals;
};

const focusClass = "focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2";
const primaryBtn = `${focusClass} inline-flex min-h-10 cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60`;
const secondaryBtn = `${focusClass} inline-flex min-h-10 cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60`;
const ghostBtn = `${focusClass} inline-flex min-h-10 cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60`;

// ── Componente principal ──────────────────────────────────────────────────────

export default function ViaticosWizard({ allowances = [], onClose, onComplete }) {
  const { showToast, showLoader, hideLoader } = useUI();

  const [allowanceIndex, setAllowanceIndex] = useState(0);
  const [step, setStep] = useState(1);
  const [processedIds, setProcessedIds] = useState([]);
  const [doneScreen, setDoneScreen] = useState(false);

  const isMultiMode = allowances.length > 1;
  const currentAllowance = allowances[allowanceIndex] || null;
  const totalAllowances = allowances.length;

  // ── Estado modo-mes (multi-salida) ───────────────────────────────────────────
  const [inMonthPhase, setInMonthPhase] = useState(false);
  const [monthStep, setMonthStep] = useState(2);
  const [noteTargetId, setNoteTargetId] = useState(() => allowances[0]?.id || null);
  const [combinedNotes, setCombinedNotes] = useState([]);
  const [combinedNotesLoading, setCombinedNotesLoading] = useState(false);
  const [purchaseTargetId, setPurchaseTargetId] = useState(() => allowances[0]?.id || null);
  const [combinedPurchases, setCombinedPurchases] = useState([]);
  const [combinedPurchasesLoading, setCombinedPurchasesLoading] = useState(false);
  const [monthAllInvoices, setMonthAllInvoices] = useState([]);
  const [monthSubmitting, setMonthSubmitting] = useState(false);
  const [monthSubmitted, setMonthSubmitted] = useState(false);

  // ── Estado Paso 1 combinado (multi-salida): un solo TXT para todo el mes,
  // en vez de repetir carga+clasificacion salida por salida. El backend ya
  // filtra cada factura por el rango de fechas propio de cada salida (ver
  // uploadSriTxtInvoices), asi que basta con correr el mismo TXT contra cada
  // salida -- cada factura cae naturalmente en la que le corresponde.
  const [txtReloadKey, setTxtReloadKey] = useState(0);
  const [monthExistingCount, setMonthExistingCount] = useState(0);
  const [missingCategories, setMissingCategories] = useState(0);
  const [autoClassifyingCount, setAutoClassifyingCount] = useState(0);

  // ── Estado Paso 1: TXT ────────────────────────────────────────────────────

  const [existingInvoices, setExistingInvoices] = useState([]);

  // ── Estado Paso 2: Notas ──────────────────────────────────────────────────

  const [manualNotes, setManualNotes] = useState([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [noteSaving, setNoteSaving] = useState(false);

  // ── Estado Paso 3: Compras ────────────────────────────────────────────────

  const [purchases, setPurchases] = useState([]);
  const [purchasesLoading, setPurchasesLoading] = useState(false);
  const [purchaseSaving, setPurchaseSaving] = useState(false);

  // ── Estado Paso 4: Resumen ────────────────────────────────────────────────

  const [freshAllowance, setFreshAllowance] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // ── Inicialización por viático ────────────────────────────────────────────

  const resetStepState = useCallback(() => {
    setStep(1);
    setExistingInvoices([]);
    setManualNotes([]);
    setNotesLoading(false);
    setNoteSaving(false);
    setPurchases([]);
    setPurchasesLoading(false);
    setPurchaseSaving(false);
    setFreshAllowance(null);
    setSummaryLoading(false);
    setSubmitting(false);
    setSubmitted(false);
  }, []);

  useEffect(() => {
    if (!currentAllowance || isMultiMode) return;
    resetStepState();
    // cargar facturas existentes para saber si el paso 1 es saltable
    listViaticoInvoices(currentAllowance.id)
      .then((data) => setExistingInvoices(Array.isArray(data) ? data : []))
      .catch(() => setExistingInvoices([]));
  }, [allowanceIndex, currentAllowance?.id, isMultiMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Multi-salida: cuenta facturas ya cargadas (de todas las salidas) para
  // saber si el paso combinado de TXT es saltable.
  useEffect(() => {
    if (!isMultiMode || !allowances.length) return;
    Promise.all(allowances.map((a) => listViaticoInvoices(a.id).catch(() => [])))
      .then((lists) => setMonthExistingCount(lists.reduce((sum, l) => sum + (Array.isArray(l) ? l.length : 0), 0)));
  }, [isMultiMode, allowances]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Carga al entrar a cada paso ───────────────────────────────────────────

  useEffect(() => {
    if (!currentAllowance) return;
    if (step === 2) {
      setNotesLoading(true);
      listManualNotes(currentAllowance.id)
        .then((d) => setManualNotes(Array.isArray(d) ? d : []))
        .catch(() => setManualNotes([]))
        .finally(() => setNotesLoading(false));
    }
    if (step === 3) {
      setPurchasesLoading(true);
      listPurchasesNoInvoice(currentAllowance.id)
        .then((d) => setPurchases(Array.isArray(d) ? d : []))
        .catch(() => setPurchases([]))
        .finally(() => setPurchasesLoading(false));
    }
    if (step === 4) {
      setSummaryLoading(true);
      listViaticos({ start_date: "2020-01-01", end_date: "2099-12-31" })
        .then((list) => {
          const found = Array.isArray(list) ? list.find((a) => a.id === currentAllowance.id) : null;
          setFreshAllowance(found || currentAllowance);
          setSubmitted([
            "pendiente_revision",
            "aprobado_jefe",
            "rechazado_jefe",
            "pendiente_financiero",
            "aprobado_financiero",
            "rechazado_financiero",
            "pendiente_aprobacion_talento",
            "pendiente_aprobacion_financiera",
            "pendiente_aprobacion_mixta",
            "aprobado_talento_humano",
            "aprobado_financiero",
            "aprobado_mixto",
            "devolucion_registrada",
            "pago_banco_registrado",
            "cierre_mixto_registrado",
            "listo_pago",
            "pagado",
            "cerrado",
          ].includes(String(found?.workflow_status || "").toLowerCase()));
        })
        .catch(() => setFreshAllowance(currentAllowance))
        .finally(() => setSummaryLoading(false));
    }
  }, [step, allowanceIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Paso 1: handlers TXT ──────────────────────────────────────────────────

  // ── Paso 1 combinado (multi-salida) ──────────────────────────────────────
  // Un solo TXT se sube UNA vez y se corre contra cada salida del mes; el
  // backend ya filtra cada factura por el rango de fechas propio de cada
  // salida (uploadSriTxtInvoices), asi que cada factura cae sola en la que
  // le corresponde -- no hace falta repetir la carga por salida.

  // ── Paso 2: handlers notas ────────────────────────────────────────────────

  const handleCreateNote = useCallback(async (payload) => {
    if (!currentAllowance) return;
    setNoteSaving(true);
    try {
      await createManualNote(currentAllowance.id, payload, { flow: "wizard" });
      showToast("Nota agregada", "success");
      const updated = await listManualNotes(currentAllowance.id);
      setManualNotes(Array.isArray(updated) ? updated : []);
    } catch (err) {
      showToast(err?.response?.data?.message || "Error agregando nota", "error");
    } finally {
      setNoteSaving(false);
    }
  }, [currentAllowance, showToast]);

  const handleUpdateNote = useCallback(async (noteId, payload) => {
    if (!currentAllowance) return;
    try {
      await updateManualNote(noteId, payload, { flow: "wizard" });
      showToast("Nota actualizada", "success");
      const updated = await listManualNotes(currentAllowance.id);
      setManualNotes(Array.isArray(updated) ? updated : []);
    } catch (err) {
      showToast(err?.response?.data?.message || "Error actualizando nota", "error");
    }
  }, [currentAllowance, showToast]);

  const handleDeleteNote = useCallback(async (noteId) => {
    if (!currentAllowance) return;
    try {
      await deleteManualNote(noteId, { flow: "wizard" });
      showToast("Nota eliminada", "success");
      const updated = await listManualNotes(currentAllowance.id);
      setManualNotes(Array.isArray(updated) ? updated : []);
    } catch (err) {
      showToast(err?.response?.data?.message || "Error eliminando nota", "error");
    }
  }, [currentAllowance, showToast]);

  // ── Paso 3: handlers compras ──────────────────────────────────────────────

  const handleCreatePurchase = useCallback(async (payload) => {
    if (!currentAllowance) return;
    setPurchaseSaving(true);
    try {
      await createPurchaseNoInvoice(currentAllowance.id, payload, { flow: "wizard" });
      showToast("Compra agregada", "success");
      const updated = await listPurchasesNoInvoice(currentAllowance.id);
      setPurchases(Array.isArray(updated) ? updated : []);
    } catch (err) {
      showToast(err?.response?.data?.message || "Error agregando compra", "error");
    } finally {
      setPurchaseSaving(false);
    }
  }, [currentAllowance, showToast]);

  const handleUpdatePurchase = useCallback(async (purchaseId, payload) => {
    try { await updatePurchaseNoInvoice(purchaseId, payload, { flow: "wizard" }); showToast("Compra actualizada", "success"); const updated = await listPurchasesNoInvoice(currentAllowance.id); setPurchases(Array.isArray(updated) ? updated : []); } catch (err) { showToast(err?.response?.data?.message || "Error actualizando compra", "error"); }
  }, [currentAllowance, showToast]);

  const handleDeletePurchase = useCallback(async (purchaseId) => {
    try { await deletePurchaseNoInvoice(purchaseId, { flow: "wizard" }); showToast("Compra eliminada", "success"); const updated = await listPurchasesNoInvoice(currentAllowance.id); setPurchases(Array.isArray(updated) ? updated : []); } catch (err) { showToast(err?.response?.data?.message || "Error eliminando compra", "error"); }
  }, [currentAllowance, showToast]);

  // ── Paso 4: envío a revisión ──────────────────────────────────────────────

  const handleSubmitForReview = useCallback(async () => {
    if (!currentAllowance) return;
    setSubmitting(true);
    showLoader("Enviando a revisión...");
    try {
      await submitViaticoForReview(currentAllowance.id);
      showToast("Viático enviado para revisión", "success");
      setSubmitted(true);
      setProcessedIds((prev) => [...prev.filter((id) => id !== currentAllowance.id), currentAllowance.id]);
    } catch (err) {
      showToast(err?.response?.data?.message || "Error enviando a revisión", "error");
    } finally {
      hideLoader();
      setSubmitting(false);
    }
  }, [currentAllowance, showLoader, hideLoader, showToast]);

  // ── Navegación ────────────────────────────────────────────────────────────

  const goNext = () => setStep((s) => Math.min(4, s + 1));
  const goPrev = () => setStep((s) => Math.max(1, s - 1));

  const handleNextAllowance = () => {
    if (allowanceIndex + 1 < totalAllowances) {
      setAllowanceIndex((i) => i + 1);
      resetStepState();
    } else {
      setDoneScreen(true);
    }
  };

  const handleFinish = () => {
    if (onComplete) onComplete(processedIds);
  };

  // ── Loaders modo-mes ─────────────────────────────────────────────────────────

  const loadMonthNotes = useCallback(async () => {
    setCombinedNotesLoading(true);
    try {
      const results = await Promise.all(allowances.map((a) => listManualNotes(a.id).catch(() => [])));
      const all = results.flatMap((notes, i) =>
        (Array.isArray(notes) ? notes : []).map((n) => ({ ...n, _allowance: allowances[i] }))
      );
      setCombinedNotes(all);
    } finally {
      setCombinedNotesLoading(false);
    }
  }, [allowances]);

  const loadMonthPurchases = useCallback(async () => {
    setCombinedPurchasesLoading(true);
    try {
      const results = await Promise.all(allowances.map((a) => listPurchasesNoInvoice(a.id).catch(() => [])));
      const all = results.flatMap((ps, i) =>
        (Array.isArray(ps) ? ps : []).map((p) => ({ ...p, _allowance: allowances[i] }))
      );
      setCombinedPurchases(all);
    } finally {
      setCombinedPurchasesLoading(false);
    }
  }, [allowances]);

  const loadMonthAllInvoices = useCallback(async () => {
    const results = await Promise.all(allowances.map((a) => listViaticoInvoices(a.id).catch(() => [])));
    const all = results.flatMap((invs, i) =>
      (Array.isArray(invs) ? invs : []).map((inv) => ({ ...inv, _allowance: allowances[i] }))
    );
    setMonthAllInvoices(all);
  }, [allowances]);

  // Carga cuando cambia el paso del mes
  useEffect(() => {
    if (!inMonthPhase) return;
    if (monthStep === 2) loadMonthNotes();
    else if (monthStep === 3) loadMonthPurchases();
    else if (monthStep === 4) { loadMonthAllInvoices(); loadMonthNotes(); loadMonthPurchases(); }
  }, [inMonthPhase, monthStep]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Handlers modo-mes ────────────────────────────────────────────────────────

  const handleMonthCreateNote = useCallback(async (payload) => {
    if (!noteTargetId) return;
    setNoteSaving(true);
    try {
      await createManualNote(noteTargetId, payload, { flow: "wizard" });
      showToast("Nota agregada", "success");
      await loadMonthNotes();
    } catch (err) {
      showToast(err?.response?.data?.message || "Error agregando nota", "error");
    } finally {
      setNoteSaving(false);
    }
  }, [noteTargetId, showToast, loadMonthNotes]);

  const handleMonthUpdateNote = useCallback(async (noteId, payload) => {
    try {
      await updateManualNote(noteId, payload, { flow: "wizard" });
      showToast("Nota actualizada", "success");
      await loadMonthNotes();
    } catch (err) {
      showToast(err?.response?.data?.message || "Error actualizando nota", "error");
    }
  }, [showToast, loadMonthNotes]);

  const handleMonthDeleteNote = useCallback(async (noteId) => {
    try {
      await deleteManualNote(noteId, { flow: "wizard" });
      showToast("Nota eliminada", "success");
      await loadMonthNotes();
    } catch (err) {
      showToast(err?.response?.data?.message || "Error eliminando nota", "error");
    }
  }, [showToast, loadMonthNotes]);

  const handleMonthCreatePurchase = useCallback(async (payload) => {
    if (!purchaseTargetId) return;
    setPurchaseSaving(true);
    try {
      await createPurchaseNoInvoice(purchaseTargetId, payload, { flow: "wizard" });
      showToast("Compra agregada", "success");
      await loadMonthPurchases();
    } catch (err) {
      showToast(err?.response?.data?.message || "Error agregando compra", "error");
    } finally {
      setPurchaseSaving(false);
    }
  }, [purchaseTargetId, showToast, loadMonthPurchases]);

  const handleMonthUpdatePurchase = useCallback(async (purchaseId, payload) => {
    try { await updatePurchaseNoInvoice(purchaseId, payload, { flow: "wizard" }); showToast("Compra actualizada", "success"); await loadMonthPurchases(); } catch (err) { showToast(err?.response?.data?.message || "Error actualizando compra", "error"); }
  }, [showToast, loadMonthPurchases]);

  const handleMonthDeletePurchase = useCallback(async (purchaseId) => {
    try { await deletePurchaseNoInvoice(purchaseId, { flow: "wizard" }); showToast("Compra eliminada", "success"); await loadMonthPurchases(); } catch (err) { showToast(err?.response?.data?.message || "Error eliminando compra", "error"); }
  }, [showToast, loadMonthPurchases]);

  const handleMonthSubmit = useCallback(async () => {
    setMonthSubmitting(true);
    showLoader("Enviando mes a revision...");
    try {
      const result = await submitViaticoMonth(allowances.map((a) => a.id));
      const sent = Number(result?.submitted ?? allowances.length);
      const skipped = Array.isArray(result?.skipped) ? result.skipped.length : 0;
      showToast(
        `${sent} salida${sent !== 1 ? "s" : ""} enviada${sent !== 1 ? "s" : ""} a revision`
          + (skipped ? `. ${skipped} sin valor por km ni gastos quedan en borrador por si agregas alguno.` : ""),
        "success",
      );
      setMonthSubmitted(true);
      setProcessedIds(allowances.map((a) => a.id));
    } catch (err) {
      showToast(err?.response?.data?.message || "Error enviando a revision", "error");
    } finally {
      hideLoader();
      setMonthSubmitting(false);
    }
  }, [allowances, showLoader, hideLoader, showToast]);

  // ── Render ────────────────────────────────────────────────────────────────

  if (!currentAllowance && !doneScreen && !inMonthPhase) return null;

  if (doneScreen) {
    return (
      <div className="flex flex-col">
        <div className="border-b border-slate-200 bg-white p-5">
          <h3 className="text-lg font-bold text-slate-900">Proceso completado</h3>
          <p className="mt-1 text-sm text-slate-600">{totalAllowances} viático{totalAllowances !== 1 ? "s" : ""} procesado{totalAllowances !== 1 ? "s" : ""}</p>
        </div>
        <div className="p-5 space-y-3">
          {allowances.map((a) => {
            const wasProcessed = processedIds.includes(a.id);
            return (
              <div key={a.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{a.city || `Viático #${a.id}`}</p>
                  <p className="text-xs text-slate-600">{fmtDate(a.visit_date)}</p>
                </div>
                {wasProcessed ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                    <FiCheck size={12} /> Enviado a revisión
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-600">
                    <FiAlertCircle size={12} /> Guardado como borrador
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <div className="border-t border-slate-200 p-4 flex justify-end">
          <button type="button" onClick={handleFinish} className={primaryBtn}>
            <FiCheck size={14} /> Cerrar
          </button>
        </div>
      </div>
    );
  }

  const tripLabel = currentAllowance.city
    ? `${currentAllowance.city} · ${fmtDate(currentAllowance.visit_date)}`
    : `#${currentAllowance.id} · ${fmtDate(currentAllowance.visit_date)}`;

  const canSkipStep1 = existingInvoices.length > 0;

  return (
    <div className="flex min-h-0 flex-col">
      {/* Header */}
      <div className="border-b border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            {inMonthPhase ? (
              <>
                <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
                  Wizard del mes — {totalAllowances} salida{totalAllowances !== 1 ? "s" : ""}
                </p>
                <h3 className="mt-0.5 text-lg font-bold text-slate-900">Notas, compras y envio</h3>
              </>
            ) : isMultiMode ? (
              <>
                <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
                  Facturas del mes — {totalAllowances} salida{totalAllowances !== 1 ? "s" : ""}
                </p>
                <h3 className="mt-0.5 text-lg font-bold text-slate-900">Paso 1 de 4</h3>
              </>
            ) : (
              <>
                <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
                  Viatico {allowanceIndex + 1} de {totalAllowances}
                </p>
                <h3 className="mt-0.5 text-lg font-bold text-slate-900">{tripLabel}</h3>
              </>
            )}
          </div>
          <button type="button" onClick={onClose} className={`${ghostBtn} text-slate-600 hover:bg-slate-50 hover:text-slate-900`}>
            <FiX size={18} />
          </button>
        </div>

        {/* Indicador de pasos */}
        {inMonthPhase ? (
          <div className="mt-4 flex items-center gap-1">
            {MONTH_STEPS.map((s, idx) => (
              <React.Fragment key={s.id}>
                <div className="flex flex-col items-center gap-1 min-w-0">
                  <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                    s.id === monthStep ? "bg-blue-500 text-slate-900" :
                    s.id < monthStep ? "bg-emerald-500 text-slate-900" :
                    "bg-slate-50 text-slate-600"
                  }`}>
                    {s.id < monthStep ? <FiCheck size={12} /> : idx + 1}
                  </div>
                  <span className={`hidden sm:block text-xs font-medium truncate ${s.id === monthStep ? "text-slate-900" : "text-slate-600"}`}>
                    {s.label}
                  </span>
                </div>
                {idx < MONTH_STEPS.length - 1 && (
                  <div className={`flex-1 h-0.5 transition-colors ${s.id < monthStep ? "bg-emerald-500" : "bg-slate-50"}`} />
                )}
              </React.Fragment>
            ))}
          </div>
        ) : (
          <div className="mt-4 flex items-center gap-1">
            {STEPS.map((s, idx) => (
              <React.Fragment key={s.id}>
                <div className="flex flex-col items-center gap-1 min-w-0">
                  <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                    s.id === step ? "bg-blue-500 text-slate-900" :
                    s.id < step ? "bg-emerald-500 text-slate-900" :
                    "bg-slate-50 text-slate-600"
                  }`}>
                    {s.id < step ? <FiCheck size={12} /> : s.id}
                  </div>
                  <span className={`hidden sm:block text-xs font-medium truncate ${s.id === step ? "text-slate-900" : "text-slate-600"}`}>
                    {s.label}
                  </span>
                </div>
                {idx < STEPS.length - 1 && (
                  <div className={`flex-1 h-0.5 transition-colors ${s.id < step ? "bg-emerald-500" : "bg-slate-50"}`} />
                )}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      {/* Cuerpo — modo-mes (multi-salida) */}
      {inMonthPhase && (
        <div className="p-4 sm:p-5">
          {monthStep === 2 && (
            <MonthStep2Notes
              allowances={allowances}
              noteTargetId={noteTargetId}
              onSetNoteTargetId={setNoteTargetId}
              notes={combinedNotes}
              loading={combinedNotesLoading}
              saving={noteSaving}
              onCreate={handleMonthCreateNote}
              onUpdate={handleMonthUpdateNote}
              onDelete={handleMonthDeleteNote}
            />
          )}
          {monthStep === 3 && (
            <MonthStep3Purchases
              allowances={allowances}
              purchaseTargetId={purchaseTargetId}
              onSetPurchaseTargetId={setPurchaseTargetId}
              purchases={combinedPurchases}
              loading={combinedPurchasesLoading}
              saving={purchaseSaving}
              onCreate={handleMonthCreatePurchase}
              onUpdate={handleMonthUpdatePurchase}
              onDelete={handleMonthDeletePurchase}
            />
          )}
          {monthStep === 4 && (
            <MonthStep4Summary
              allowances={allowances}
              monthSubmitting={monthSubmitting}
              monthSubmitted={monthSubmitted}
              allInvoices={monthAllInvoices}
              allNotes={combinedNotes}
              allPurchases={combinedPurchases}
              onSubmit={handleMonthSubmit}
            />
          )}
        </div>
      )}

      {/* Cuerpo — cada paso se mantiene montado pero oculto para no perder estado de formularios */}
      {!inMonthPhase && (
      <div className="p-4 sm:p-5">

        {/* Paso 1 — TXT (multi-salida: un solo TXT para todo el mes) */}
        <div style={{ display: step === 1 ? "block" : "none" }}>
          <TripInvoiceReview
            key={`${isMultiMode ? "month" : currentAllowance?.id}-${txtReloadKey}`}
            allowances={isMultiMode ? allowances : currentAllowance ? [currentAllowance] : []}
            onChange={(count, byAllowance, missing, classifying) => {
              setMissingCategories(missing);
              setAutoClassifyingCount(classifying || 0);
              if (isMultiMode) setMonthExistingCount(count);
              else setExistingInvoices(byAllowance[currentAllowance?.id] || []);
            }}
          />
          <div className="mt-5 border-t border-slate-200 pt-4">
            <MonthTxtUpload
              compact={(isMultiMode ? monthExistingCount : existingInvoices.length) > 0}
              onIngested={() => setTxtReloadKey((key) => key + 1)}
            />
          </div>
        </div>

        {/* Paso 2 — Notas */}
        <div style={{ display: step === 2 ? "block" : "none" }}>
          <Step2Notes
            allowance={currentAllowance}
            notes={manualNotes}
            loading={notesLoading}
            saving={noteSaving}
            onCreate={handleCreateNote}
            onUpdate={handleUpdateNote}
            onDelete={handleDeleteNote}
          />
        </div>

        {/* Paso 3 — Compras */}
        <div style={{ display: step === 3 ? "block" : "none" }}>
          <Step3Purchases
            allowance={currentAllowance}
            purchases={purchases}
            loading={purchasesLoading}
            saving={purchaseSaving}
            onCreate={handleCreatePurchase}
              onUpdate={handleUpdatePurchase}
              onDelete={handleDeletePurchase}
          />
        </div>

        {/* Paso 4 — Resumen */}
        <div style={{ display: step === 4 ? "block" : "none" }}>
          <Step4Summary
            allowance={freshAllowance || currentAllowance}
            loading={summaryLoading}
            submitted={submitted}
            submitting={submitting}
            existingInvoices={existingInvoices}
            manualNotes={manualNotes}
            purchases={purchases}
            previewRows={[]}
            onSubmit={handleSubmitForReview}
          />
        </div>
      </div>
      )}

      {/* Footer — modo-mes */}
      {inMonthPhase && (
        <div className="border-t border-slate-200 p-4 flex items-center justify-between gap-3 sm:p-5">
          <button
            type="button"
            onClick={() => {
              if (monthStep > 2) setMonthStep((s) => s - 1);
              else if (isMultiMode) setInMonthPhase(false);
              else { setInMonthPhase(false); setAllowanceIndex(totalAllowances - 1); setStep(1); }
            }}
            className={secondaryBtn}
          >
            <FiChevronLeft size={16} /> Anterior
          </button>
          <div className="flex items-center gap-2">
            {(monthStep === 2 || monthStep === 3) && (
              <button type="button" onClick={() => setMonthStep((s) => s + 1)} className={ghostBtn}>
                <FiSkipForward size={14} /> Saltar
              </button>
            )}
            {monthStep < 4 ? (
              <button type="button" onClick={() => setMonthStep((s) => s + 1)} className={primaryBtn}>
                Siguiente <FiChevronRight size={16} />
              </button>
            ) : monthSubmitted ? (
              <button type="button" onClick={() => { if (onComplete) onComplete(processedIds); }} className={primaryBtn}>
                <FiCheck size={14} /> Cerrar
              </button>
            ) : null}
          </div>
        </div>
      )}

      {/* Footer — Paso 1 combinado (multi-salida). */}
      {!inMonthPhase && isMultiMode && (
        <div className="border-t border-slate-200 p-4 flex items-center justify-end gap-3 sm:p-5">
          {missingCategories > 0 && (
            <p className="mr-auto text-xs font-medium text-amber-700">
              {autoClassifyingCount > 0
                ? `Consultando y clasificando ${autoClassifyingCount} factura${autoClassifyingCount !== 1 ? "s" : ""} automáticamente. Esta pantalla se actualizará sola.`
                : `Revisa el tipo de gasto de ${missingCategories} factura${missingCategories !== 1 ? "s" : ""} para continuar.`}
            </p>
          )}
          <button
            type="button"
            onClick={() => { setInMonthPhase(true); setMonthStep(2); }}
            disabled={missingCategories > 0}
            className={primaryBtn}
          >
            Continuar <FiChevronRight size={16} />
          </button>
        </div>
      )}

      {/* Footer — modo normal (single) */}
      {!inMonthPhase && !isMultiMode && (
      <div className="border-t border-slate-200 p-4 flex items-center justify-between gap-3 sm:p-5">
        <button
          type="button"
          onClick={goPrev}
          disabled={step === 1}
          className={secondaryBtn}
        >
          <FiChevronLeft size={16} /> Anterior
        </button>

        <div className="flex items-center gap-2">
          {/* Saltar paso */}
          {step === 1 && missingCategories > 0 && (
            <p className="text-xs font-medium text-amber-700">
              {autoClassifyingCount > 0
                ? `Consultando y clasificando ${autoClassifyingCount} factura${autoClassifyingCount !== 1 ? "s" : ""} automáticamente...`
                : "Revisa el tipo de gasto de las facturas que no pudieron clasificarse automáticamente."}
            </p>
          )}
          {step === 1 && canSkipStep1 && missingCategories === 0 && (
            <button
              type="button"
              onClick={goNext}
              className={ghostBtn}
            >
              <FiSkipForward size={14} /> Saltar
            </button>
          )}
          {(step === 2 || step === 3) && (
            <button type="button" onClick={goNext} className={ghostBtn}>
              <FiSkipForward size={14} /> Saltar
            </button>
          )}

          {/* Botón principal */}
          {step < 4 ? (
            <button
              type="button"
              onClick={goNext}
              disabled={step === 1 && missingCategories > 0}
              className={primaryBtn}
            >
              Siguiente <FiChevronRight size={16} />
            </button>
          ) : submitted ? (
            // Solo despues de enviar: antes, "Finalizar" cerraba sin enviar y parecia que ya se habia enviado.
            <button
              type="button"
              onClick={handleNextAllowance}
              className={primaryBtn}
            >
              <FiCheck size={14} /> Finalizar
            </button>
          ) : null}
        </div>
      </div>
      )}
    </div>
  );
}

// ── Componentes modo-mes ──────────────────────────────────────────────────────

// Rango de fechas valido para notas/compras en modo-mes: la union de TODAS
// las salidas del lote, no solo el dia exacto de la salida seleccionada en
// el desplegable. Antes el formulario tomaba visit_date de una sola salida
// (la seleccionada) como unico dia valido, bloqueando fechas de cualquier
// otra salida del mismo mes -- reusa el mismo mecanismo Inicio/Cierre que ya
// leen ManualNoteForm/PurchaseNoInvoiceForm via parseRange(allowance.notes).
const buildMonthRangeAllowance = (targetAllowance, allowances) => {
  const dates = allowances
    .map((a) => String(a.visit_date || "").slice(0, 10))
    .filter(Boolean)
    .sort();
  if (!dates.length) return targetAllowance;
  const start = dates[0];
  const end = dates[dates.length - 1];
  return {
    ...targetAllowance,
    notes: `Resumen operacional Inicio: ${start} | Cierre: ${end}`,
  };
};

function MonthStep2Notes({
  allowances, noteTargetId, onSetNoteTargetId, notes, loading, saving,
  onCreate, onUpdate, onDelete,
}) {
  const targetAllowance = allowances.find((a) => a.id === noteTargetId) || allowances[0];
  const rangeAllowance = buildMonthRangeAllowance(targetAllowance, allowances);
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-semibold text-slate-900">Notas de venta manual</p>
        <p className="mt-1 text-xs text-slate-600">
          Agrega notas de venta que no estan en el SRI. Selecciona la salida a la que pertenece cada una.
        </p>
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-600">Salida operacional</label>
        <select
          value={noteTargetId || ""}
          onChange={(e) => onSetNoteTargetId(Number(e.target.value))}
          className="min-h-9 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          {allowances.map((a) => (
            <option key={a.id} value={a.id}>
              {a.city || `#${a.id}`} — {fmtDate(a.visit_date)}
            </option>
          ))}
        </select>
      </div>
      {targetAllowance && (
        <ManualNoteForm allowance={rangeAllowance} onSubmit={onCreate} loading={saving} destination={targetAllowance.city} />
      )}
      {loading ? (
        <p className="flex items-center gap-2 py-3 text-xs text-slate-600"><FiRefreshCw className="animate-spin" size={12} /> Cargando notas...</p>
      ) : notes.length === 0 ? (
        <p className="py-2 text-xs italic text-slate-600">Sin notas de venta registradas</p>
      ) : (
        <div className="space-y-4">
          {allowances.map((a) => {
            const aNotes = notes.filter((n) => n.allowance_id === a.id || n._allowance?.id === a.id);
            if (!aNotes.length) return null;
            return (
              <div key={a.id}>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  {a.city || `#${a.id}`} — {fmtDate(a.visit_date)}
                </p>
                <ManualNotesTable
                  notes={aNotes}
                  isFinance={false}
                  isRequester={true}
                  onUpdate={onUpdate}
                  onDelete={onDelete}
                  dateMin={rangeAllowance.notes?.match(/Inicio:\s*(\d{4}-\d{2}-\d{2})/)?.[1]}
                  dateMax={rangeAllowance.notes?.match(/Cierre:\s*(\d{4}-\d{2}-\d{2})/)?.[1]}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MonthStep3Purchases({
  allowances, purchaseTargetId, onSetPurchaseTargetId, purchases, loading, saving, onCreate, onUpdate, onDelete,
}) {
  const targetAllowance = allowances.find((a) => a.id === purchaseTargetId) || allowances[0];
  const rangeAllowance = buildMonthRangeAllowance(targetAllowance, allowances);
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-semibold text-slate-900">Compras sin factura</p>
        <p className="mt-1 text-xs text-slate-600">
          Registra gastos sin comprobante. Selecciona la salida a la que pertenece cada compra.
        </p>
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-600">Salida operacional</label>
        <select
          value={purchaseTargetId || ""}
          onChange={(e) => onSetPurchaseTargetId(Number(e.target.value))}
          className="min-h-9 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          {allowances.map((a) => (
            <option key={a.id} value={a.id}>
              {a.city || `#${a.id}`} — {fmtDate(a.visit_date)}
            </option>
          ))}
        </select>
      </div>
      {targetAllowance && (
        <PurchaseNoInvoiceForm allowance={rangeAllowance} onSubmit={onCreate} loading={saving} />
      )}
      {loading ? (
        <p className="flex items-center gap-2 py-3 text-xs text-slate-600"><FiRefreshCw className="animate-spin" size={12} /> Cargando compras...</p>
      ) : purchases.length === 0 ? (
        <p className="py-2 text-xs italic text-slate-600">Sin compras sin factura registradas</p>
      ) : (
        <div className="space-y-4">
          {allowances.map((a) => {
            const aPurchases = purchases.filter((p) => p.allowance_id === a.id || p._allowance?.id === a.id);
            if (!aPurchases.length) return null;
            return (
              <div key={a.id}>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  {a.city || `#${a.id}`} — {fmtDate(a.visit_date)}
                </p>
                <PurchaseNoInvoiceTable purchases={aPurchases} onUpdate={onUpdate} onDelete={onDelete} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MonthStep4Summary({ allowances, monthSubmitting, monthSubmitted, allInvoices, allNotes, allPurchases, onSubmit }) {
  const breakdown = getModeBreakdown({ invoices: allInvoices, manualNotes: allNotes, purchases: allPurchases });
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-semibold text-slate-900">Resumen del mes</p>
        <p className="mt-1 text-xs text-slate-600">
          {allowances.length} salida{allowances.length !== 1 ? "s" : ""} con viatico este mes.
        </p>
      </div>

      {/* Por salida */}
      <div className="space-y-2">
        {allowances.map((a) => {
          const aInvs = allInvoices.filter((i) => i.allowance_id === a.id || i._allowance?.id === a.id);
          const aNotes = allNotes.filter((n) => n.allowance_id === a.id || n._allowance?.id === a.id);
          const aPurchases = allPurchases.filter((p) => p.allowance_id === a.id || p._allowance?.id === a.id);
          const km = Number(a.km_reimbursement_amount || 0);
          const total = [...aInvs, ...aNotes, ...aPurchases].reduce((sum, x) => sum + Number(x.total || 0), 0) + km;
          return (
            <div key={a.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">{a.city || `#${a.id}`}</p>
                <p className="text-xs text-slate-600">
                  {fmtDate(a.visit_date)} &middot; {km > 0 ? `${Number(a.distance_km || 0).toFixed(1)} km = ${toMoney(km)} · ` : "sin valor por km · "}
                  {aInvs.length} fact. + {aNotes.length} notas + {aPurchases.length} compras
                </p>
              </div>
              <p className="font-mono text-sm font-bold text-slate-900">{toMoney(total)}</p>
            </div>
          );
        })}
      </div>

      {/* Valor por km del vehiculo personal: no depende de facturas */}
      {allowances.some((a) => Number(a.km_reimbursement_amount || 0) > 0) && (
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-emerald-50 p-4">
          <div>
            <p className="text-sm font-semibold text-slate-900">Valor por km del vehiculo</p>
            <p className="text-xs text-slate-600">Km recorridos x valor por km vigente. Se suma solo, sin factura.</p>
          </div>
          <p className="font-mono text-xl font-bold text-emerald-700">{toMoney(allowances.reduce((s, a) => s + Number(a.km_reimbursement_amount || 0), 0))}</p>
        </div>
      )}

      {/* Totales por modo */}
      <div className="grid gap-3 md:grid-cols-2">
        {EXPENSE_MODES.map((mode) => {
          const item = breakdown[mode.value];
          return (
            <div key={mode.value} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-slate-900">{mode.label}</p>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${mode.value === "with_card" ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-700"}`}>
                  {item.count} registro{item.count !== 1 ? "s" : ""}
                </span>
              </div>
              <p className="mt-2 text-xl font-bold text-slate-900">{toMoney(item.total)}</p>
              <p className="mt-1 text-xs text-slate-600">Aprobador: {mode.approver}</p>
              <p className="text-xs text-slate-600">Liquidacion: {mode.settlement}</p>
            </div>
          );
        })}
      </div>

      {monthSubmitted ? (
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-emerald-50 px-4 py-3">
          <FiCheckCircle className="h-5 w-5 shrink-0 text-emerald-700" />
          <div>
            <p className="text-sm font-semibold text-emerald-700">
              {allowances.length} salida{allowances.length !== 1 ? "s" : ""} enviada{allowances.length !== 1 ? "s" : ""} a revision
            </p>
            <p className="text-xs text-emerald-700">Cada bloque se enviara al aprobador correspondiente segun su modo de gasto.</p>
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border border-blue-100 bg-sky-50 p-4">
          <p className="text-sm text-sky-700">
            Al enviar, {allowances.length === 1 ? "la salida pasara" : `las ${allowances.length} salidas pasaran`} al flujo de aprobacion.
            Los gastos sin tarjeta van a talento humano y los gastos con tarjeta al aprobador financiero.
          </p>
          <button type="button" onClick={onSubmit} disabled={monthSubmitting} className={`${primaryBtn} w-full sm:w-auto`}>
            {monthSubmitting ? <FiRefreshCw className="animate-spin" size={14} /> : <FiCheckCircle size={14} />}
            {monthSubmitting ? "Enviando..." : `Enviar ${allowances.length} salida${allowances.length !== 1 ? "s" : ""} a revision`}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Paso 1 ────────────────────────────────────────────────────────────────────

function Step2Notes({ allowance, notes, loading, saving, onCreate, onUpdate, onDelete }) {
  if (!allowance) return null;
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-semibold text-slate-900">Notas de venta manual</p>
        <p className="mt-1 text-xs text-slate-600">Agrega las notas de venta que no están registradas en el SRI. Puedes agregar varias.</p>
      </div>
      <ManualNoteForm
        allowance={allowance}
        onSubmit={onCreate}
        loading={saving}
        destination={allowance.city}
      />
      {loading ? (
        <p className="text-xs text-slate-600 py-3 flex items-center gap-2"><FiRefreshCw className="animate-spin" size={12} /> Cargando notas...</p>
      ) : (
        <ManualNotesTable
          notes={notes}
          isFinance={false}
          isRequester={true}
          onUpdate={onUpdate}
          onDelete={onDelete}
          dateMin={allowance.notes?.match(/Inicio:\s*(\d{4}-\d{2}-\d{2})/)?.[1] || String(allowance.visit_date || '').slice(0, 10)}
          dateMax={allowance.notes?.match(/Cierre:\s*(\d{4}-\d{2}-\d{2})/)?.[1] || String(allowance.visit_date || '').slice(0, 10)}
        />
      )}
    </div>
  );
}

// ── Paso 3 ────────────────────────────────────────────────────────────────────

function Step3Purchases({ allowance, purchases, loading, saving, onCreate, onUpdate, onDelete }) {
  if (!allowance) return null;
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-semibold text-slate-900">Compras sin factura</p>
        <p className="mt-1 text-xs text-slate-600">Registra gastos que no generaron ningún comprobante. Requieren aprobación de finanzas y talento humano. Puedes agregar varias.</p>
      </div>
      <PurchaseNoInvoiceForm
        allowance={allowance}
        onSubmit={onCreate}
        loading={saving}
      />
      {loading ? (
        <p className="text-xs text-slate-600 py-3 flex items-center gap-2"><FiRefreshCw className="animate-spin" size={12} /> Cargando compras...</p>
      ) : (
        <PurchaseNoInvoiceTable
          purchases={purchases}
          onUpdate={onUpdate}
          onDelete={onDelete}
        />
      )}
    </div>
  );
}

// ── Paso 4 ────────────────────────────────────────────────────────────────────

function Step4Summary({
  allowance,
  loading,
  submitted,
  submitting,
  existingInvoices,
  manualNotes,
  purchases,
  previewRows = [],
  onSubmit,
}) {
  if (!allowance) return null;

  const previewInvoices = existingInvoices.length ? existingInvoices : previewRows.filter((row) => row.selected && row.in_trip_date_range);
  const breakdown = getModeBreakdown({ invoices: previewInvoices, manualNotes, purchases });

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-semibold text-slate-900">Resumen del viatico</p>
        <p className="mt-1 text-xs text-slate-600">Revisa el consolidado antes de enviar a aprobacion.</p>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 py-4 text-xs text-slate-600"><FiRefreshCw className="animate-spin" size={12} /> Cargando resumen...</p>
      ) : (
        <ConsolidatedSummary allowance={allowance} />
      )}

      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Facturas SRI", count: existingInvoices.length },
          { label: "Notas manuales", count: manualNotes.length },
          { label: "Compras sin factura", count: purchases.length },
        ].map(({ label, count }) => (
          <div key={label} className="rounded-xl border border-slate-200 p-3 text-center">
            <p className="text-2xl font-bold text-slate-900">{count}</p>
            <p className="mt-0.5 text-xs text-slate-600">{label}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {EXPENSE_MODES.map((mode) => {
          const item = breakdown[mode.value];
          return (
            <div key={mode.value} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-slate-900">{mode.label}</p>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${mode.value === "with_card" ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-700"}`}>
                  {item.count} registro{item.count !== 1 ? "s" : ""}
                </span>
              </div>
              <p className="mt-2 text-xl font-bold text-slate-900">{toMoney(item.total)}</p>
              <p className="mt-1 text-xs text-slate-600">Aprobador: {mode.approver}</p>
              <p className="text-xs text-slate-600">Liquidacion: {mode.settlement}</p>
            </div>
          );
        })}
      </div>

      {submitted ? (
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-emerald-50 px-4 py-3">
          <FiCheckCircle className="h-5 w-5 shrink-0 text-emerald-700" />
          <div>
            <p className="text-sm font-semibold text-emerald-700">Enviado para aprobacion</p>
            <p className="text-xs text-emerald-700">Cada bloque se enviara al aprobador correspondiente segun su modo de gasto.</p>
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border border-blue-100 bg-sky-50 p-4">
          <p className="text-sm text-sky-700">
            Al enviar, el viatico pasara al flujo de aprobacion correspondiente. Los gastos sin tarjeta van a talento humano y los gastos con tarjeta al aprobador financiero.
          </p>
          <button
            type="button"
            onClick={onSubmit}
            disabled={submitting}
            className={`${primaryBtn} w-full sm:w-auto`}
          >
            {submitting ? <FiRefreshCw className="animate-spin" size={14} /> : <FiCheckCircle size={14} />}
            {submitting ? "Enviando..." : "Enviar para aprobacion"}
          </button>
        </div>
      )}
    </div>
  );
}
