import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { FiCalendar, FiCheckCircle, FiChevronDown, FiDownload, FiPlus, FiTool } from "react-icons/fi";
import { useApi } from "../../../core/hooks/useApi";
import { useUI } from "../../../core/ui/useUI";
import { useAuth } from "../../../core/auth/AuthContext";
import api from "../../../core/api";
import { getServicioActionQueue } from "../../../core/api/servicioApi";
import { normalizeRoles, isChiefTechnical as isChiefTechnicalRole } from "../../shared/purchases-workspace/purchaseRoleGroups";
import {
  getMantenimientos,
  createMantenimiento,
  approveMantenimiento,
  exportMantenimientoPDF,
  listPreventiveAnnualPlans,
  getPreventiveAnnualPlanDetail,
  createPreventiveAnnualPlan,
  publishPreventiveAnnualPlan,
  rebaselinePreventiveAnnualPlan,
  issueFst16,
  issueFst17,
  registerPreventiveOffer,
  decidePreventiveOffer,
  registerReprogrammingNotice,
  registerPreventiveCoordination,
  registerPreventiveWorkOrder,
  requestPreventiveKit,
  registerKitWarehouseExit,
  closePreventiveExecution,
  getPreventiveComplianceDashboard,
  getPreventiveCapacityDashboard,
  sendPreventiveMonthlyReport,
} from "../../../core/api/mantenimientosApi";
import FirmaDigital from "../components/FirmaDigital";
import CorrectiveCaseWorkspace from "../components/CorrectiveCaseWorkspace";
import PreventivePlanPanel from "../workspace/maintenance/PreventivePlanPanel";
import PreventiveItemsBoard from "../workspace/maintenance/PreventiveItemsBoard";
import ActivityModal, { activityFromQueue } from "../workspace/ActivityModal";
import { MaintenanceIllustration } from "../workspace/ServiceIllustrations";
import { ActivityCard, FilterPill, LoadingState, PageHero, Panel, SectionHeader } from "../workspace/WorkspaceUi";
import { queueMetaOf } from "../workspace/activityModel";
import { DashboardLayout } from "../../../core/ui/layouts/DashboardLayout";
import Button from "../../../core/ui/components/Button";
import Modal from "../../../core/ui/components/Modal";
import { formatDateOnlyEs, formatDateTimeEs, toStatusLabel } from "../../../core/utils/workflowUi";
import "../design/tokens.css";

const formatDate = (value, withTime = false) => {
  if (withTime) return formatDateTimeEs(value, "—");
  return formatDateOnlyEs(value, "—");
};

const normalizeEquipoId = (eq) => eq?.id ?? eq?.id_equipo ?? eq?.equipo_id ?? null;

const inputClass = "mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2";
const inputStyle = { borderColor: "var(--st-border)", color: "var(--st-text)", background: "var(--st-surface)" };

const TAB_PREVENTIVE = "preventive";
const TAB_CORRECTIVE = "corrective";

