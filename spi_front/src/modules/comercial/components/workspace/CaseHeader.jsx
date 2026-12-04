import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiActivity, FiAlertTriangle, FiBriefcase, FiCheckCircle, FiChevronDown, FiChevronUp, FiClock, FiExternalLink, FiFileText, FiFlag, FiRefreshCw, FiShoppingBag, FiUnlock, FiZap } from "react-icons/fi";
import { HeroButton, PageHero, SectionCard } from "../../../../core/ui/components/PageKit";
import api from "../../../../core/api";
import { useUI } from "../../../../core/ui/UIContext";
import { useAuth } from "../../../../core/auth/AuthContext";
import { useBusinessCaseWorkspaceOptional } from "./BusinessCaseWorkspaceContext";
import { resolvePurchaseOrigin, getPurchaseOriginBadge, getFlowStateBadge, roleToLabel, shortBcCode } from "../../../../core/utils/businessCaseFlowState";
import { getSectionLabel } from "../../../../core/utils/businessCaseSections";

const getNaturalErrorMessage = (err, fallback) => {
 const raw = String(err?.response?.data?.message || "").trim();
 return raw || fallback;
};

const resolveInitiator = (guidance = {}) => {
 const bc = guidance?.businessCase || {};
 const name =
 guidance?.created_by_name ||
 guidance?.createdByName ||
 bc?.created_by_name ||
 bc?.createdByName ||
 guidance?.modern_bc_metadata?.created_by_name ||
 guidance?.modern_bc_metadata?.createdByName ||
 null;
 const email =
 guidance?.created_by_email ||
 guidance?.createdByEmail ||
 bc?.created_by_email ||
 bc?.createdByEmail ||
 guidance?.modern_bc_metadata?.created_by_email ||
 guidance?.modern_bc_metadata?.createdByEmail ||
 null;
 return name || email || null;
};

const formatDuration = (seconds) => {
 const safe = Number(seconds);
 if (!Number.isFinite(safe) || safe < 0) return null;
 const hours = Math.floor(safe / 3600);
 const minutes = Math.floor((safe % 3600) / 60);
 return `${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m`;
};

const formatDateTime = (value) => {
 if (!value) return "No disponible";
 const parsed = new Date(value);
 if (Number.isNaN(parsed.getTime())) return "No disponible";
 return parsed.toLocaleString("es-EC", {
 year: "numeric",
 month: "2-digit",
 day: "2-digit",
 hour: "2-digit",
 minute: "2-digit",
 hour12: false,
 });
};

