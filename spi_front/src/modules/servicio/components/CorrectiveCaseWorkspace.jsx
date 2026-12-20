import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  FiActivity,
  FiAlertTriangle,
  FiCalendar,
  FiCheckCircle,
  FiClipboard,
  FiClock,
  FiDroplet,
  FiFlag,
  FiLink,
  FiMessageSquare,
  FiPackage,
  FiPaperclip,
  FiPlus,
  FiRefreshCw,
  FiSend,
} from "react-icons/fi";
import { ServiceFormModal } from "../workspace/ServiceForms";
import Button from "../../../core/ui/components/Button";
import { useUI } from "../../../core/ui/useUI";
import { useAuth } from "../../../core/auth/AuthContext";
import {
  addCorrectiveCaseComment,
  createCorrectiveCase,
  getCorrectiveCaseDetail,
  getCorrectiveCaseTimeline,
  getCorrectiveCasesWorkspaceKpi,
  listCorrectiveCaseComments,
  listCorrectiveCasesWorkspace,
  runCorrectiveCaseAction,
} from "../../../core/api/servicioApi";
import CorrectiveCaseTimeline from "./CorrectiveCaseTimeline";
import PartQuotationPanel from "./PartQuotationPanel";
import CorrectiveActionForm from "./CorrectiveActionForm";
import CorrectiveCaseBoard, { caseStatusOf } from "./CorrectiveCaseBoard";
import Modal from "../../../core/ui/components/Modal";
import { EmptyState, FilterPill, LoadingState, SearchField } from "../workspace/WorkspaceUi";
import { ClearDayIllustration } from "../workspace/ServiceIllustrations";
import { TONE_STYLE } from "../workspace/activityModel";

const roleTokens = (user) =>
  Array.from(
    new Set(
      [user?.role, user?.scope, user?.role_name, ...(user?.roles || []), ...(user?.scopes || [])]
        .flat()
        .map((value) => String(value || "").trim().toLowerCase())
        .filter(Boolean),
    ),
  );

const isAny = (tokens, roles) => roles.some((role) => tokens.includes(role));

// Mismos grupos que CEAC_ROLES/DISPATCH_ROLES/TECH_SPECIALIST_ROLES en
// ceacDispatch.service.js (backend) -- antes este archivo tenia su propia
// lista sin los roles vigentes (ing_servicio/esp_app/jefe_servicio), lo que
// ocultaba silenciosamente todas las acciones a esos usuarios aunque el
// backend ya los autorizaba.
const CEAC_ROLE_TOKENS = ["ceac", "ti", "jefe_ti", "admin_ti", "servicio_tecnico", "jefe_tecnico", "jefe_servicio_tecnico", "jefe_servicio"];
const DISPATCH_ROLE_TOKENS = ["dispatcher", "jefe_tecnico", "jefe_servicio_tecnico", "jefe_servicio", "servicio_tecnico"];
const TECH_ROLE_TOKENS = ["servicio_tecnico", "tecnico", "ing_servicio", "esp_app", "jefe_tecnico", "jefe_servicio_tecnico", "jefe_servicio", "ingeniero", "especialista_aplicaciones"];
const COMMERCIAL_ROLE_TOKENS = ["comercial", "jefe_comercial", "backoffice_comercial", "acp_comercial"];

// T11 del plan de rework: clasificacion tecnica (hardware/aplicacion) visible
// desde que el caso entra a la cola. `ing_servicio` = hardware (clasificacion
// "ingenieria"), `esp_app` = aplicacion/software (clasificaciones
// "aplicaciones" y "software_lis") -- verificado contra ST-01-03 original.
const SPECIALTY_BY_ROLE = { ing_servicio: ["ingenieria"], esp_app: ["aplicaciones", "software_lis"] };
const mySpecialtyClassifications = (tokens) => {
  for (const [role, classifications] of Object.entries(SPECIALTY_BY_ROLE)) {
    if (tokens.includes(role)) return classifications;
  }
  return null;
};