const Mantenimientos = ({ initialRows = null, onRefresh, initialTab = TAB_PREVENTIVE }) => {
  const { showToast, confirm } = useUI();
  const { user } = useAuth();
  // La cola de acciones de Inicio (actionQueue.service.js) enlaza aca con
  // ?tab=corrective -- antes esta pagina solo miraba el prop `initialTab`
  // (fijo por ruta) e ignoraba el query string, asi que ese deep-link
  // aterrizaba siempre en preventivo. Ahora el query string manda si viene.
  const [searchParams] = useSearchParams();
  const queryTab = searchParams.get("tab");
  const resolvedInitialTab =
    queryTab === TAB_CORRECTIVE || queryTab === TAB_PREVENTIVE
      ? queryTab
      : initialTab === TAB_CORRECTIVE
      ? TAB_CORRECTIVE
      : TAB_PREVENTIVE;
  const [tab, setTab] = useState(resolvedInitialTab);

  useEffect(() => {
    setTab(resolvedInitialTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab, queryTab]);

  const userRoles = useMemo(() => normalizeRoles(user), [user]);
  const isChiefTechnical = useMemo(() => isChiefTechnicalRole(userRoles), [userRoles]);
  const [decisionQueue, setDecisionQueue] = useState([]);
  const [decisionQueueLoading, setDecisionQueueLoading] = useState(true);
  const [queueSelected, setQueueSelected] = useState(null);
  const [legacyOpen, setLegacyOpen] = useState(false);

  const loadDecisionQueue = useCallback(async () => {
    setDecisionQueueLoading(true);
    try {
      const queue = await getServicioActionQueue({ scope: isChiefTechnical ? "team" : "mine" });
      const items = Array.isArray(queue?.items) ? queue.items : [];
      setDecisionQueue(items.filter((item) => item.type === "preventive_offer" || item.type === "corrective"));
    } catch (error) {
      console.warn("No se pudo cargar la cola de decisiones de mantenimientos", error?.message || error);
      setDecisionQueue([]);
    } finally {
      setDecisionQueueLoading(false);
    }
  }, [isChiefTechnical]);

  useEffect(() => {
    loadDecisionQueue();
  }, [loadDecisionQueue]);

  // ---------------------------------------------------------------------------
  // Legacy / correctivo rápido (compatibilidad)
  // ---------------------------------------------------------------------------
  const [open, setOpen] = useState(false);
  const [equipos, setEquipos] = useState([]);
  const [saving, setSaving] = useState(false);
  const [legacyFilter, setLegacyFilter] = useState("correctivo");
  const [form, setForm] = useState({
    id_equipo: "",
    tipo: "correctivo",
    responsable: "",
    fecha_programada: "",
    frecuencia: "6m",
    observaciones: "",
    evidencias: [],
  });

  const { data, loading, execute: fetchList, setData } = useApi(getMantenimientos, { errorMsg: "Error al cargar mantenimientos" });

  const loadLegacy = useCallback(async () => {
    await fetchList({ page: 1, pageSize: 200 });
  }, [fetchList]);

  const loadEquipos = useCallback(async () => {
    try {
      const { data: response } = await api.get("/servicio/equipos");
      const rows = Array.isArray(response?.rows)
        ? response.rows
        : Array.isArray(response?.result?.rows)
        ? response.result.rows
        : Array.isArray(response?.data)
        ? response.data
        : Array.isArray(response)
        ? response
        : [];
      setEquipos(rows);
    } catch (error) {
      console.warn("No se pudo cargar equipos", error?.message || error);
    }
  }, []);

  useEffect(() => {
    loadLegacy();
  }, [loadLegacy]);

  useEffect(() => {
    if (!Array.isArray(initialRows)) return;
    setData({ rows: initialRows });
  }, [initialRows, setData]);

  useEffect(() => {
    if (!open) return;
    loadEquipos();
  }, [open, loadEquipos]);

  const rows = useMemo(() => data?.rows || data?.result?.rows || data || [], [data]);
  const equipoIds = useMemo(
    () => new Set(equipos.map((eq) => Number(normalizeEquipoId(eq))).filter((n) => !Number.isNaN(n))),
    [equipos],
  );

  const filteredLegacyRows = useMemo(() => {
    const source = Array.isArray(rows) ? rows : [];
    if (legacyFilter === "all") return source;
    return source.filter((row) => {
      const tipo = String(row.tipo || "").toLowerCase();
      if (legacyFilter === "correctivo") return tipo.includes("corr");
      if (legacyFilter === "preventivo") return tipo.includes("prev");
      return true;
    });
  }, [rows, legacyFilter]);

  const sigRespRef = useRef(null);
  const sigRecRef = useRef(null);
  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleFiles = (event) => {
    const files = Array.from(event.target.files || []);
    setField("evidencias", files);
  };

  const submitLegacy = async (event) => {
    event?.preventDefault();
    setSaving(true);
    try {
      const idEquipoNumber = Number.parseInt(form.id_equipo, 10);
      if (Number.isNaN(idEquipoNumber) || !equipoIds.has(idEquipoNumber)) {
        showToast("Selecciona un equipo válido para el mantenimiento", "warning");
        setSaving(false);
        return;
      }
      const firma_responsable = sigRespRef.current?.getBase64() || "";
      const firma_receptor = sigRecRef.current?.getBase64() || "";

      const payload = new FormData();
      payload.append("id_equipo", idEquipoNumber);
      payload.append("tipo", "correctivo");
      payload.append("responsable", form.responsable || "");
      payload.append("observaciones", form.observaciones || "");
      payload.append("frecuencia", form.frecuencia || "6m");
      if (form.fecha_programada) payload.append("fecha_programada", form.fecha_programada);
      if (firma_responsable) payload.append("firma_responsable", firma_responsable);
      if (firma_receptor) payload.append("firma_receptor", firma_receptor);
      (form.evidencias || []).forEach((file) => payload.append("evidencias", file));

      const response = await createMantenimiento(payload);
      showToast(response?.message || "Mantenimiento correctivo registrado", "success");
      setOpen(false);
      setForm({ id_equipo: "", tipo: "correctivo", responsable: "", fecha_programada: "", frecuencia: "6m", observaciones: "", evidencias: [] });
      sigRespRef.current?.clear?.();
      sigRecRef.current?.clear?.();
      await loadLegacy();
      await onRefresh?.();
    } catch (error) {
      console.error(error);
      showToast(error?.response?.data?.error || "No se pudo crear el mantenimiento", "error");
    } finally {
      setSaving(false);
    }
  };

  const approve = async (row) => {
    const ok = await confirm(`¿Aprobar mantenimiento #${row.id}?`);
    if (!ok) return;
    try {
      await approveMantenimiento(row.id);
      showToast(`Mantenimiento #${row.id} aprobado`, "success");
      await loadLegacy();
      await onRefresh?.();
    } catch (error) {
      console.error(error);
      showToast("No se pudo aprobar", "error");
    }
  };

  const toPDF = async (row) => {
    try {
      const response = await exportMantenimientoPDF(row.id);
      const link = response?.pdf_link || response?.drive_link || response?.link;
      if (link) window.open(link, "_blank");
      else showToast("PDF generado sin enlace disponible", "info");
    } catch (error) {
      console.error(error);
      showToast("No se pudo exportar PDF", "error");
    }
  };

  // ---------------------------------------------------------------------------
  // Preventivo ST-01-02
  // ---------------------------------------------------------------------------
  const [preventiveBusy, setPreventiveBusy] = useState(false);
  const [plans, setPlans] = useState([]);
  const [activePlanId, setActivePlanId] = useState(null);
  const [activePlan, setActivePlan] = useState(null);
  const [compliance, setCompliance] = useState(null);
  const [capacity, setCapacity] = useState(null);

  const reloadPreventive = useCallback(
    async (requestedPlanId = null) => {
      setPreventiveBusy(true);
      try {
        const plansRows = await listPreventiveAnnualPlans({ limit: 200 });
        setPlans(plansRows);

        const fallbackPlanId =
          requestedPlanId ||
          activePlanId ||
          plansRows.find((plan) => String(plan.status || "").toLowerCase() === "active")?.id ||
          plansRows[0]?.id ||
          null;

        if (!fallbackPlanId) {
          setActivePlanId(null);
          setActivePlan(null);
          setCompliance(null);
          setCapacity(null);
          return;
        }

        setActivePlanId(fallbackPlanId);
        const [planDetail, complianceData, capacityData] = await Promise.all([
          getPreventiveAnnualPlanDetail(fallbackPlanId),
          getPreventiveComplianceDashboard({ annual_plan_id: fallbackPlanId }),
          getPreventiveCapacityDashboard({ annual_plan_id: fallbackPlanId }),
        ]);
        setActivePlan(planDetail);
        setCompliance(complianceData);
        setCapacity(capacityData);
      } catch (error) {
        console.error(error);
        showToast(error?.response?.data?.error || "No se pudo cargar el workspace preventivo", "error");
      } finally {
        setPreventiveBusy(false);
      }
    },
    [activePlanId, showToast],
  );

  useEffect(() => {
    reloadPreventive();
  }, [reloadPreventive]);

  const runPreventiveAction = async (fn, successMessage, fallbackError, refreshPlanId = null) => {
    setPreventiveBusy(true);
    try {
      await fn();
      if (successMessage) showToast(successMessage, "success");
      await reloadPreventive(refreshPlanId || activePlanId);
      await loadLegacy();
      await loadDecisionQueue();
      await onRefresh?.();
    } catch (error) {
      console.error(error);
      showToast(error?.response?.data?.error || fallbackError, "error");
    } finally {
      setPreventiveBusy(false);
    }
  };

  const preventiveActions = {
    onIssueFst17: (item) => runPreventiveAction(() => issueFst17(item.id, {}), "F.ST-17 emitido", "No se pudo emitir F.ST-17", activePlanId),
    onIssueOffer: (item, payload) => runPreventiveAction(() => registerPreventiveOffer(item.id, payload), "Oferta Anexo 4 registrada", "No se pudo registrar la oferta", activePlanId),
    onOfferDecision: (item, payload) => runPreventiveAction(() => decidePreventiveOffer(item.id, payload), "Decisión de oferta registrada", "No se pudo registrar la decisión de oferta", activePlanId),
    onReprogram: (item, payload) => runPreventiveAction(() => registerReprogrammingNotice(item.id, payload), "Reprogramación Anexo 5 registrada", "No se pudo registrar la reprogramación", activePlanId),
    onCoordinate: (item, payload) => runPreventiveAction(() => registerPreventiveCoordination(item.id, payload), "Coordinación registrada", "No se pudo registrar coordinación", activePlanId),
    onWorkOrder: (item, payload) => runPreventiveAction(() => registerPreventiveWorkOrder(item.id, payload), "WO preventiva registrada", "No se pudo registrar WO preventiva", activePlanId),
    onRequestKit: (item, payload) => runPreventiveAction(() => requestPreventiveKit(item.id, payload), "Solicitud de kit registrada", "No se pudo registrar solicitud de kit", activePlanId),
    onWarehouseExit: (item, payload) =>
      runPreventiveAction(() => registerKitWarehouseExit(payload.kit_id, { warehouse_exit_reference: payload.warehouse_exit_reference }), "Salida de bodega registrada", "No se pudo registrar salida de bodega", activePlanId),
    onCloseExecution: (item, payload) => runPreventiveAction(() => closePreventiveExecution(item.id, payload), "Cierre preventivo completado", "No se pudo cerrar el preventivo", activePlanId),
  };

  return (
    <DashboardLayout includeWidgets={false}>
      <div className="st-scope space-y-5">
        <PageHero
          eyebrow={isChiefTechnical ? "Servicio técnico · Mantenimientos" : "Servicio técnico · Mis mantenimientos"}
          title={tab === TAB_CORRECTIVE ? "Correctivos" : isChiefTechnical ? "Mantenimiento preventivo" : "Mis mantenimientos preventivos"}
          description={
            tab === TAB_CORRECTIVE
              ? "Cada caso, de la entrada por CEAC al cierre: diagnóstico, clasificación por especialidad, repuestos y F.ST-02."
              : isChiefTechnical
                ? "Plan anual ST-01-02: versiones del plan, cumplimiento por mes y el trabajo de cada equipo."
                : "Los equipos del plan vigente: orden de trabajo, kit, salida de bodega y cierre del Anexo 6."
          }
          illustration={<MaintenanceIllustration className="h-32 w-44" />}
        >
          <LayoutGroup id="maintenance-tabs">
            <div className="inline-flex rounded-full border p-1" style={{ borderColor: "var(--st-border)" }}>
              {[[TAB_PREVENTIVE, "Preventivo", FiCalendar], [TAB_CORRECTIVE, "Correctivos", FiTool]].map(([key, label, Icon]) => (
                <button key={key} type="button" onClick={() => setTab(key)} className="relative inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold" style={{ color: tab === key ? "#fff" : "var(--st-text-muted)" }}>
                  {tab === key ? <motion.span layoutId="maintenance-tab" className="absolute inset-0 rounded-full" style={{ background: "var(--st-text)" }} /> : null}
                  <Icon size={14} className="relative" />
                  <span className="relative">{label}</span>
                </button>
              ))}
            </div>
          </LayoutGroup>
        </PageHero>

        {decisionQueue.length || decisionQueueLoading ? (
          <Panel>
            <SectionHeader eyebrow={isChiefTechnical ? "Tu decisión" : "Por atender"} title={isChiefTechnical ? "Qué necesita tu decisión" : "Tus pendientes"} count={decisionQueue.length} />
            {decisionQueueLoading ? (
              <LoadingState label="Revisando pendientes…" />
            ) : (
              <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                {decisionQueue.map((item, i) => (
                  <ActivityCard
                    key={item.id}
                    meta={queueMetaOf(item)}
                    title={item.title}
                    subtitle={[item.client_name, item.meta].filter(Boolean).join(" · ")}
                    badge={item.primary_action}
                    urgent={item.urgency === "urgent"}
                    index={i}
                    onOpen={() => setQueueSelected(activityFromQueue(item))}
                  />
                ))}
              </div>
            )}
          </Panel>
        ) : null}

        {tab === TAB_PREVENTIVE ? (
          <>
            {isChiefTechnical ? (
              <PreventivePlanPanel
                plans={plans}
                activePlanId={activePlanId}
                compliance={compliance}
                capacity={capacity}
                busy={preventiveBusy}
                onSelectPlan={(plan) => reloadPreventive(plan?.id)}
                onCreatePlan={(payload) => runPreventiveAction(() => createPreventiveAnnualPlan(payload), "Plan anual preventivo generado", "No se pudo generar el plan preventivo", null)}
                onPublishPlan={(plan) => runPreventiveAction(() => publishPreventiveAnnualPlan(plan.id), `Plan ${plan.plan_year} v${plan.version} publicado`, "No se pudo publicar el plan", plan.id)}
                onRebaselinePlan={(plan) => runPreventiveAction(() => rebaselinePreventiveAnnualPlan(plan.id, { reason: "Cambio de base de equipos/frecuencia/condición contractual" }), "Nueva versión del plan creada", "No se pudo crear la nueva versión", null)}
                onIssueFst16={(plan) => runPreventiveAction(() => issueFst16(plan.id, {}), "F.ST-16 emitido", "No se pudo emitir F.ST-16", plan.id)}
                onSendMonthlyReport={(payload) => runPreventiveAction(() => sendPreventiveMonthlyReport(activePlanId, payload), "Reporte mensual enviado", "No se pudo enviar reporte mensual", activePlanId)}
              />
            ) : null}
            <PreventiveItemsBoard plan={activePlan} compliance={compliance} capacity={capacity} busy={preventiveBusy} lead={isChiefTechnical} actions={preventiveActions} />
          </>
        ) : (
          <>
            <Panel>
              <CorrectiveCaseWorkspace />
            </Panel>

            {/* Flujo heredado de registro rápido: se conserva plegado para compatibilidad. */}
            <Panel>
              <button type="button" onClick={() => setLegacyOpen((prev) => !prev)} className="flex w-full items-center justify-between gap-2 text-left">
                <span>
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--st-text-faint)" }}>Compatibilidad</span>
                  <span className="block text-base font-semibold" style={{ color: "var(--st-text)" }}>Registro rápido (flujo heredado)</span>
                </span>
                <motion.span animate={{ rotate: legacyOpen ? 180 : 0 }}><FiChevronDown style={{ color: "var(--st-text-muted)" }} /></motion.span>
              </button>
              <AnimatePresence initial={false}>
                {legacyOpen ? (
                  <motion.div key="legacy" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      {[["correctivo", "Correctivos"], ["preventivo", "Preventivos"], ["all", "Todos"]].map(([key, label]) => (
                        <FilterPill key={key} active={legacyFilter === key} onClick={() => setLegacyFilter(key)}>{label}</FilterPill>
                      ))}
                      <Button size="sm" leftIcon={FiPlus} onClick={() => setOpen(true)} className="ml-auto">Registrar correctivo</Button>
                    </div>
                    <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
                      {filteredLegacyRows.map((row) => (
                        <div key={row.id} className="flex items-center gap-3 rounded-[var(--st-radius-md)] border p-3" style={{ borderColor: "var(--st-border)" }}>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold" style={{ color: "var(--st-text)" }}>#{row.id} · {row.equipo_nombre || row.equipo || `Equipo ${row.id_equipo}`}</p>
                            <p className="truncate text-xs" style={{ color: "var(--st-text-muted)" }}>
                              {row.tipo} · {row.responsable || "Sin responsable"} · {formatDate(row.fecha_programada || row.fecha)}
                            </p>
                            <p className="text-[11px]" style={{ color: "var(--st-text-faint)" }}>
                              {row.next_maintenance_date ? `Próximo recordatorio: ${formatDate(row.next_maintenance_date)} (${toStatusLabel(row.next_maintenance_status || "pendiente")})` : "Sin recordatorio"} · {toStatusLabel(row.estado || row.status)}
                            </p>
                          </div>
                          {isChiefTechnical ? (
                            <Button size="sm" variant="secondary" onClick={() => approve(row)} aria-label={`Aprobar mantenimiento ${row.id}`}><FiCheckCircle /></Button>
                          ) : null}
                          <Button size="sm" variant="secondary" onClick={() => toPDF(row)} aria-label={`Exportar PDF mantenimiento ${row.id}`}><FiDownload /></Button>
                        </div>
                      ))}
                      {!loading && filteredLegacyRows.length === 0 ? <p className="text-sm" style={{ color: "var(--st-text-faint)" }}>No hay registros para este filtro.</p> : null}
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </Panel>
          </>
        )}

        <ActivityModal open={Boolean(queueSelected)} activity={queueSelected} onClose={() => setQueueSelected(null)} onDone={loadDecisionQueue} canAct />

        <Modal open={open} onClose={() => setOpen(false)} title="Registrar mantenimiento correctivo" maxWidth="max-w-3xl">
          <form onSubmit={submitLegacy} className="st-scope space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="text-sm" style={{ color: "var(--st-text-muted)" }}>
                Equipo
                <select value={form.id_equipo} onChange={(event) => setField("id_equipo", event.target.value)} className={inputClass} style={inputStyle} required>
                  <option value="">Selecciona un equipo…</option>
                  {equipos.map((eq) => {
                    const optionId = normalizeEquipoId(eq);
                    return optionId ? <option key={optionId} value={optionId}>{eq.nombre || eq.equipo || `Equipo ${optionId}`}</option> : null;
                  })}
                </select>
              </label>
              <label className="text-sm" style={{ color: "var(--st-text-muted)" }}>
                Responsable
                <input value={form.responsable} onChange={(event) => setField("responsable", event.target.value)} className={inputClass} style={inputStyle} required />
              </label>
              <label className="text-sm" style={{ color: "var(--st-text-muted)" }}>
                Fecha programada
                <input type="date" value={form.fecha_programada} onChange={(event) => setField("fecha_programada", event.target.value)} className={inputClass} style={inputStyle} required />
              </label>
              <label className="text-sm" style={{ color: "var(--st-text-muted)" }}>
                Recordatorio
                <select value={form.frecuencia} onChange={(event) => setField("frecuencia", event.target.value)} className={inputClass} style={inputStyle}>
                  <option value="6m">En 6 meses</option>
                  <option value="12m">En 1 año</option>
                </select>
              </label>
              <label className="text-sm md:col-span-2" style={{ color: "var(--st-text-muted)" }}>
                Observaciones
                <textarea rows={3} value={form.observaciones} onChange={(event) => setField("observaciones", event.target.value)} className={inputClass} style={inputStyle} />
              </label>
              <div>
                <p className="text-sm" style={{ color: "var(--st-text-muted)" }}>Firma del responsable</p>
                <div className="mt-1"><FirmaDigital ref={sigRespRef} /></div>
              </div>
              <div>
                <p className="text-sm" style={{ color: "var(--st-text-muted)" }}>Firma del receptor</p>
                <div className="mt-1"><FirmaDigital ref={sigRecRef} /></div>
              </div>
              <label className="text-sm md:col-span-2" style={{ color: "var(--st-text-muted)" }}>
                Evidencias
                <input type="file" accept="image/*,application/pdf" onChange={handleFiles} className="mt-1 block" multiple />
              </label>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" loading={saving}>Guardar correctivo</Button>
            </div>
          </form>
        </Modal>
      </div>
    </DashboardLayout>
  );
};

export default Mantenimientos;