const CaseHeader = ({ uiGuidance, onRefresh, onOpenReopenRequest, onOpenReopenDecision, headerActions = null }) => {
 const workspace = useBusinessCaseWorkspaceOptional();
 const { showToast } = useUI();
 const { user } = useAuth();
 const resolvedGuidance = uiGuidance || workspace?.uiGuidance || null;
 const resolvedRefresh = onRefresh || workspace?.onRefresh;
 const { businessCaseId, sectionOwnership } = resolvedGuidance || {};
 // ui-guidance no siempre trae clientName: cae al nombre del caso cargado en el workspace.
 const clientName = resolvedGuidance?.clientName || resolvedGuidance?.businessCase?.client_name || workspace?.businessCase?.client_name || null;
 const { completionSummary } = sectionOwnership || {};
 const preflow = resolvedGuidance?.preflow || null;
 const postStatisticsSla = preflow?.postStatisticsSla || null;
 const hasActivePostStatisticsSla = Boolean(
  postStatisticsSla?.startedAt && !postStatisticsSla?.completedAt,
 );
 const slaStatus = resolvedGuidance?.slaStatus || null;
 const feasibility = resolvedGuidance?.workspaceData?.feasibility || null;
 const feasibilityDecision = feasibility?.decision || null;
 const [nowMs, setNowMs] = useState(Date.now());
 const [showStageDetail, setShowStageDetail] = useState(false);

 // Hoja de Sheets: elemento universal del BC (no solo de Determinaciones) --
 // se muestra en el header para que cualquier seccion pueda abrir/actualizar/
 // sincronizar la hoja oficial sin depender de estar parado en Determinaciones.
 const [sheetUrl, setSheetUrl] = useState(null);
 const [sheetSyncing, setSheetSyncing] = useState(false);
 const [pullingFromSheet, setPullingFromSheet] = useState(false);

 const loadExistingSheetUrl = useCallback(async () => {
  if (!businessCaseId) return;
  try {
   const res = await api.get(`/business-case/${businessCaseId}/sheets/preview`);
   const url = res?.data?.data?.last_generation?.sheet_url;
   if (url) setSheetUrl(url);
  } catch (_err) {
   // sin Sheet generada todavia -- no es un error para el header
  }
 }, [businessCaseId]);

 useEffect(() => {
  loadExistingSheetUrl();
 }, [loadExistingSheetUrl]);

 const triggerAutoSheetSync = useCallback(async (caseId, options = {}) => {
  if (!caseId) return;
  setSheetSyncing(true);
  try {
   const res = await api.post(`/business-case/${caseId}/sheets/generate`, {
    force_recreate: Boolean(options.forceRecreate),
   });
   const jobId = res?.data?.data?.job_id;
   if (!jobId) return;
   let attempts = 0;
   const poll = async () => {
    if (attempts >= 24) return;
    attempts += 1;
    await new Promise((r) => setTimeout(r, attempts < 8 ? 1000 : attempts < 16 ? 2000 : 3000));
    const statusRes = await api.get(`/business-case/${caseId}/sheets/jobs/${jobId}`);
    const job = statusRes?.data?.data || statusRes?.data;
    if (job?.status === "completed" && job?.sheet_url) {
     setSheetUrl(job.sheet_url);
     return;
    }
    if (job?.status === "failed") return;
    await poll();
   };
   await poll();
  } catch (err) {
   console.warn("[CaseHeader] auto-sheet-sync error", err?.message);
  } finally {
   setSheetSyncing(false);
  }
 }, []);

 const handleSyncFromSheet = useCallback(async () => {
  if (!businessCaseId) return;
  setPullingFromSheet(true);
  try {
   const res = await api.post(`/business-case/${businessCaseId}/consumption-items/sync-from-sheet`);
   const updated = res?.data?.data?.updated ?? 0;
   const created = res?.data?.data?.created ?? 0;
   if (updated > 0 || created > 0) {
    showToast(`Se sincronizaron ${created} nuevo(s) y ${updated} cantidad(es) desde el Sheet.`, "success");
    resolvedRefresh?.();
   } else {
    showToast("No hay cambios en el Sheet para sincronizar.", "info");
   }
  } catch (err) {
   showToast(getNaturalErrorMessage(err, "No se pudo sincronizar desde el Sheet"), "error");
  } finally {
   setPullingFromSheet(false);
  }
 }, [businessCaseId, resolvedRefresh, showToast]);

 // Mismo badge de flow_state que ya usa BusinessCasePicker (una sola fuente
 // de verdad legible en espanol) -- antes este header tenia su propio
 // diccionario de los 9 estados crudos de la maquina de estados, alimentado
 // por workflowState.currentState, que el backend nunca enviaba (siempre
 // caia a "Borrador Inicial" sin importar el estado real del BC).
 const flowStateBadge = useMemo(
  () => getFlowStateBadge({ flow_state: resolvedGuidance?.flowState }),
  [resolvedGuidance?.flowState],
 );
 const serverNowOffsetMs = useMemo(() => {
 if (!preflow?.serverNow) return 0;
 const serverMs = new Date(preflow.serverNow).getTime();
 if (!Number.isFinite(serverMs)) return 0;
 return serverMs - Date.now();
 }, [preflow?.serverNow]);

 const deadlineMs = useMemo(() => {
  const deadline = hasActivePostStatisticsSla
   ? postStatisticsSla?.deadlineAt
   : preflow?.deadlineAt;
  return deadline ? new Date(deadline).getTime() : null;
 }, [hasActivePostStatisticsSla, postStatisticsSla?.deadlineAt, preflow?.deadlineAt]);

 useEffect(() => {
 if (!deadlineMs || preflow?.isExpired) return undefined;
 const id = setInterval(() => setNowMs(Date.now()), 1000);
 return () => clearInterval(id);
 }, [deadlineMs, preflow?.isExpired]);

 const countdownLabelDetailed = useMemo(() => {
 if (!deadlineMs) return null;
 const effectiveNow = nowMs + serverNowOffsetMs;
 const diff = Math.max(0, deadlineMs - effectiveNow);
 const totalSeconds = Math.floor(diff / 1000);
 const hours = Math.floor(totalSeconds / 3600);
 const minutes = Math.floor((totalSeconds % 3600) / 60);
 const seconds = totalSeconds % 60;
 return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
 }, [deadlineMs, nowMs, serverNowOffsetMs]);

 const countdownUrgency = useMemo(() => {
 if (!deadlineMs) return "normal";
 const effectiveNow = nowMs + serverNowOffsetMs;
 const diffMs = Math.max(0, deadlineMs - effectiveNow);
 const diffHours = diffMs / (1000 * 60 * 60);
 if (diffHours <= 6) return "critical";
 if (diffHours <= 24) return "warning";
 return "normal";
 }, [deadlineMs, nowMs, serverNowOffsetMs]);

 const preflowProgressPercent = useMemo(() => {
 const required = preflow?.requiredSections?.length || 0;
 const completed = preflow?.completedRequiredSections?.length || 0;
 if (!required) return 0;
 return Math.min(100, Math.round((completed / required) * 100));
 }, [preflow?.completedRequiredSections?.length, preflow?.requiredSections?.length]);
 const postStatisticsProgressPercent = useMemo(() => {
  const total = Number(completionSummary?.totalSections || 0);
  const completed = Number(completionSummary?.completedSections || 0);
  if (total <= 0) return preflowProgressPercent;
  return Math.min(100, Math.round((completed / total) * 100));
 }, [completionSummary?.completedSections, completionSummary?.totalSections, preflowProgressPercent]);
 const preflowCompletedSet = useMemo(
 () => new Set(preflow?.completedRequiredSections || []),
 [preflow?.completedRequiredSections],
 );
 const preflowSlaStatus = useMemo(() => {
 if (!preflow?.isActive || postStatisticsSla?.completedAt) return null;
 const effectiveNow = nowMs + serverNowOffsetMs;
 const windowExpired = Boolean(deadlineMs && effectiveNow >= deadlineMs);
 if (windowExpired || preflow?.isExpired || postStatisticsSla?.status === "overdue") {
 return {
  label: hasActivePostStatisticsSla ? "Plazo general de 48 h vencido" : "Plazo de 48 h vencido",
  badge: "bg-white text-rose-700 border-rose-200",
 };
 }
 if (countdownUrgency === "critical") {
 return {
  label: hasActivePostStatisticsSla ? "Plazo general de 48 h por vencer" : "Plazo de 48 h por vencer",
  badge: "bg-white text-amber-700 border-amber-200",
 };
 }
 return {
  label: hasActivePostStatisticsSla ? "Plazo general de 48 h en tiempo" : "Plazo de 48 h en tiempo",
  badge: "bg-white text-emerald-700 border-emerald-200",
 };
 }, [
  countdownUrgency,
  deadlineMs,
  hasActivePostStatisticsSla,
  nowMs,
  postStatisticsSla?.completedAt,
  postStatisticsSla?.status,
  preflow?.isActive,
  preflow?.isExpired,
  serverNowOffsetMs,
 ]);

 const purchaseOriginBadge = useMemo(
 () => getPurchaseOriginBadge(resolvePurchaseOrigin(resolvedGuidance || {})),
 [resolvedGuidance],
 );
 const initiatorLabel = useMemo(() => resolveInitiator(resolvedGuidance), [resolvedGuidance]);
 const preflowActiveRoleLabel = useMemo(
 () => (hasActivePostStatisticsSla ? "Todos los participantes" : roleToLabel(preflow?.activeRole)),
 [hasActivePostStatisticsSla, preflow?.activeRole],
 );
 const commercialElapsedLabel = useMemo(
 () => formatDuration(preflow?.commercial?.elapsedSeconds),
 [preflow?.commercial?.elapsedSeconds],
 );
 const stageWindows = Array.isArray(preflow?.stageWindows) ? preflow.stageWindows : [];
 const extensionRequest = preflow?.extensionRequest || null;
 const canRequestPreflowReopen = Boolean(resolvedGuidance?.permissions?.canRequestPreflowReopen);
 const canResolvePreflowReopen = Boolean(
  resolvedGuidance?.permissions?.canResolvePreflowReopen &&
  extensionRequest?.status === "pending",
 );
 const activeWindowLabel = hasActivePostStatisticsSla
  ? "Plazo general tras la validación"
  : preflow?.phaseLabel || "Etapa activa";
 const technicalSlaExpired = Boolean(
  preflow?.isActive &&
  String(preflow?.activePhase || "").toLowerCase() === "review" &&
  String(preflow?.activeRole || "").toLowerCase() === "jefe_servicio" &&
  preflow?.isExpired,
 );
 const canUpdateSheet = String(user?.role || user?.scope || user?.role_name || "").trim().toLowerCase() === "jefe_ti";

 const completed = Number(completionSummary?.completedSections ?? 0);
 const total = Number(completionSummary?.totalSections ?? 0);
 const overallPercent = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
 const reviewPhase = String(preflow?.activePhase || "").toLowerCase() === "review";
 const slaChip = slaStatus?.hasSla
  ? {
     label: slaStatus.status === "overdue"
      ? `Plazo vencido (${slaStatus.elapsedDays} de ${slaStatus.slaDays} días)`
      : `${slaStatus.status === "at_risk" ? "Plazo en riesgo" : "En plazo"}: ${slaStatus.remainingDays} días restantes`,
     icon: FiClock,
    }
  : null;

 return (
 <>
 <PageHero
  eyebrow={`Business Case · ${shortBcCode(businessCaseId)}`}
  title={clientName || "Cliente sin nombre"}
  subtitle={`${initiatorLabel ? `Iniciado por ${initiatorLabel}.` : "Caso de negocio por secciones."}${feasibilityDecision?.decided_at ? ` Cerrado como ${feasibilityDecision?.is_feasible ? "factible" : "no factible"}.` : ""}`}
  icon={FiBriefcase}
  accents={[FiFileText, FiCheckCircle]}
  chips={[
   { label: flowStateBadge.label, icon: FiFlag },
   { label: purchaseOriginBadge.label, icon: FiShoppingBag },
   slaChip,
  ]}
  actions={(
   <>
    {headerActions}
    <HeroButton icon={FiRefreshCw} onClick={resolvedRefresh}>Actualizar</HeroButton>
   </>
  )}
 />

 <SectionCard
  icon={FiActivity}
  tone="bg-sky-50 text-sky-600"
  title="Estado del caso"
  subtitle={`${completed} de ${total} secciones completadas`}
  index={1}
 >
 <div className="space-y-4 p-4 sm:p-5">
 {/* Avance general */}
 <div>
  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={overallPercent} aria-valuemin={0} aria-valuemax={100}>
   <div className="h-2 rounded-full bg-blue-600 transition-all" style={{ width: `${overallPercent}%` }} />
  </div>
  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
   <div className="rounded-2xl bg-emerald-50 px-2 py-2">
    <p className="text-lg font-semibold text-emerald-700">{completed}</p>
    <p className="text-xs text-emerald-700">Completadas</p>
   </div>
   <div className="rounded-2xl bg-amber-50 px-2 py-2">
    <p className="text-lg font-semibold text-amber-700">{completionSummary?.inProgressSections ?? 0}</p>
    <p className="text-xs text-amber-700">En curso</p>
   </div>
   <div className="rounded-2xl bg-slate-50 px-2 py-2">
    <p className="text-lg font-semibold text-slate-700">{completionSummary?.pendingSections ?? 0}</p>
    <p className="text-xs text-slate-600">Pendientes</p>
   </div>
  </div>
 </div>

 {/* Hoja oficial del BC en Google Sheets */}
 {(sheetUrl || sheetSyncing) && (
 <div className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 sm:flex-row sm:items-center">
  <div className="flex items-center gap-2 text-sm font-medium text-emerald-800">
   {sheetSyncing ? <FiRefreshCw size={14} className="shrink-0 animate-spin" /> : <FiExternalLink size={14} className="shrink-0" />}
   {sheetSyncing ? "Generando la hoja en Google Sheets…" : "Hoja de cálculo disponible"}
  </div>
  {!sheetSyncing && (
  <div className="grid grid-cols-1 gap-2 sm:ml-auto sm:flex sm:flex-wrap">
   {canUpdateSheet && (
   <>
    <button
     type="button"
     onClick={() => triggerAutoSheetSync(businessCaseId, { forceRecreate: true })}
     disabled={sheetSyncing}
     className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 active:scale-[0.97] disabled:opacity-50 sm:min-h-[36px]"
    >
     <FiRefreshCw size={14} /> Actualizar hoja
    </button>
    <button
     type="button"
     onClick={handleSyncFromSheet}
     disabled={pullingFromSheet || sheetSyncing}
     title="Trae las cantidades que se llenaron directamente en la columna Cantidad Anual de la hoja"
     className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 active:scale-[0.97] disabled:opacity-50 sm:min-h-[36px]"
    >
     <FiRefreshCw size={14} className={pullingFromSheet ? "animate-spin" : ""} /> Traer cantidades de la hoja
    </button>
   </>
   )}
   <a
    href={sheetUrl}
    target="_blank"
    rel="noreferrer"
    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] sm:min-h-[36px]"
   >
    <FiExternalLink size={14} /> Abrir hoja
   </a>
  </div>
  )}
 </div>
 )}

 {/* Fin del preflow comercial: decir que se envio y a quien le toca. */}
 {preflow && !hasActivePostStatisticsSla && (preflow.readyToStartProcess || reviewPhase) && (
 <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-800" role="status">
  <FiCheckCircle className="mt-0.5 shrink-0 text-emerald-600" size={18} />
  <div className="min-w-0 text-sm">
   <p className="font-semibold">Enviado a {reviewPhase && preflow.activeRole ? roleToLabel(preflow.activeRole) : "Jefatura comercial"}</p>
   <p className="mt-0.5 text-xs">Las secciones comerciales están completas. Te avisaremos cuando el caso avance o necesite cambios.</p>
  </div>
 </div>
 )}

 {/* Ventana de revision activa (preflow 48h) */}
 {preflow?.isActive && (!postStatisticsSla?.completedAt || !postStatisticsSla?.startedAt) && (
 <div
  className={`space-y-3 rounded-2xl border p-4 ${
   preflow?.isExpired || countdownUrgency === "critical"
    ? "border-rose-200 bg-rose-50"
    : countdownUrgency === "warning"
    ? "border-amber-200 bg-amber-50"
    : "border-sky-200 bg-sky-50"
  }`}
 >
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div>
    <p className={`text-xs font-semibold uppercase tracking-wide ${preflow?.isExpired ? "text-rose-700" : "text-sky-700"}`}>
     {String(activeWindowLabel).toLowerCase() === String(preflowActiveRoleLabel).toLowerCase() ? activeWindowLabel : `${activeWindowLabel} · ${preflowActiveRoleLabel}`}
    </p>
    <p className="mt-1 font-mono text-lg font-semibold text-slate-900">
     {(preflow?.isExpired || (hasActivePostStatisticsSla && deadlineMs && nowMs + serverNowOffsetMs >= deadlineMs))
      ? "00:00:00"
      : countdownLabelDetailed || "00:00:00"}
    </p>
   </div>
   {preflowSlaStatus && (
   <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${preflowSlaStatus.badge}`}>
    <FiAlertTriangle size={12} /> {preflowSlaStatus.label}
   </span>
   )}
  </div>

  <div className="flex flex-col gap-2 text-xs text-slate-700 sm:flex-row sm:items-center sm:gap-4">
   <div className="flex min-w-0 flex-1 items-center gap-2">
    <span className="shrink-0">{hasActivePostStatisticsSla ? "Avance del proceso" : "Avance comercial"}</span>
    <div className="h-2 flex-1 rounded-full bg-white sm:max-w-[10rem]">
     <div
      className="h-2 rounded-full bg-blue-600 transition-all"
      style={{ width: `${hasActivePostStatisticsSla ? postStatisticsProgressPercent : preflowProgressPercent}%` }}
     />
    </div>
    <span className="shrink-0 font-semibold">{hasActivePostStatisticsSla ? postStatisticsProgressPercent : preflowProgressPercent}%</span>
   </div>
   {commercialElapsedLabel && (
    <span className="shrink-0 text-slate-600">
     {hasActivePostStatisticsSla ? "Tiempo hasta la validación" : "Tiempo comercial"}: {commercialElapsedLabel}
    </span>
   )}
  </div>

  {Array.isArray(preflow?.requiredSections) && preflow.requiredSections.length > 0 && (
  <div className="flex flex-wrap items-center gap-2 border-t border-white/80 pt-3">
   <span className="text-xs font-semibold text-slate-700">Plazo por sección:</span>
   {preflow.requiredSections.map((sectionKey) => {
    const done = preflowCompletedSet.has(sectionKey);
    return (
     <span
      key={sectionKey}
      className={`rounded-full border px-2.5 py-1 text-xs font-medium ${done ? "border-emerald-200 bg-white text-emerald-700" : "border-slate-200 bg-white text-slate-700"}`}
     >
      {getSectionLabel(sectionKey)} · {done ? "Completa" : "Pendiente"}
     </span>
    );
   })}
  </div>
  )}
 </div>
 )}

 {technicalSlaExpired && (
 <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-800">
  <FiAlertTriangle className="mt-0.5 shrink-0 text-amber-600" size={18} />
  <div className="min-w-0 text-sm">
   <p className="font-semibold">El plazo de Jefe de Servicio venció</p>
   <p className="mt-1 text-xs leading-5">
    Las 48 horas terminaron. No bloquea la edición ni la sincronización, pero conviene regularizar con una prórroga.
   </p>
   <p className="mt-2 text-xs font-semibold">
    {extensionRequest?.status === "pending"
     ? "La prórroga de 24 horas espera la decisión de Jefe Comercial."
     : "Jefe de Servicio puede pedir a Jefe Comercial una prórroga de 24 horas con su justificación."}
   </p>
  </div>
 </div>
 )}

 {(extensionRequest || canRequestPreflowReopen || canResolvePreflowReopen) && (
 <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
  <div className="min-w-0 space-y-1">
   <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Reapertura y prórrogas</p>
   {extensionRequest?.status === "pending" ? (
    <>
     <p className="text-sm font-semibold text-slate-900">
      {technicalSlaExpired ? "Prórroga de 24 horas pendiente" : `Solicitud pendiente para ${extensionRequest.phaseLabel} (${extensionRequest.roleLabel})`}
     </p>
     <p className="text-xs text-slate-600">
      Pedida por {extensionRequest.requestedByEmail || "sin dato"} el {formatDateTime(extensionRequest.requestedAt)}
     </p>
    </>
   ) : extensionRequest?.status === "approved" ? (
    <p className="text-sm font-semibold text-emerald-700">Reapertura aprobada. Nuevo límite: {formatDateTime(extensionRequest.newDeadlineAt)}</p>
   ) : extensionRequest?.status === "rejected" ? (
    <p className="text-sm font-semibold text-rose-700">La última solicitud de reapertura fue rechazada.</p>
   ) : (
    <p className="text-sm text-slate-700">
     {technicalSlaExpired
      ? "La prórroga se pide desde aquí y queda en el historial del Business Case."
      : "Si el plazo vence, el responsable de la etapa puede pedir más tiempo a Jefe Comercial."}
    </p>
   )}
   {extensionRequest?.reason && <p className="text-xs text-slate-600">Motivo: {extensionRequest.reason}</p>}
  </div>

  <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
   {canRequestPreflowReopen && extensionRequest?.status !== "pending" && (
    <button
     type="button"
     onClick={onOpenReopenRequest}
     className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] sm:min-h-[36px]"
    >
     <FiUnlock size={14} /> {technicalSlaExpired ? "Pedir prórroga de 24 h" : "Pedir más tiempo"}
    </button>
   )}
   {canResolvePreflowReopen && extensionRequest?.status === "pending" && (
    <button
     type="button"
     onClick={onOpenReopenDecision}
     className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] sm:min-h-[36px]"
    >
     <FiZap size={14} /> Revisar solicitud
    </button>
   )}
   {!canResolvePreflowReopen && extensionRequest?.status === "pending" && (
    <span className="inline-flex items-center justify-center rounded-full bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700">
     En revisión de Jefe Comercial
    </span>
   )}
  </div>
 </div>
 )}

 {/* Detalle de etapas: historico, colapsado por defecto */}
 {stageWindows.length > 0 && (
 <div>
  <button
   type="button"
   onClick={() => setShowStageDetail((prev) => !prev)}
   aria-expanded={showStageDetail}
   className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-blue-700"
  >
   {showStageDetail ? <FiChevronUp size={14} /> : <FiChevronDown size={14} />}
   Detalle de etapas ({stageWindows.length})
  </button>
  {showStageDetail && (
  <div className="mt-2 grid gap-3 md:grid-cols-2">
   {stageWindows.map((stage) => {
    const tone = stage.completedAt
     ? { box: "border-emerald-200 bg-emerald-50", pill: "bg-white text-emerald-700", label: "Completada" }
     : stage.isActive
     ? stage.isExpired
      ? { box: "border-rose-200 bg-rose-50", pill: "bg-white text-rose-700", label: "Vencida" }
      : { box: "border-sky-200 bg-sky-50", pill: "bg-white text-sky-700", label: "En curso" }
     : { box: "border-slate-200 bg-slate-50", pill: "bg-white text-slate-700", label: "Pendiente" };
    return (
     <div key={stage.key} className={`rounded-2xl border px-4 py-3 ${tone.box}`}>
      <div className="flex items-center justify-between gap-3">
       <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{stage.label}</p>
        <p className="truncate text-sm font-semibold text-slate-900">{stage.roleLabel || "Sin responsable"}</p>
       </div>
       <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${tone.pill}`}>{tone.label}</span>
      </div>
      <div className="mt-2 space-y-0.5 text-xs text-slate-600">
       <p>Inicio: {formatDateTime(stage.startedAt)}</p>
       <p>Límite: {formatDateTime(stage.deadlineAt)}</p>
       {stage.completedAt && <p>Cierre: {formatDateTime(stage.completedAt)}</p>}
      </div>
     </div>
    );
   })}
  </div>
  )}
 </div>
 )}
 </div>
 </SectionCard>
 </>
 );
};

export default CaseHeader;
