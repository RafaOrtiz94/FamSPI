import React, { useCallback, useEffect, useMemo, useState } from "react";
import { DndContext, PointerSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import {
  FiAlertTriangle,
  FiBarChart2,
  FiCheckCircle,
  FiClock,
  FiInbox,
  FiLayers,
  FiLifeBuoy,
  FiLink,
  FiMessageSquare,
  FiRefreshCw,
  FiSearch,
  FiX,
  FiZap,
} from "react-icons/fi";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  addSupportTicketComment,
  assignSupportTicketToMe,
  getSupportTicketEvidenceFile,
  listSupportTicketComments,
  listSupportTicketEvents,
  listSupportTicketsWorkspace,
  listSupportTicketWorkspaceKpiDefinitions,
  getSupportTicketsWorkspaceKpi,
  updateSupportTicketStatus,
  setSupportTicketDueDate,
  postSupportTicketProgress,
} from "../../../core/api/supportTicketsApi";
import { useAuth } from "../../../core/auth/AuthContext";
import { useUI } from "../../../core/ui/UIContext";
import { WORKSPACE_PAGE_CLASS } from "../../../core/ui/workspaceLayout";
import { formatDurationMinutes } from "../../../core/utils/workflowUi";
import { EmptyIllustrated, HeroButton, KpiTile, PageHero, SectionCard } from "../../../core/ui/components/PageKit";
import { TicketInspector, TicketKanbanBoard, TicketMetric, TicketStatusChangeModal } from "../design";

const STATUS_OPTIONS = [
  { value: "abierto", label: "Abierto" },
  { value: "triage", label: "Triage" },
  { value: "en_progreso", label: "En progreso" },
  { value: "en_espera", label: "En espera" },
  { value: "resuelto", label: "Terminado" },
  { value: "cerrado", label: "Cerrado" },
  { value: "reabierto", label: "Reabierto" },
];

const ALLOWED_STATUS_TRANSITIONS = {
  abierto: new Set(["triage", "en_progreso", "en_espera", "resuelto", "cerrado"]),
  triage: new Set(["en_progreso", "en_espera", "resuelto", "cerrado"]),
  en_progreso: new Set(["en_espera", "resuelto", "cerrado"]),
  en_espera: new Set(["triage", "en_progreso", "resuelto", "cerrado"]),
  resuelto: new Set(["cerrado", "reabierto"]),
  cerrado: new Set(["reabierto"]),
  reabierto: new Set(["triage", "en_progreso", "en_espera", "resuelto", "cerrado"]),
};

const TYPE_OPTIONS = [
  { value: "", label: "Todos los tipos" },
  { value: "fallo", label: "Fallos" },
  { value: "implementacion", label: "Implementaciones" },
  { value: "requerimiento", label: "Requerimientos" },
  { value: "problema", label: "Problemas" },
];

const PRIORITY_OPTIONS = [
  { value: "", label: "Todas las prioridades" },
  { value: "critica", label: "Critica" },
  { value: "alta", label: "Alta" },
  { value: "media", label: "Media" },
  { value: "baja", label: "Baja" },
];

const EMPTY_KPI = {
  total: 0,
  abiertos: 0,
  triage: 0,
  en_progreso: 0,
  en_espera: 0,
  terminados: 0,
  response_overdue: 0,
  resolution_overdue: 0,
  avg_cycle_minutes: null,
};

const isJefeTi = (user) => ["jefe_ti", "jefe_de_ti"].includes(String(user?.role || "").trim().toLowerCase());

// Filtro compacto tipo "chip" (estilo Linear/GitHub Issues): un select nativo
// con apariencia de pastilla, que se resalta con el color de accion solo
// cuando tiene un valor activo. Reemplaza la grilla de 5 campos con label
// encima que se sentia pesada -- el estado ya no es un filtro aparte, lo
// comunican las columnas del tablero.
function ChipSelect({ value, onChange, options, "aria-label": ariaLabel }) {
  const isActive = Boolean(value);
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={ariaLabel}
      className={`min-h-[40px] rounded-full border px-3 py-1.5 text-xs font-semibold sm:min-h-[36px] outline-none transition focus:ring-2 focus:ring-blue-100 ${
        isActive ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
      }`}
    >
      {options.map((option) => (
        <option key={option.value || "all"} value={option.value}>{option.label}</option>
      ))}
    </select>
  );
}