const formatDate = (value) => {
  if (!value) return "N/D";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "N/D";
  return date.toLocaleString("es-EC");
};

const initialCreateForm = {
  problem_summary: "",
  problem_detail: "",
  client_name: "",
  equipment_name: "",
  equipment_serial: "",
  client_segment: "C",
  priority: "media",
  ceac_exception_authorized: false,
  ceac_exception_reason: "",
};

const inputClass = "rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2";
const inputStyle = { borderColor: "var(--st-border)", color: "var(--st-text)", background: "var(--st-surface)" };

const CorrectiveCaseWorkspace = () => {
  const { showToast } = useUI();
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [kpi, setKpi] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState({ status: "", q: "" });
  const [selectedId, setSelectedId] = useState(null);
  const [selectedCase, setSelectedCase] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [comments, setComments] = useState([]);
  const [newComment, setNewComment] = useState("");
  const [commentVisibility, setCommentVisibility] = useState("internal");
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(initialCreateForm);
  const [assignedToMeOnly, setAssignedToMeOnly] = useState(false);
  const [specialtyFilter, setSpecialtyFilter] = useState("mine");
  const [activeAction, setActiveAction] = useState(null);
  const [fst02Open, setFst02Open] = useState(false);
  // El caso se carga al seleccionarlo, pero el modal solo se abre cuando el usuario lo pide.
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailTab, setDetailTab] = useState("parts");
  const currentUserId = Number(user?.id) || null;

  const tokens = useMemo(() => roleTokens(user), [user]);
  const canCeac = useMemo(() => isAny(tokens, CEAC_ROLE_TOKENS), [tokens]);
  const canDispatcher = useMemo(() => isAny(tokens, DISPATCH_ROLE_TOKENS), [tokens]);
  const canTech = useMemo(() => isAny(tokens, TECH_ROLE_TOKENS), [tokens]);
  const canCommercial = useMemo(() => isAny(tokens, COMMERCIAL_ROLE_TOKENS), [tokens]);
  const mySpecialty = useMemo(() => mySpecialtyClassifications(tokens), [tokens]);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const params = { status: filters.status || undefined, q: filters.q || undefined };
      const [list, kpiData] = await Promise.all([listCorrectiveCasesWorkspace(params), getCorrectiveCasesWorkspaceKpi(params)]);
      setRows(Array.isArray(list) ? list : []);
      setKpi(kpiData || {});
      if (!selectedId && Array.isArray(list) && list.length > 0) setSelectedId(list[0].id);
      if (selectedId && !list.some((item) => Number(item.id) === Number(selectedId))) setSelectedId(list[0]?.id || null);
    } catch (error) {
      showToast(error?.response?.data?.error || "No se pudo cargar workspace correctivo", "error");
    } finally {
      setLoading(false);
    }
  }, [filters.q, filters.status, selectedId, showToast]);

  const visibleRows = useMemo(() => {
    let out = rows;
    if (mySpecialty && specialtyFilter === "mine") {
      out = out.filter((item) => !item.classification || mySpecialty.includes(item.classification));
    }
    if (assignedToMeOnly && currentUserId) {
      out = out.filter(
        (item) => Number(item.assigned_specialist_user_id) === currentUserId || Number(item.dispatcher_user_id) === currentUserId,
      );
    }
    return out;
  }, [rows, assignedToMeOnly, currentUserId, mySpecialty, specialtyFilter]);

  // Tablero por etapa (reemplaza la lista plana): el caso correctivo tiene
  // una etapa natural (sin clasificar -> especialidad -> cerrado) que la
  // lista+detalle lado a lado no comunicaba. Un tecnico viendo "mi
  // especialidad" solo necesita su columna + cerrados, no las 4 completas.
  const boardColumns = useMemo(() => {
    const open = (item) => String(item.status || "").toLowerCase() !== "closed";
    const closed = visibleRows.filter((item) => !open(item));
    if (mySpecialty && specialtyFilter === "mine") {
      return [
        {
          key: "mine",
          label: mySpecialty.includes("ingenieria") ? "Ingeniería" : "Aplicaciones / LIS",
          rows: visibleRows.filter(open),
        },
        { key: "closed", label: "Cerrados", rows: closed },
      ];
    }
    return [
      { key: "unclassified", label: "Por clasificar", rows: visibleRows.filter((item) => open(item) && !item.classification) },
      { key: "ingenieria", label: "Ingeniería", rows: visibleRows.filter((item) => open(item) && item.classification === "ingenieria") },
      { key: "aplicaciones", label: "Aplicaciones / LIS", rows: visibleRows.filter((item) => open(item) && ["aplicaciones", "software_lis"].includes(item.classification)) },
      { key: "closed", label: "Cerrados", rows: closed },
    ];
  }, [visibleRows, mySpecialty, specialtyFilter]);

  const loadCaseDetail = useCallback(
    async (caseId) => {
      if (!caseId) {
        setSelectedCase(null);
        setTimeline([]);
        setComments([]);
        return;
      }
      setBusy(true);
      try {
        const [detail, timelineRows, commentRows] = await Promise.all([
          getCorrectiveCaseDetail(caseId),
          getCorrectiveCaseTimeline(caseId),
          listCorrectiveCaseComments(caseId),
        ]);
        setSelectedCase(detail || null);
        setTimeline(Array.isArray(timelineRows) ? timelineRows : []);
        setComments(Array.isArray(commentRows) ? commentRows : []);
      } catch (error) {
        showToast(error?.response?.data?.error || "No se pudo cargar detalle del caso", "error");
      } finally {
        setBusy(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    loadCaseDetail(selectedId);
    setActiveAction(null);
  }, [loadCaseDetail, selectedId]);

  const executeAction = useCallback(
    async (action, payload = {}) => {
      if (!selectedId) return;
      setBusy(true);
      try {
        await runCorrectiveCaseAction(selectedId, { action, ...payload });
        await Promise.all([loadWorkspace(), loadCaseDetail(selectedId)]);
        showToast("Acción correctiva registrada", "success");
      } catch (error) {
        showToast(error?.response?.data?.error || "No se pudo ejecutar la acción", "error");
      } finally {
        setBusy(false);
      }
    },
    [loadCaseDetail, loadWorkspace, selectedId, showToast],
  );

  const handleCreateCase = async () => {
    if (!createForm.problem_summary.trim() || !createForm.problem_detail.trim()) {
      showToast("Completa el resumen y detalle del problema", "warning");
      return;
    }
    setBusy(true);
    try {
      const created = await createCorrectiveCase(createForm);
      setShowCreate(false);
      setCreateForm(initialCreateForm);
      await loadWorkspace();
      if (created?.id) {
        setSelectedId(created.id);
        await loadCaseDetail(created.id);
      }
      showToast("Caso correctivo creado en CEAC", "success");
    } catch (error) {
      showToast(error?.response?.data?.error || "No se pudo crear caso correctivo", "error");
    } finally {
      setBusy(false);
    }
  };

  const submitComment = async () => {
    if (!selectedId || !newComment.trim()) return;
    setBusy(true);
    try {
      await addCorrectiveCaseComment(selectedId, { message: newComment, visibility: commentVisibility });
      setNewComment("");
      const list = await listCorrectiveCaseComments(selectedId);
      setComments(Array.isArray(list) ? list : []);
      showToast("Comentario registrado", "success");
    } catch (error) {
      showToast(error?.response?.data?.error || "No se pudo registrar comentario", "error");
    } finally {
      setBusy(false);
    }
  };

  // Panel inline por accion (T3/calidad general): reemplaza la cadena de
  // window.prompt() que existia antes por accion -- ademas de la mala UX de
  // dialogos nativos apilados, no dejaba ver que se estaba por enviar antes
  // de confirmar ni distinguia campos opcionales de obligatorios.
  const ACTION_DEFS = {
    ceac_diagnosis: { title: "Diagnóstico CEAC", action: "ceac_diagnosis", fields: [{ key: "notes", label: "Notas de diagnóstico", type: "textarea", required: true, wide: true }] },
    resolve_remote: {
      title: "Cierre remoto CEAC",
      action: "resolve_remote",
      fields: [
        { key: "resolution_notes", label: "Notas de resolución", type: "textarea", required: true, wide: true },
        { key: "technical_basis", label: "Base técnica (manual/proveedor/referencia)", type: "text", required: true, wide: true },
      ],
    },
    escalate_dispatch: { title: "Escalar a dispatcher", action: "escalate_dispatch", fields: [{ key: "reason", label: "Motivo de escalamiento", type: "textarea", required: true, wide: true }] },
    classify_aplicaciones: {
      title: "Clasificar: aplicaciones",
      action: "classify_case",
      staticValues: { classification: "aplicaciones" },
      fields: [
        { key: "assigned_specialist_user_id", label: "ID de especialista asignado", type: "number", placeholder: "Opcional" },
        { key: "assigned_specialist_role", label: "Rol del asignado", type: "text", placeholder: "esp_app" },
      ],
    },
    classify_ingenieria: {
      title: "Clasificar: ingeniería",
      action: "classify_case",
      staticValues: { classification: "ingenieria" },
      fields: [
        { key: "assigned_specialist_user_id", label: "ID de especialista asignado", type: "number", placeholder: "Opcional" },
        { key: "assigned_specialist_role", label: "Rol del asignado", type: "text", placeholder: "ing_servicio" },
      ],
    },
    classify_software_lis: {
      title: "Clasificar: software/LIS",
      action: "classify_case",
      staticValues: { classification: "software_lis" },
      fields: [
        { key: "provider_name", label: "Proveedor / ingeniero de proveedor", type: "text", required: true, wide: true },
        { key: "provider_case_reference", label: "Referencia de caso proveedor", type: "text", wide: true },
        { key: "assigned_specialist_user_id", label: "ID de especialista asignado", type: "number", placeholder: "Opcional" },
        { key: "assigned_specialist_role", label: "Rol del asignado", type: "text" },
      ],
    },
    milestone_qualify: { title: "Milestone: qualify", action: "register_dispatch_milestone", staticValues: { milestone: "qualify" }, fields: [{ key: "notes", label: "Notas", type: "textarea", wide: true }] },
    milestone_attend: { title: "Milestone: attend", action: "register_dispatch_milestone", staticValues: { milestone: "attend" }, fields: [{ key: "notes", label: "Notas", type: "textarea", wide: true }] },
    milestone_dispatch: {
      title: "Milestone: dispatch",
      action: "register_dispatch_milestone",
      staticValues: { milestone: "dispatch" },
      fields: [
        { key: "scheduled_visit_at", label: "Fecha y hora de visita", type: "datetime", required: true },
        { key: "notes", label: "Notas", type: "textarea", wide: true },
      ],
    },
    schedule_revisit: {
      title: "Programar revisita",
      action: "schedule_revisit",
      fields: [
        { key: "scheduled_visit_at", label: "Fecha/hora nueva visita", type: "datetime", required: true },
        { key: "work_order_number", label: "WO (opcional)", type: "text" },
      ],
    },
    close_case: {
      title: "Cerrar caso",
      action: "close_case",
      fields: [
        { key: "close_reason", label: "Causal de cierre", type: "textarea", required: true, wide: true },
        { key: "result_summary", label: "Resumen de resultado final", type: "textarea", required: true, wide: true },
      ],
    },
    link_disinfection_fst02: { title: "Vincular F.ST-02", action: "link_disinfection_fst02", fields: [{ key: "fst02_file_id", label: "ID archivo F.ST-02 (vacío = buscar último)", type: "text", wide: true }] },
    add_evidence: {
      title: "Agregar evidencia",
      action: "add_evidence",
      fields: [
        { key: "evidence_ref", label: "URL o referencia de evidencia", type: "text", required: true, wide: true },
        { key: "note", label: "Nota (opcional)", type: "textarea", wide: true },
      ],
    },
  };

  const submitActiveAction = async (payload) => {
    if (!activeAction) return;
    await executeAction(activeAction.action, payload);
    setActiveAction(null);
  };

  const openCase = (id) => {
    setSelectedId(id);
    setDetailOpen(true);
  };
  const selectedStatus = selectedCase ? caseStatusOf(selectedCase.status) : null;
  const selectedTone = selectedStatus ? TONE_STYLE[selectedStatus.tone] : null;
  const slaOverdue = (kpi.response_overdue || 0) + (kpi.resolution_overdue || 0);
  const setCreate = (key) => (event) => setCreateForm((prev) => ({ ...prev, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const actionGroups = [
    canCeac && { label: "CEAC", items: [["ceac_diagnosis", "Diagnóstico", FiClipboard], ["resolve_remote", "Cierre remoto", FiCheckCircle], ["escalate_dispatch", "Escalar a dispatcher", FiSend]] },
    canDispatcher && {
      label: "Dispatcher",
      items: [
        ["classify_ingenieria", "Clasificar: ingeniería", FiActivity],
        ["classify_aplicaciones", "Clasificar: aplicaciones", FiActivity],
        ["classify_software_lis", "Clasificar: software/LIS", FiActivity],
        ["milestone_qualify", "Hito: calificar", FiFlag],
        ["milestone_dispatch", "Hito: despachar visita", FiFlag],
        ["milestone_attend", "Hito: atender", FiFlag],
        ["schedule_revisit", "Programar revisita", FiCalendar],
      ],
    },
    canTech && { label: "Técnico", items: [["fst02", "Abrir F.ST-02", FiDroplet], ["link_disinfection_fst02", "Vincular F.ST-02", FiLink], ["close_case", "Cerrar caso", FiCheckCircle]] },
    { label: "Todos", items: [["add_evidence", "Agregar evidencia", FiPaperclip]] },
  ].filter(Boolean);

  return (
    <div className="st-scope space-y-4">
      {/* Indicadores y alta */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            ["Casos", kpi.total || 0, "neutral"],
            ["Cola CEAC", kpi.ceac_queue || 0, "info"],
            ["Dispatcher", kpi.dispatch_queue || 0, "accent"],
            ["Repuestos pendientes", kpi.spare_parts_pending || 0, (kpi.spare_parts_pending || 0) ? "warning" : "neutral"],
            ["SLA vencidos", slaOverdue, slaOverdue ? "danger" : "neutral"],
          ].map(([label, value, toneKey], i) => (
            <motion.div key={label} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="rounded-[var(--st-radius-md)] border px-3 py-2.5" style={{ borderColor: toneKey === "neutral" ? "var(--st-border)" : TONE_STYLE[toneKey].color, background: toneKey === "neutral" ? "var(--st-surface)" : TONE_STYLE[toneKey].soft }}>
              <p className="text-xl font-semibold leading-none" style={{ color: toneKey === "neutral" ? "var(--st-text)" : TONE_STYLE[toneKey].color }}>{value}</p>
              <p className="mt-1 text-[11px]" style={{ color: toneKey === "neutral" ? "var(--st-text-muted)" : TONE_STYLE[toneKey].color }}>{label}</p>
            </motion.div>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={loadWorkspace} aria-label="Actualizar" className="rounded-full p-2 hover:bg-[var(--st-surface-sunken)]">
            <FiRefreshCw size={15} className={loading ? "animate-spin" : ""} style={{ color: "var(--st-text-muted)" }} />
          </button>
          <Button leftIcon={FiPlus} onClick={() => setShowCreate(true)}>Nuevo caso</Button>
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2">
        <FilterPill active={!filters.status} onClick={() => setFilters((prev) => ({ ...prev, status: "" }))}>Todos los estados</FilterPill>
        {["ceac_received", "ceac_diagnosis", "escalated_dispatch", "visit_scheduled", "parts_pending_quote", "pending_disinfection", "closed"].map((key) => (
          <FilterPill key={key} tone={caseStatusOf(key).tone === "neutral" ? "accent" : caseStatusOf(key).tone} active={filters.status === key} onClick={() => setFilters((prev) => ({ ...prev, status: key }))}>
            {caseStatusOf(key).label}
          </FilterPill>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchField value={filters.q} onChange={(value) => setFilters((prev) => ({ ...prev, q: value }))} placeholder="Caso, cliente o equipo" />
        {mySpecialty ? (
          <>
            <FilterPill active={specialtyFilter === "mine"} onClick={() => setSpecialtyFilter("mine")}>Mi especialidad</FilterPill>
            <FilterPill active={specialtyFilter === "all"} onClick={() => setSpecialtyFilter("all")}>Todas las especialidades</FilterPill>
          </>
        ) : null}
        <FilterPill tone="success" active={assignedToMeOnly} onClick={() => setAssignedToMeOnly((prev) => !prev)}>Solo míos</FilterPill>
      </div>

      {loading && !rows.length ? (
        <LoadingState label="Cargando casos correctivos…" />
      ) : visibleRows.length ? (
        <CorrectiveCaseBoard columns={boardColumns} selectedId={detailOpen ? selectedId : null} onSelect={openCase} currentUserId={currentUserId} />
      ) : (
        <EmptyState illustration={<ClearDayIllustration className="h-20 w-20" />} title="No hay casos con estos filtros" text="Cambia el estado o la búsqueda, o registra un caso nuevo." />
      )}

      {/* Detalle del caso */}
      <Modal open={detailOpen && Boolean(selectedCase)} onClose={() => !busy && setDetailOpen(false)} title={selectedCase ? `Caso ${selectedCase.code}` : "Caso correctivo"} maxWidth="max-w-5xl">
        {selectedCase ? (
          <div className="st-scope space-y-4">
            <div className="flex items-start gap-4">
              <motion.span initial={{ scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 300, damping: 16 }} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={{ background: selectedTone.soft, color: selectedTone.color }}>
                <FiAlertTriangle size={22} />
              </motion.span>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold leading-snug" style={{ color: "var(--st-text)" }}>{selectedCase.problem_summary}</h3>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded-full px-2 py-0.5 font-semibold" style={{ background: selectedTone.soft, color: selectedTone.color }}>{selectedStatus.label}</span>
                  <span className="rounded-full px-2 py-0.5 font-semibold" style={{ background: "var(--st-surface-sunken)", color: "var(--st-text-muted)" }}>Prioridad {selectedCase.priority}</span>
                  {selectedCase.sla_response_breached || selectedCase.sla_resolution_breached ? (
                    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold" style={{ background: "var(--st-danger-soft)", color: "var(--st-danger)" }}><FiAlertTriangle size={11} /> SLA vencido</span>
                  ) : null}
                </div>
              </div>
            </div>
            <p className="rounded-[var(--st-radius-md)] px-3 py-2.5 text-sm" style={{ background: "var(--st-surface-sunken)", color: "var(--st-text)" }}>{selectedCase.problem_detail}</p>
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3" style={{ color: "var(--st-text-muted)" }}>
              <div className="rounded-[var(--st-radius-md)] border p-3" style={{ borderColor: "var(--st-border)" }}>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--st-text-faint)" }}>Cliente y equipo</p>
                <p>{selectedCase.client_name || "Sin cliente"}</p>
                <p>{selectedCase.equipment_name || "Sin equipo"} · Serie {selectedCase.equipment_serial || "N/D"}</p>
                <p>Solicitó: {selectedCase.requester_name || selectedCase.requester_email || "N/D"} · {formatDate(selectedCase.created_at)}</p>
              </div>
              <div className="rounded-[var(--st-radius-md)] border p-3" style={{ borderColor: "var(--st-border)" }}>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--st-text-faint)" }}>Asignación técnica</p>
                <p>Clasificación: {selectedCase.classification || "Pendiente"}</p>
                <p>Especialista: {selectedCase.assigned_specialist_name || "Sin asignar"}</p>
                <p>Dispatcher: {selectedCase.dispatcher_name || "Sin asignar"}</p>
              </div>
              <div className="rounded-[var(--st-radius-md)] border p-3" style={{ borderColor: "var(--st-border)" }}>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--st-text-faint)" }}>Cierre y trazabilidad</p>
                <p>WO: {selectedCase.work_order_number || "N/D"}</p>
                <p>Requiere F.ST-02: {selectedCase.requires_disinfection ? "Sí" : "No"}</p>
                <p>F.ST-02: {selectedCase.disinfection_document_file_id ? "Vinculado" : "No vinculado"}</p>
              </div>
            </div>

            <div className="space-y-2">
              {actionGroups.map((group) => (
                <div key={group.label} className="flex flex-wrap items-center gap-2">
                  <span className="w-20 shrink-0 text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--st-text-faint)" }}>{group.label}</span>
                  {group.items.map(([key, label, Icon]) => (
                    <Button
                      key={key}
                      size="sm"
                      variant={activeAction === ACTION_DEFS[key] ? "primary" : "secondary"}
                      leftIcon={Icon}
                      disabled={busy}
                      onClick={() => (key === "fst02" ? setFst02Open(true) : setActiveAction(ACTION_DEFS[key]))}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              ))}
            </div>
            <AnimatePresence>
              {activeAction ? (
                <motion.div key={activeAction.action + activeAction.title} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                  <CorrectiveActionForm title={activeAction.title} fields={activeAction.fields} staticValues={activeAction.staticValues} busy={busy} onCancel={() => setActiveAction(null)} onSubmit={submitActiveAction} />
                </motion.div>
              ) : null}
            </AnimatePresence>

            <div className="flex gap-1 overflow-x-auto border-b" style={{ borderColor: "var(--st-border)" }}>
              {[["parts", "Repuestos", FiPackage], ["timeline", "Historial", FiClock], ["comments", `Comentarios (${comments.length})`, FiMessageSquare]].map(([key, label, Icon]) => (
                <button key={key} type="button" onClick={() => setDetailTab(key)} className="relative inline-flex shrink-0 items-center gap-1.5 px-3 py-2 text-sm font-semibold" style={{ color: detailTab === key ? "var(--st-accent)" : "var(--st-text-muted)" }}>
                  <Icon size={14} /> {label}
                  {detailTab === key ? <motion.span layoutId="case-tab" className="absolute inset-x-0 -bottom-px h-0.5" style={{ background: "var(--st-accent)" }} /> : null}
                </button>
              ))}
            </div>
            {detailTab === "parts" ? (
              <PartQuotationPanel caseItem={selectedCase} busy={busy} onAction={executeAction} canRegisterParts={canTech || canDispatcher} canRequestQuote={canTech || canDispatcher} canIssueQuote={canCommercial} canDecideQuote={canCommercial || canCeac} canMarkInstalled={canTech} />
            ) : detailTab === "timeline" ? (
              <CorrectiveCaseTimeline rows={timeline} loading={busy} onRefresh={() => loadCaseDetail(selectedId)} />
            ) : (
              <div className="space-y-3">
                {comments.length ? (
                  comments.map((comment) => (
                    <div key={comment.id} className="rounded-[var(--st-radius-md)] border px-3 py-2" style={{ borderColor: "var(--st-border)" }}>
                      <p className="text-sm" style={{ color: "var(--st-text)" }}>{comment.message}</p>
                      <p className="mt-1 text-[11px]" style={{ color: "var(--st-text-faint)" }}>
                        {comment.visibility === "public" ? "Público" : "Interno"} · {comment.author_name || comment.author_email || "N/D"} · {formatDate(comment.created_at)}
                      </p>
                    </div>
                  ))
                ) : (
                  <p className="text-sm" style={{ color: "var(--st-text-faint)" }}>Sin comentarios todavía.</p>
                )}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto]">
                  <textarea rows={2} value={newComment} onChange={(event) => setNewComment(event.target.value)} className={inputClass} style={inputStyle} placeholder="Comentario para la trazabilidad del caso" />
                  <select value={commentVisibility} onChange={(event) => setCommentVisibility(event.target.value)} className={inputClass} style={inputStyle}>
                    <option value="internal">Interno</option>
                    <option value="public">Público</option>
                  </select>
                  <Button size="sm" leftIcon={FiSend} loading={busy} onClick={submitComment}>Enviar</Button>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* F.ST-02 enlazado al caso */}
      <ServiceFormModal formKey="desinfeccion" open={fst02Open && Boolean(selectedCase)} onClose={() => setFst02Open(false)} workflowContext={selectedCase ? { source_type: "corrective_case", source_id: String(selectedCase.id) } : null} prefill={selectedCase ? { equipment_name: selectedCase.equipment_name || "", equipment_serial: selectedCase.equipment_serial || "" } : null} />

      {/* Alta de caso */}
      <Modal open={showCreate} onClose={() => !busy && setShowCreate(false)} title="Nuevo caso correctivo" maxWidth="max-w-2xl">
        <div className="st-scope space-y-3">
          <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
            Resumen del problema
            <input value={createForm.problem_summary} onChange={setCreate("problem_summary")} className={`mt-1 w-full ${inputClass}`} style={inputStyle} placeholder="Ej. El analizador no enciende" />
          </label>
          <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
            Detalle técnico
            <textarea rows={3} value={createForm.problem_detail} onChange={setCreate("problem_detail")} className={`mt-1 w-full ${inputClass}`} style={inputStyle} />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[["client_name", "Cliente"], ["equipment_name", "Equipo"], ["equipment_serial", "Serie"]].map(([key, label]) => (
              <label key={key} className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
                {label}
                <input value={createForm[key]} onChange={setCreate(key)} className={`mt-1 w-full ${inputClass}`} style={inputStyle} />
              </label>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
              Segmento del cliente
              <select value={createForm.client_segment} onChange={setCreate("client_segment")} className={`mt-1 w-full ${inputClass}`} style={inputStyle}>
                <option value="A">Segmento A</option>
                <option value="B">Segmento B</option>
                <option value="C">Segmento C</option>
              </select>
            </label>
            <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
              Prioridad
              <select value={createForm.priority} onChange={setCreate("priority")} className={`mt-1 w-full ${inputClass}`} style={inputStyle}>
                <option value="critica">Crítica</option>
                <option value="alta">Alta</option>
                <option value="media">Media</option>
                <option value="baja">Baja</option>
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs" style={{ color: "var(--st-text-muted)" }}>
            <input type="checkbox" checked={createForm.ceac_exception_authorized} onChange={setCreate("ceac_exception_authorized")} />
            Excepción formal: el caso no ingresa por CEAC
          </label>
          {createForm.ceac_exception_authorized ? (
            <textarea rows={2} value={createForm.ceac_exception_reason} onChange={setCreate("ceac_exception_reason")} className={`w-full ${inputClass}`} style={inputStyle} placeholder="Justificación de la excepción CEAC" />
          ) : null}
          <Button leftIcon={FiPlus} loading={busy} className="w-full justify-center" onClick={handleCreateCase}>Crear caso</Button>
        </div>
      </Modal>
    </div>
  );
};

export default CorrectiveCaseWorkspace;
