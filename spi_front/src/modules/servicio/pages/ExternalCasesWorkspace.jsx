import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { FiActivity, FiCheckCircle, FiClock, FiInbox, FiLink, FiPlus, FiRefreshCw, FiRepeat, FiSend, FiServer, FiShuffle, FiUser } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import Modal from "../../../core/ui/components/Modal";
import { useUI } from "../../../core/ui/UIContext";
import ExternalIntegrationHealthPanel from "../components/ExternalIntegrationHealthPanel";
import CorrectiveActionForm from "../components/CorrectiveActionForm";
import {
  createExternalCase,
  getExternalCasesWorkspaceKpi,
  getExternalProvidersHealth,
  listExternalCaseEvents,
  listExternalCasesWorkspace,
  listExternalProviderIdentities,
  postExternalCaseCeacDecision,
  processExternalCasesSyncQueue,
  reconcileExternalCaseState,
  retryExternalCaseSync,
  upsertExternalProviderIdentity,
} from "../../../core/api/externalCasesApi";
import { formatDateTimeEs, toStatusLabel } from "../../../core/utils/workflowUi";
import { DashboardLayout } from "../../../core/ui/layouts/DashboardLayout";
import { NetworkIllustration, ClearDayIllustration } from "../workspace/ServiceIllustrations";
import { EmptyState, FilterPill, LoadingState, PageHero, Panel, SearchField, SectionHeader } from "../workspace/WorkspaceUi";
import { TONE_STYLE } from "../workspace/activityModel";
import "../design/tokens.css";

const PROVIDER_OPTIONS = [
  { value: "", label: "Todos los proveedores" },
  { value: "navify", label: "Navify" },
  { value: "online_support", label: "Online Support" },
  { value: "rexis", label: "REXIS" },
  { value: "goapp", label: "GoApp" },
];

const STATUS_OPTIONS = [
  { value: "", label: "Todos los estados" },
  { value: "pending_validation", label: "Validación pendiente" },
  { value: "ready_to_sync", label: "Listo para sync" },
  { value: "external_created", label: "Creado externo" },
  { value: "dispatched", label: "Despachado" },
  { value: "work_in_progress", label: "Trabajo en progreso" },
  { value: "finalized", label: "Finalizado" },
  { value: "closed", label: "Cerrado" },
  { value: "sync_error", label: "Error de sync" },
  { value: "blocked", label: "Bloqueado" },
];

const toneByStatus = (status) => {
  const value = String(status || "").toLowerCase();
  if (["closed", "finalized"].includes(value)) return "success";
  if (["dispatched", "work_in_progress", "follow_up_pending"].includes(value)) return "warning";
  if (["sync_error", "blocked", "pending_validation"].includes(value)) return "danger";
  return "neutral";
};

const inputClass = "mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2";
const inputStyle = { borderColor: "var(--st-border)", color: "var(--st-text)", background: "var(--st-surface)" };

// Mismo criterio de urgencia que actionQueue.service.js (ACTIONABLE_EXTERNAL_
// STATUSES): sync_error/blocked necesitan intervencion ya, pending_validation
// es accionable pero no roto, el resto ya no requiere decision.
const computeExternalUrgency = (row) => {
  const status = String(row.internal_status || "").toLowerCase();
  if (row.sync_last_error || status === "sync_error" || status === "blocked") return "urgent";
  if (status === "pending_validation") return "normal";
  return "resolved";
};

const EXTERNAL_URGENCY_RANK = { urgent: 0, normal: 1, resolved: 2 };