const TicketsWorkspace = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useUI();
  const [searchParams, setSearchParams] = useSearchParams();

  const [tickets, setTickets] = useState([]);
  const [kpi, setKpi] = useState(EMPTY_KPI);
  const [kpiDefinitions, setKpiDefinitions] = useState([]);
  const [eventsByTicket, setEventsByTicket] = useState({});
  const [commentsByTicket, setCommentsByTicket] = useState({});
  const [commentDrafts, setCommentDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [inspectorTab, setInspectorTab] = useState("detalle");
  const [evidencePreviewUrls, setEvidencePreviewUrls] = useState({});
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [evidenceError, setEvidenceError] = useState("");
  const [pendingStatusChange, setPendingStatusChange] = useState(null);

  const filters = useMemo(() => ({
    ticket_type: searchParams.get("ticket_type") || "",
    priority: searchParams.get("priority") || "",
    assigned_ti_user_id: searchParams.get("assigned_ti_user_id") || "",
    q: searchParams.get("q") || "",
  }), [searchParams]);

  const hasActiveFilters = Boolean(filters.ticket_type || filters.priority || filters.assigned_ti_user_id || filters.q);

  const selectedTicketId = searchParams.get("ticketId") ? Number(searchParams.get("ticketId")) : null;

  const updateSearchParams = useCallback((patch) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      Object.entries(patch).forEach(([key, value]) => {
        if (value === null || value === undefined || value === "") next.delete(key);
        else next.set(key, String(value));
      });
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const remoteFilters = useMemo(() => ({
    ticket_type: filters.ticket_type || undefined,
    priority: filters.priority || undefined,
    assigned_ti_user_id: filters.assigned_ti_user_id || undefined,
    q: filters.q || undefined,
  }), [filters]);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [data, kpiData] = await Promise.all([
        listSupportTicketsWorkspace(remoteFilters),
        getSupportTicketsWorkspaceKpi(remoteFilters),
      ]);
      setTickets(Array.isArray(data) ? data : []);
      setKpi(kpiData || EMPTY_KPI);
    } catch (error) {
      setLoadError(true);
      showToast(error?.response?.data?.message || "No se pudieron cargar tickets", "error");
    } finally {
      setLoading(false);
    }
  }, [remoteFilters, showToast]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    listSupportTicketWorkspaceKpiDefinitions()
      .then((data) => setKpiDefinitions(Array.isArray(data) ? data : []))
      .catch(() => setKpiDefinitions([]));
  }, []);

  const filteredTickets = useMemo(() => {
    if (!filters.q.trim()) return tickets;
    const query = filters.q.trim().toLowerCase();
    return tickets.filter((ticket) =>
      [ticket.code, ticket.title, ticket.requester_name, ticket.requester_email]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query))
    );
  }, [filters.q, tickets]);

  const technicianOptions = useMemo(() => {
    const seen = new Map();
    tickets.forEach((ticket) => {
      if (ticket.assigned_ti_user_id && !seen.has(ticket.assigned_ti_user_id)) {
        seen.set(ticket.assigned_ti_user_id, ticket.assigned_ti_name || ticket.assigned_ti_email || `Usuario ${ticket.assigned_ti_user_id}`);
      }
    });
    return Array.from(seen.entries()).map(([id, name]) => ({ value: String(id), label: name }));
  }, [tickets]);

  const kanbanColumns = useMemo(() => {
    const buckets = new Map(STATUS_OPTIONS.map((option) => [option.value, []]));
    filteredTickets.forEach((ticket) => {
      const key = String(ticket.status || "").trim().toLowerCase();
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(ticket);
    });
    return STATUS_OPTIONS.map((option) => ({ key: option.value, label: option.label, tickets: buckets.get(option.value) || [] }));
  }, [filteredTickets]);

  const selectedTicket = useMemo(
    () => tickets.find((ticket) => ticket.id === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  useEffect(() => {
    const attachments = selectedTicket?.evidence_photos || [];
    if (!attachments.length) {
      setEvidencePreviewUrls({});
      setEvidenceError("");
      return undefined;
    }

    let active = true;
    const objectUrls = [];
    setEvidenceLoading(true);
    setEvidenceError("");
    Promise.all(attachments.map(async (attachment) => {
      const { blob } = await getSupportTicketEvidenceFile(attachment.id);
      return [attachment.id, URL.createObjectURL(blob)];
    }))
      .then((entries) => {
        if (!active) {
          entries.forEach(([, url]) => URL.revokeObjectURL(url));
          return;
        }
        entries.forEach(([, url]) => objectUrls.push(url));
        setEvidencePreviewUrls(Object.fromEntries(entries));
      })
      .catch((error) => {
        if (!active) return;
        setEvidenceError(error?.response?.data?.message || "No se pudo cargar la evidencia.");
      })
      .finally(() => {
        if (active) setEvidenceLoading(false);
      });

    return () => {
      active = false;
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [selectedTicket]);

  useEffect(() => {
    if (!selectedTicketId) return;
    if (inspectorTab === "historial" && !eventsByTicket[selectedTicketId]) {
      listSupportTicketEvents(selectedTicketId)
        .then((events) => setEventsByTicket((prev) => ({ ...prev, [selectedTicketId]: events })))
        .catch((error) => showToast(error?.response?.data?.message || "No se pudieron cargar eventos", "error"));
    }
    if (inspectorTab === "comentarios" && !commentsByTicket[selectedTicketId]) {
      listSupportTicketComments(selectedTicketId)
        .then((comments) => setCommentsByTicket((prev) => ({ ...prev, [selectedTicketId]: comments })))
        .catch((error) => showToast(error?.response?.data?.message || "No se pudieron cargar comentarios", "error"));
    }
  }, [selectedTicketId, inspectorTab, eventsByTicket, commentsByTicket, showToast]);

  const openInspector = (ticketId, tab = "detalle") => {
    setInspectorTab(tab);
    updateSearchParams({ ticketId });
  };

  const closeInspector = () => {
    updateSearchParams({ ticketId: null });
  };

  const handleAssignToMe = async (ticketId) => {
    setBusyId(ticketId);
    try {
      await assignSupportTicketToMe(ticketId);
      showToast("Ticket asignado", "success");
      setEventsByTicket((prev) => {
        const next = { ...prev };
        delete next[ticketId];
        return next;
      });
      await loadTickets();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo asignar", "error");
    } finally {
      setBusyId(null);
    }
  };

  const applyStatusChange = async (ticketId, nextStatus, comment = "") => {
    // Actualizacion optimista: mueve la tarjeta a su columna nueva de
    // inmediato (relevante para el arrastre en el kanban, que si no se
    // sentiria como si la tarjeta "rebotara" hasta que el servidor responda)
    // y revierte si la llamada falla.
    const previousTickets = tickets;
    setTickets((prev) => prev.map((t) => (t.id === ticketId ? { ...t, status: nextStatus } : t)));
    setBusyId(ticketId);
    try {
      await updateSupportTicketStatus(ticketId, { status: nextStatus, comment });
      showToast("Estado actualizado", "success");
      setEventsByTicket((prev) => {
        const next = { ...prev };
        delete next[ticketId];
        return next;
      });
      await loadTickets();
    } catch (error) {
      setTickets(previousTickets);
      showToast(error?.response?.data?.message || "No se pudo actualizar estado", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChangeRequest = (ticketId, nextStatus) => {
    if (nextStatus === "en_espera") {
      setPendingStatusChange({ ticketId, nextStatus });
      return;
    }
    applyStatusChange(ticketId, nextStatus);
  };

  const handleConfirmStatusChange = async (reason) => {
    if (!pendingStatusChange) return;
    const { ticketId, nextStatus } = pendingStatusChange;
    setPendingStatusChange(null);
    await applyStatusChange(ticketId, nextStatus, reason);
  };

  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } })
  );

  const handleKanbanDragEnd = (event) => {
    const { active, over } = event;
    if (!over) return;
    const ticketId = Number(active.id);
    const nextStatus = String(over.id);
    const ticket = tickets.find((t) => t.id === ticketId);
    if (!ticket) return;
    const currentStatus = String(ticket.status || "").trim().toLowerCase();
    if (currentStatus === nextStatus) return;
    const allowed = ALLOWED_STATUS_TRANSITIONS[currentStatus];
    if (!allowed || !allowed.has(nextStatus)) {
      showToast("Esa transicion de estado no esta permitida", "warning");
      return;
    }
    handleStatusChangeRequest(ticketId, nextStatus);
  };

  const getStatusOptionsForTicket = (currentStatus) => {
    const normalizedCurrent = String(currentStatus || "").trim().toLowerCase();
    const allowed = ALLOWED_STATUS_TRANSITIONS[normalizedCurrent];
    if (!allowed) return STATUS_OPTIONS;
    return STATUS_OPTIONS.filter((option) => option.value === normalizedCurrent || allowed.has(option.value));
  };

  const handleCommentDraftChange = (ticketId, value) => {
    setCommentDrafts((prev) => ({
      ...prev,
      [ticketId]: { text: value, visibility: prev[ticketId]?.visibility || "internal" },
    }));
  };

  const handleCommentVisibilityChange = (ticketId, value) => {
    setCommentDrafts((prev) => ({
      ...prev,
      [ticketId]: { text: prev[ticketId]?.text || "", visibility: value },
    }));
  };

  const handleSubmitComment = async (ticketId) => {
    const draft = commentDrafts[ticketId] || { text: "", visibility: "internal" };
    if (!draft.text || draft.text.trim().length < 2) {
      showToast("Comentario muy corto", "warning");
      return;
    }

    setBusyId(ticketId);
    try {
      await addSupportTicketComment(ticketId, { message: draft.text, visibility: draft.visibility });
      showToast("Comentario guardado", "success");
      const comments = await listSupportTicketComments(ticketId);
      setCommentsByTicket((prev) => ({ ...prev, [ticketId]: comments }));
      setCommentDrafts((prev) => ({ ...prev, [ticketId]: { text: "", visibility: prev[ticketId]?.visibility || "internal" } }));
      await loadTickets();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo guardar comentario", "error");
    } finally {
      setBusyId(null);
    }
  };

  const combinedOpen = (kpi.abiertos || 0) + (kpi.triage || 0);
  // SLA directo a resolucion: solo cuenta la resolucion vencida.
  const combinedSlaOverdue = kpi.resolution_overdue || 0;
  const myId = String(user?.id ?? "");
  const mineActive = Boolean(myId) && filters.assigned_ti_user_id === myId;
  const mineCount = tickets.filter(
    (t) => myId && String(t.assigned_ti_user_id ?? "") === myId && !["resuelto", "cerrado"].includes(String(t.status || "").toLowerCase())
  ).length;
  const showEmpty = !loading && !loadError && tickets.length === 0;
  const clearFilters = () => updateSearchParams({ ticket_type: null, priority: null, assigned_ti_user_id: null, q: null });

  return (
    <div className={`${WORKSPACE_PAGE_CLASS} mx-auto w-full max-w-[1600px] gap-5`}>
      <PageHero
        eyebrow="Workspace TI"
        title="Tickets de soporte interno"
        subtitle="Prioriza incidencias, revisa la evidencia fotográfica y conserva el hilo entre quien pide y TI. Arrastra una tarjeta para cambiar su estado."
        icon={FiLifeBuoy}
        accents={[FiCheckCircle, FiMessageSquare, FiClock]}
        chips={[
          !loading && combinedOpen > 0 ? { icon: FiInbox, label: `${combinedOpen} sin atender` } : null,
          !loading && combinedSlaOverdue > 0 ? { icon: FiAlertTriangle, label: `${combinedSlaOverdue} fuera de plazo` } : null,
        ]}
        actions={
          <>
            {isJefeTi(user) ? (
              <HeroButton icon={FiBarChart2} onClick={() => navigate("/dashboard/ti/workspace/reportes")}>Reportes y KPIs</HeroButton>
            ) : null}
            <HeroButton icon={FiLink} onClick={() => navigate("/dashboard/ti/casos-externos")}>Casos externos</HeroButton>
            <HeroButton icon={FiRefreshCw} primary onClick={loadTickets} disabled={loading}>
              {loading ? "Actualizando…" : "Actualizar"}
            </HeroButton>
          </>
        }
      />

      {loadError ? (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          No se pudieron cargar los tickets. Intenta con Actualizar.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile
          index={0}
          icon={FiZap}
          tone="bg-blue-50 text-blue-600"
          label="Te toca"
          value={mineCount}
          hint={mineActive ? "Mostrando solo los tuyos" : "Asignados a ti, sin cerrar"}
          active={mineActive}
          onClick={() => myId && updateSearchParams({ assigned_ti_user_id: mineActive ? null : myId })}
        />
        <KpiTile index={1} icon={FiInbox} tone="bg-amber-50 text-amber-600" label="Sin atender" value={combinedOpen} hint="Nuevos y en revisión" />
        <KpiTile
          index={2}
          icon={FiAlertTriangle}
          tone={combinedSlaOverdue > 0 ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"}
          label="Fuera de plazo"
          value={combinedSlaOverdue}
          hint="Respuesta o resolución vencida"
        />
        <KpiTile index={3} icon={FiClock} tone="bg-sky-50 text-sky-600" label="Ciclo promedio" value={formatDurationMinutes(kpi.avg_cycle_minutes)} hint="De la creación al cierre técnico" />
      </div>

      {kpiDefinitions.length > 0 ? (
        <SectionCard index={2} icon={FiBarChart2} tone="bg-indigo-50 text-indigo-600" title="Metas del servicio" subtitle="Indicadores propios configurados por la jefatura de TI">
          <div className="flex flex-wrap gap-3 p-4">
            {kpiDefinitions.map((def) => (
              <TicketMetric
                key={def.id}
                label={def.name}
                value={def.value === null || def.value === undefined ? "-" : def.value}
                unit={def.unit}
                tone={def.meets_goal === false ? "warning" : def.meets_goal === true ? "success" : "neutral"}
                helper={def.goal_value !== null && def.goal_value !== undefined ? `Meta: ${def.goal_value} ${def.unit || ""}` : undefined}
              />
            ))}
          </div>
        </SectionCard>
      ) : isJefeTi(user) ? (
        <p className="rounded-2xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-xs text-slate-600">
          Aún no configuras KPIs propios.{" "}
          <button type="button" className="font-semibold text-blue-700 underline" onClick={() => navigate("/dashboard/ti/workspace/reportes")}>
            Configurar en Reportes y KPIs
          </button>
        </p>
      ) : null}

      <SectionCard
        index={3}
        icon={FiLayers}
        tone="bg-blue-50 text-blue-600"
        title="Tablero de tickets"
        subtitle="Cada columna es un estado; suelta la tarjeta para cambiarlo"
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3">
          <div className="relative min-w-[220px] flex-1">
            <FiSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input
              value={filters.q}
              onChange={(e) => updateSearchParams({ q: e.target.value })}
              placeholder="Buscar por código, título o solicitante"
              aria-label="Buscar tickets"
              className="min-h-[36px] w-full rounded-full border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <ChipSelect aria-label="Filtrar por tipo" value={filters.ticket_type} onChange={(value) => updateSearchParams({ ticket_type: value })} options={TYPE_OPTIONS} />
          <ChipSelect aria-label="Filtrar por prioridad" value={filters.priority} onChange={(value) => updateSearchParams({ priority: value })} options={PRIORITY_OPTIONS} />
          <ChipSelect
            aria-label="Filtrar por técnico asignado"
            value={filters.assigned_ti_user_id}
            onChange={(value) => updateSearchParams({ assigned_ti_user_id: value })}
            options={[{ value: "", label: "Todos los técnicos" }, ...technicianOptions]}
          />
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 active:scale-[0.97]"
            >
              <FiX size={12} /> Quitar filtros
            </button>
          ) : null}
        </div>

        <div className="p-4">
          {loading ? (
            <div className="flex gap-3 overflow-hidden" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="w-[280px] shrink-0 space-y-2">
                  <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
                  <div className="h-28 animate-pulse rounded-2xl bg-slate-100" />
                  <div className="h-28 animate-pulse rounded-2xl bg-slate-100" />
                </div>
              ))}
            </div>
          ) : showEmpty ? (
            <EmptyIllustrated
              icon={hasActiveFilters ? FiSearch : FiCheckCircle}
              accents={[FiLifeBuoy]}
              tone={hasActiveFilters ? "slate" : "emerald"}
              title={hasActiveFilters ? "Ningún ticket coincide" : "No hay tickets por ahora"}
              description={hasActiveFilters ? "Quita los filtros para ver todos los tickets." : "Cuando alguien pida soporte, aparecerá aquí en la columna Abierto."}
              action={hasActiveFilters ? <HeroButton icon={FiX} onClick={clearFilters}>Quitar filtros</HeroButton> : null}
            />
          ) : (
            <DndContext sensors={dndSensors} onDragEnd={handleKanbanDragEnd}>
              <TicketKanbanBoard columns={kanbanColumns} selectedId={selectedTicketId} onSelectTicket={openInspector} />
            </DndContext>
          )}
        </div>
      </SectionCard>

      <TicketInspector
        ticket={selectedTicket}
        open={Boolean(selectedTicket)}
        activeTab={inspectorTab}
        onTabChange={setInspectorTab}
        onClose={closeInspector}
        statusOptions={selectedTicket ? getStatusOptionsForTicket(selectedTicket.status) : []}
        onStatusChange={(nextStatus) => selectedTicket && handleStatusChangeRequest(selectedTicket.id, nextStatus)}
        busy={busyId === selectedTicket?.id}
        onAssignToMe={() => selectedTicket && handleAssignToMe(selectedTicket.id)}
        events={selectedTicketId ? eventsByTicket[selectedTicketId] || [] : []}
        eventsLoading={inspectorTab === "historial" && selectedTicketId && !eventsByTicket[selectedTicketId]}
        comments={selectedTicketId ? commentsByTicket[selectedTicketId] || [] : []}
        commentsLoading={inspectorTab === "comentarios" && selectedTicketId && !commentsByTicket[selectedTicketId]}
        commentDraft={selectedTicketId ? commentDrafts[selectedTicketId] || { text: "", visibility: "internal" } : { text: "", visibility: "internal" }}
        onCommentDraftChange={(value) => selectedTicketId && handleCommentDraftChange(selectedTicketId, value)}
        onCommentVisibilityChange={(value) => selectedTicketId && handleCommentVisibilityChange(selectedTicketId, value)}
        onSubmitComment={() => selectedTicketId && handleSubmitComment(selectedTicketId)}
        evidencePreviewUrls={evidencePreviewUrls}
        evidenceLoading={evidenceLoading}
        evidenceError={evidenceError}
        onPostProgress={async (message, progressPct) => {
          if (!selectedTicket) return;
          await postSupportTicketProgress(selectedTicket.id, { message, progress_pct: progressPct });
          showToast("Avance publicado; el solicitante recibe un aviso", "success");
          setEventsByTicket((prev) => {
            const next = { ...prev };
            delete next[selectedTicket.id];
            return next;
          });
          await loadTickets();
        }}
        onChangeDueDate={async (dueAt, reason) => {
          if (!selectedTicket) return;
          await setSupportTicketDueDate(selectedTicket.id, { due_at: dueAt, reason });
          showToast("Fecha comprometida guardada", "success");
          setEventsByTicket((prev) => {
            const next = { ...prev };
            delete next[selectedTicket.id];
            return next;
          });
          await loadTickets();
        }}
      />

      <TicketStatusChangeModal
        open={Boolean(pendingStatusChange)}
        ticketCode={tickets.find((t) => t.id === pendingStatusChange?.ticketId)?.code}
        nextStatus={pendingStatusChange?.nextStatus}
        onCancel={() => setPendingStatusChange(null)}
        onConfirm={handleConfirmStatusChange}
        submitting={busyId === pendingStatusChange?.ticketId}
      />
    </div>
  );
};

export default TicketsWorkspace;