const ExternalCasesWorkspace = () => {
  const { showToast } = useUI();
  const [rows, setRows] = useState([]);
  const [kpi, setKpi] = useState({
    total: 0,
    pending_validation: 0,
    in_progress: 0,
    completed: 0,
    sync_errors: 0,
    drift_cases: 0,
  });
  const [providerHealth, setProviderHealth] = useState([]);
  const [providerIdentities, setProviderIdentities] = useState([]);
  const [filters, setFilters] = useState({ provider: "", status: "", q: "" });
  const [actionableOnly, setActionableOnly] = useState(true);
  const [loading, setLoading] = useState(true);
  const [queueProcessing, setQueueProcessing] = useState(false);
  const [busyCaseId, setBusyCaseId] = useState(null);
  const [eventsByCase, setEventsByCase] = useState({});
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [section, setSection] = useState("casos");
  const [selectedCaseId, setSelectedCaseId] = useState(null);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [createDraft, setCreateDraft] = useState({
    provider: "goapp",
    client_name: "",
    area_name: "",
    laboratory_name: "",
    equipment_serial: "",
    alarm_code: "",
    incident_type: "",
    issue_description: "",
    photo_urls: "",
  });
  const [identityDraft, setIdentityDraft] = useState({
    provider: "navify",
    client_user_identifier: "",
    provider_user_identifier: "",
    credential_alias: "",
    area_name: "",
    laboratory_name: "",
    equipment_serial: "",
  });

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [cases, kpiData, health, identities] = await Promise.all([
        listExternalCasesWorkspace({
          provider: filters.provider || undefined,
          status: filters.status || undefined,
          q: filters.q || undefined,
          limit: 150,
        }),
        getExternalCasesWorkspaceKpi({ provider: filters.provider || undefined }),
        getExternalProvidersHealth(),
        listExternalProviderIdentities({ provider: filters.provider || undefined, limit: 100 }),
      ]);
      setRows(Array.isArray(cases) ? cases : []);
      setKpi(kpiData || {});
      setProviderHealth(Array.isArray(health) ? health : []);
      setProviderIdentities(Array.isArray(identities) ? identities : []);
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo cargar el workspace de casos externos", "error");
    } finally {
      setLoading(false);
    }
  }, [filters.provider, filters.q, filters.status, showToast]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const sortedRows = useMemo(
    () =>
      rows
        .map((row) => ({ ...row, urgency: computeExternalUrgency(row) }))
        .filter((row) => !actionableOnly || row.urgency !== "resolved")
        .sort((a, b) => {
          const rankDiff = EXTERNAL_URGENCY_RANK[a.urgency] - EXTERNAL_URGENCY_RANK[b.urgency];
          if (rankDiff !== 0) return rankDiff;
          return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
        }),
    [rows, actionableOnly],
  );

  const toggleEvents = async (caseId) => {
    if (eventsByCase[caseId]) {
      setEventsByCase((prev) => {
        const next = { ...prev };
        delete next[caseId];
        return next;
      });
      return;
    }
    setBusyCaseId(caseId);
    try {
      const events = await listExternalCaseEvents(caseId);
      setEventsByCase((prev) => ({ ...prev, [caseId]: events }));
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudieron cargar eventos", "error");
    } finally {
      setBusyCaseId(null);
    }
  };

  const handleRetry = async (caseId) => {
    setBusyCaseId(caseId);
    try {
      await retryExternalCaseSync(caseId, { reason: "Reintento manual desde workspace" });
      showToast("Reintento lanzado", "success");
      await loadWorkspace();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo reintentar sincronización", "error");
    } finally {
      setBusyCaseId(null);
    }
  };

  const handleReconcile = async (caseId) => {
    setBusyCaseId(caseId);
    try {
      await reconcileExternalCaseState(caseId, { comment: "Reconciliación manual desde workspace" });
      showToast("Reconciliación actualizada", "success");
      await loadWorkspace();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo reconciliar", "error");
    } finally {
      setBusyCaseId(null);
    }
  };

  // Reemplaza el window.prompt() que existia antes -- mismo problema de UX
  // que se encontro y corrigio en CorrectiveCaseWorkspace (Fase 3): un
  // dialogo nativo del navegador para una decision con consecuencia real
  // (resolver vs escalar a visita) no deja ver que se va a enviar antes de
  // confirmar. Se reusa CorrectiveActionForm (Fase 3): es un formulario
  // inline generico, no especifico de casos correctivos pese al nombre del
  // archivo.
  const [ceacDecisionTarget, setCeacDecisionTarget] = useState(null);

  const submitCeacDecision = async (payload) => {
    if (!ceacDecisionTarget) return;
    const { caseId, decision } = ceacDecisionTarget;
    setBusyCaseId(caseId);
    try {
      await postExternalCaseCeacDecision(caseId, { decision, notes: payload.notes });
      showToast("Decisión CEAC registrada", "success");
      setCeacDecisionTarget(null);
      await loadWorkspace();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo registrar decisión CEAC", "error");
    } finally {
      setBusyCaseId(null);
    }
  };

  const handleProcessQueue = async () => {
    setQueueProcessing(true);
    try {
      const summary = await processExternalCasesSyncQueue({ limit: 25 });
      showToast(`Cola procesada · reclamados: ${summary?.claimed || 0}, completados: ${summary?.completed || 0}`, "success");
      await loadWorkspace();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo procesar la cola", "error");
    } finally {
      setQueueProcessing(false);
    }
  };

  const handleCreateCase = async () => {
    const requiredFields = ["provider", "area_name", "equipment_serial", "alarm_code", "incident_type", "issue_description"];
    const missing = requiredFields.filter((field) => !String(createDraft[field] || "").trim());
    if (missing.length > 0) {
      showToast(`Completa campos obligatorios: ${missing.join(", ")}`, "warning");
      return;
    }
    setCreating(true);
    try {
      const photos = String(createDraft.photo_urls || "")
        .split(/\n|,/)
        .map((item) => item.trim())
        .filter(Boolean)
        .map((url) => ({ url }));
      await createExternalCase({
        provider: createDraft.provider,
        client_name: createDraft.client_name || null,
        area_name: createDraft.area_name,
        laboratory_name: createDraft.laboratory_name || null,
        equipment_serial: createDraft.equipment_serial,
        alarm_code: createDraft.alarm_code,
        incident_type: createDraft.incident_type,
        issue_description: createDraft.issue_description,
        photos,
      });
      showToast("Caso externo creado", "success");
      setCreateModalOpen(false);
      setCreateDraft({
        provider: "goapp",
        client_name: "",
        area_name: "",
        laboratory_name: "",
        equipment_serial: "",
        alarm_code: "",
        incident_type: "",
        issue_description: "",
        photo_urls: "",
      });
      await loadWorkspace();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo crear el caso externo", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleSaveIdentity = async () => {
    if (!identityDraft.provider || !identityDraft.client_user_identifier.trim()) {
      showToast("Proveedor y usuario cliente son obligatorios", "warning");
      return;
    }
    setSavingIdentity(true);
    try {
      await upsertExternalProviderIdentity(identityDraft);
      showToast("Asociación externa guardada", "success");
      setIdentityDraft({
        provider: identityDraft.provider,
        client_user_identifier: "",
        provider_user_identifier: "",
        credential_alias: "",
        area_name: "",
        laboratory_name: "",
        equipment_serial: "",
      });
      const identities = await listExternalProviderIdentities({ provider: filters.provider || undefined, limit: 100 });
      setProviderIdentities(Array.isArray(identities) ? identities : []);
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo guardar asociación", "error");
    } finally {
      setSavingIdentity(false);
    }
  };

  const selectedCase = sortedRows.find((row) => row.id === selectedCaseId) || rows.find((row) => row.id === selectedCaseId) || null;
  const openCase = (row) => {
    setSelectedCaseId(row.id);
    if (!eventsByCase[row.id]) toggleEvents(row.id);
  };
  const setDraft = (setter) => (key) => (event) => setter((prev) => ({ ...prev, [key]: event.target.value }));
  const setCreate = setDraft(setCreateDraft);
  const setIdentity = setDraft(setIdentityDraft);
  const metrics = [
    ["Casos", kpi.total || 0, "neutral"],
    ["Validación pendiente", kpi.pending_validation || 0, (kpi.pending_validation || 0) ? "warning" : "neutral"],
    ["En progreso", kpi.in_progress || 0, "info"],
    ["Errores de sync", kpi.sync_errors || 0, (kpi.sync_errors || 0) ? "danger" : "neutral"],
    ["Desalineados", kpi.drift_cases || 0, (kpi.drift_cases || 0) ? "warning" : "neutral"],
    ["Completados", kpi.completed || 0, "success"],
  ];
  const field = (label, value, onChange, props = {}) => (
    <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
      {label}
      {props.rows ? <textarea value={value} onChange={onChange} className={inputClass} style={inputStyle} {...props} /> : <input value={value} onChange={onChange} className={inputClass} style={inputStyle} {...props} />}
    </label>
  );

  return (
    <DashboardLayout includeWidgets={false}>
      <div className="st-scope space-y-5">
        <PageHero
          eyebrow="Servicio técnico · ST-01-04"
          title="Casos externos"
          description="Casos que llegan por Navify, Online Support, REXIS y GoApp: valida, sincroniza y decide desde CEAC si se resuelve en primer nivel o se escala a visita."
          illustration={<NetworkIllustration className="h-32 w-44" />}
          actions={
            <>
              <Button leftIcon={FiPlus} onClick={() => setCreateModalOpen(true)}>Nuevo caso</Button>
              <Button variant="secondary" leftIcon={FiShuffle} loading={queueProcessing} onClick={handleProcessQueue}>Procesar cola</Button>
              <button type="button" onClick={loadWorkspace} className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm" style={{ color: "var(--st-text-muted)" }}>
                <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} /> Actualizar
              </button>
            </>
          }
        >
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {metrics.map(([label, value, toneKey], i) => (
              <motion.div key={label} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="rounded-[var(--st-radius-md)] border px-3 py-2.5" style={{ borderColor: toneKey === "neutral" ? "var(--st-border)" : TONE_STYLE[toneKey].color, background: toneKey === "neutral" ? "var(--st-surface)" : TONE_STYLE[toneKey].soft }}>
                <p className="text-xl font-semibold leading-none" style={{ color: toneKey === "neutral" ? "var(--st-text)" : TONE_STYLE[toneKey].color }}>{value}</p>
                <p className="mt-1 text-[11px]" style={{ color: toneKey === "neutral" ? "var(--st-text-muted)" : TONE_STYLE[toneKey].color }}>{label}</p>
              </motion.div>
            ))}
          </div>
        </PageHero>

        <LayoutGroup id="external-tabs">
          <div className="inline-flex max-w-full overflow-x-auto rounded-full border p-1" style={{ borderColor: "var(--st-border)", background: "var(--st-surface)" }}>
            {[["casos", "Cola de casos", FiInbox], ["integraciones", "Integraciones", FiActivity], ["asociaciones", "Asociaciones", FiLink]].map(([key, label, Icon]) => (
              <button key={key} type="button" onClick={() => setSection(key)} className="relative inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold sm:px-4" style={{ color: section === key ? "#fff" : "var(--st-text-muted)" }}>
                {section === key ? <motion.span layoutId="external-tab" className="absolute inset-0 rounded-full" style={{ background: "var(--st-text)" }} /> : null}
                <Icon size={14} className="relative" />
                <span className="relative">{label}</span>
              </button>
            ))}
          </div>
        </LayoutGroup>

        {section === "casos" ? (
          <Panel>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {PROVIDER_OPTIONS.map((option) => (
                <FilterPill key={option.value || "all"} active={filters.provider === option.value} onClick={() => setFilters((prev) => ({ ...prev, provider: option.value }))}>
                  {option.value ? option.label : "Todos los proveedores"}
                </FilterPill>
              ))}
              <FilterPill tone="warning" active={actionableOnly} onClick={() => setActionableOnly((prev) => !prev)}>Solo accionables</FilterPill>
            </div>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <select value={filters.status} onChange={(event) => setFilters((prev) => ({ ...prev, status: event.target.value }))} className="rounded-full border px-3 py-1.5 text-sm outline-none" style={inputStyle}>
                {STATUS_OPTIONS.map((option) => <option key={option.value || "all"} value={option.value}>{option.label}</option>)}
              </select>
              <SearchField value={filters.q} onChange={(value) => setFilters((prev) => ({ ...prev, q: value }))} placeholder="Código, cliente, serie o referencia externa" />
            </div>
            {loading && !rows.length ? (
              <LoadingState label="Cargando casos externos…" />
            ) : sortedRows.length ? (
              <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                {sortedRows.map((row, i) => {
                  const tone = TONE_STYLE[row.urgency === "urgent" ? "danger" : row.urgency === "normal" ? "warning" : "success"];
                  return (
                    <motion.button
                      key={row.id}
                      type="button"
                      onClick={() => openCase(row)}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(i, 10) * 0.03 }}
                      whileHover={{ y: -2 }}
                      whileTap={{ scale: 0.985 }}
                      className="group flex items-start gap-3 rounded-[var(--st-radius-md)] border p-3 text-left"
                      style={{ borderColor: row.urgency === "urgent" ? "var(--st-danger)" : "var(--st-border)", background: "var(--st-surface)" }}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: tone.soft, color: tone.color }}><FiServer size={16} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--st-text-faint)" }}>{row.code || `EXT-${row.id}`} · {toStatusLabel(row.provider)}</span>
                        <span className="line-clamp-1 block text-sm font-semibold" style={{ color: "var(--st-text)" }}>{row.client_name || "Cliente no informado"}</span>
                        <span className="line-clamp-2 block text-xs" style={{ color: "var(--st-text-muted)" }}>{row.issue_description || "Sin descripción"}</span>
                      </span>
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase" style={{ background: TONE_STYLE[toneByStatus(row.internal_status)].soft, color: TONE_STYLE[toneByStatus(row.internal_status)].color }}>
                        {toStatusLabel(row.internal_status)}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                illustration={<ClearDayIllustration className="h-20 w-20" />}
                title={actionableOnly ? "Nada que requiera acción" : "No hay casos con estos filtros"}
                text={actionableOnly ? "Quita \"Solo accionables\" para ver también los casos resueltos." : "Cambia el proveedor, el estado o la búsqueda."}
              />
            )}
          </Panel>
        ) : section === "integraciones" ? (
          <Panel>
            <SectionHeader eyebrow="Proveedores" title="Salud de las integraciones" count={providerHealth.length} />
            <ExternalIntegrationHealthPanel providers={providerHealth} />
          </Panel>
        ) : (
          <Panel>
            <SectionHeader eyebrow="Usuarios autorizados" title="Asociaciones cliente–proveedor" count={providerIdentities.length} action={<Button size="sm" leftIcon={FiPlus} onClick={() => setIdentityOpen(true)}>Nueva asociación</Button>} />
            {providerIdentities.length ? (
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                {providerIdentities.map((identity, i) => (
                  <motion.div key={identity.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 9) * 0.03 }} className="rounded-[var(--st-radius-md)] border p-3 text-xs" style={{ borderColor: "var(--st-border)", color: "var(--st-text-muted)" }}>
                    <p className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: "var(--st-text)" }}><FiUser size={13} /> {identity.client_user_identifier}{identity.provider_user_identifier ? ` → ${identity.provider_user_identifier}` : ""}</p>
                    <p className="mt-1">{toStatusLabel(identity.provider)}{identity.credential_alias ? ` · ${identity.credential_alias}` : ""}</p>
                    <p>{[identity.area_name && `Área ${identity.area_name}`, identity.laboratory_name && `Lab ${identity.laboratory_name}`, identity.equipment_serial && `Serie ${identity.equipment_serial}`].filter(Boolean).join(" · ") || "Sin área ni equipo"}</p>
                  </motion.div>
                ))}
              </div>
            ) : (
              <EmptyState illustration={<ClearDayIllustration className="h-20 w-20" />} title="Sin asociaciones registradas" text="Vincula usuarios autorizados de cada proveedor con su área, laboratorio y equipo." />
            )}
          </Panel>
        )}

        {/* Detalle del caso */}
        <Modal open={Boolean(selectedCase)} onClose={() => !busyCaseId && setSelectedCaseId(null)} title={selectedCase ? `Caso ${selectedCase.code || `EXT-${selectedCase.id}`}` : "Caso externo"} maxWidth="max-w-3xl">
          {selectedCase ? (
            <div className="st-scope space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--st-text-faint)" }}>{toStatusLabel(selectedCase.provider)}</p>
                <h3 className="text-lg font-semibold" style={{ color: "var(--st-text)" }}>{selectedCase.client_name || "Cliente no informado"}</h3>
                <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                  <span className="rounded-full px-2 py-0.5 font-semibold" style={{ background: TONE_STYLE[toneByStatus(selectedCase.internal_status)].soft, color: TONE_STYLE[toneByStatus(selectedCase.internal_status)].color }}>Interno: {toStatusLabel(selectedCase.internal_status)}</span>
                  <span className="rounded-full px-2 py-0.5 font-semibold" style={{ background: "var(--st-surface-sunken)", color: "var(--st-text-muted)" }}>Externo: {toStatusLabel(selectedCase.external_status || "sin_estado")}</span>
                </div>
              </div>
              <p className="rounded-[var(--st-radius-md)] px-3 py-2.5 text-sm" style={{ background: "var(--st-surface-sunken)", color: "var(--st-text)" }}>{selectedCase.issue_description || "Sin descripción"}</p>
              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3" style={{ color: "var(--st-text-muted)" }}>
                {[["Área", selectedCase.area_name], ["Serie", selectedCase.equipment_serial], ["Ref. externa", selectedCase.provider_case_reference], ["Último sync", formatDateTimeEs(selectedCase.last_sync_at)], ["Intentos", selectedCase.sync_attempts || 0], ["Próximo reintento", formatDateTimeEs(selectedCase.next_sync_retry_at)]].map(([label, value]) => (
                  <div key={label} className="rounded-[var(--st-radius-md)] border px-3 py-2" style={{ borderColor: "var(--st-border)" }}>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--st-text-faint)" }}>{label}</p>
                    <p className="mt-0.5" style={{ color: "var(--st-text)" }}>{value || "N/D"}</p>
                  </div>
                ))}
              </div>
              {selectedCase.sync_last_error ? <p className="rounded-[var(--st-radius-md)] px-3 py-2 text-xs" style={{ background: "var(--st-danger-soft)", color: "var(--st-danger)" }}>Error de sincronización: {selectedCase.sync_last_error}</p> : null}
              {selectedCase.state_drift ? <p className="rounded-[var(--st-radius-md)] px-3 py-2 text-xs" style={{ background: "var(--st-warning-soft)", color: "var(--st-warning)" }}>Desalineado con el proveedor: {selectedCase.state_drift_detail?.reason || "revisa la reconciliación"}</p> : null}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" leftIcon={FiCheckCircle} disabled={busyCaseId === selectedCase.id} onClick={() => setCeacDecisionTarget({ caseId: selectedCase.id, decision: "resolve_first_level" })}>CEAC resuelve 1er nivel</Button>
                <Button size="sm" variant="secondary" leftIcon={FiSend} disabled={busyCaseId === selectedCase.id} onClick={() => setCeacDecisionTarget({ caseId: selectedCase.id, decision: "escalate_field_visit" })}>Escalar a visita</Button>
                <Button size="sm" variant="secondary" leftIcon={FiRepeat} loading={busyCaseId === selectedCase.id} onClick={() => handleRetry(selectedCase.id)}>Reintentar sync</Button>
                <Button size="sm" variant="secondary" leftIcon={FiActivity} loading={busyCaseId === selectedCase.id} onClick={() => handleReconcile(selectedCase.id)}>Reconciliar</Button>
              </div>
              <AnimatePresence>
                {ceacDecisionTarget?.caseId === selectedCase.id ? (
                  <motion.div key={ceacDecisionTarget.decision} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                    <CorrectiveActionForm
                      title={ceacDecisionTarget.decision === "resolve_first_level" ? "Detalle de la resolución CEAC" : "Motivo del escalamiento a visita"}
                      fields={[{ key: "notes", label: "Detalle (mínimo 6 caracteres)", type: "textarea", required: true, wide: true }]}
                      busy={busyCaseId === selectedCase.id}
                      onCancel={() => setCeacDecisionTarget(null)}
                      onSubmit={submitCeacDecision}
                    />
                  </motion.div>
                ) : null}
              </AnimatePresence>
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--st-text-faint)" }}><FiClock size={12} /> Eventos</p>
                {(eventsByCase[selectedCase.id] || []).length ? (
                  <ol className="relative space-y-3 border-l pl-4" style={{ borderColor: "var(--st-border)" }}>
                    {eventsByCase[selectedCase.id].map((event, i) => (
                      <motion.li key={event.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }} className="relative">
                        <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full" style={{ background: "var(--st-accent)" }} />
                        <p className="text-xs font-semibold" style={{ color: "var(--st-text)" }}>{toStatusLabel(event.event_type)} · {formatDateTimeEs(event.created_at)}</p>
                        <p className="text-xs" style={{ color: "var(--st-text-faint)" }}>
                          {event.actor_name || event.actor_email || "Sistema"}
                          {event.old_internal_status || event.new_internal_status ? ` · ${toStatusLabel(event.old_internal_status)} → ${toStatusLabel(event.new_internal_status)}` : ""}
                        </p>
                        {event.comment ? <p className="mt-0.5 text-xs" style={{ color: "var(--st-text-muted)" }}>{event.comment}</p> : null}
                      </motion.li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-xs" style={{ color: "var(--st-text-faint)" }}>{busyCaseId === selectedCase.id ? "Cargando eventos…" : "Sin eventos registrados."}</p>
                )}
              </div>
            </div>
          ) : null}
        </Modal>

        {/* Nuevo caso */}
        <Modal open={createModalOpen} onClose={() => !creating && setCreateModalOpen(false)} title="Nuevo caso externo" maxWidth="max-w-3xl">
          <div className="st-scope space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
                Proveedor *
                <select value={createDraft.provider} onChange={setCreate("provider")} className={inputClass} style={inputStyle}>
                  {PROVIDER_OPTIONS.filter((item) => item.value).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              {field("Cliente", createDraft.client_name, setCreate("client_name"))}
              {field("Área *", createDraft.area_name, setCreate("area_name"))}
              {field("Laboratorio", createDraft.laboratory_name, setCreate("laboratory_name"))}
              {field("Serie del equipo *", createDraft.equipment_serial, setCreate("equipment_serial"))}
              {field("Código de alarma *", createDraft.alarm_code, setCreate("alarm_code"))}
            </div>
            {field("Tipo de incidencia *", createDraft.incident_type, setCreate("incident_type"))}
            {field("Descripción del problema *", createDraft.issue_description, setCreate("issue_description"), { rows: 3 })}
            {field("Enlaces de fotos (separados por coma o salto de línea)", createDraft.photo_urls, setCreate("photo_urls"), { rows: 2 })}
            <Button leftIcon={FiPlus} loading={creating} className="w-full justify-center" onClick={handleCreateCase}>Crear caso</Button>
          </div>
        </Modal>

        {/* Nueva asociación */}
        <Modal open={identityOpen} onClose={() => !savingIdentity && setIdentityOpen(false)} title="Nueva asociación cliente–proveedor" maxWidth="max-w-2xl">
          <div className="st-scope space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
                Proveedor *
                <select value={identityDraft.provider} onChange={setIdentity("provider")} className={inputClass} style={inputStyle}>
                  {PROVIDER_OPTIONS.filter((item) => item.value).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              {field("Usuario del cliente *", identityDraft.client_user_identifier, setIdentity("client_user_identifier"))}
              {field("Usuario en el proveedor", identityDraft.provider_user_identifier, setIdentity("provider_user_identifier"))}
              {field("Alias de la credencial", identityDraft.credential_alias, setIdentity("credential_alias"))}
              {field("Área", identityDraft.area_name, setIdentity("area_name"))}
              {field("Laboratorio", identityDraft.laboratory_name, setIdentity("laboratory_name"))}
              {field("Serie del equipo", identityDraft.equipment_serial, setIdentity("equipment_serial"))}
            </div>
            <Button
              leftIcon={FiLink}
              loading={savingIdentity}
              className="w-full justify-center"
              onClick={async () => {
                const valid = identityDraft.provider && identityDraft.client_user_identifier.trim();
                await handleSaveIdentity();
                if (valid) setIdentityOpen(false);
              }}
            >
              Guardar asociación
            </Button>
          </div>
        </Modal>
      </div>
    </DashboardLayout>
  );
};

export default ExternalCasesWorkspace;
