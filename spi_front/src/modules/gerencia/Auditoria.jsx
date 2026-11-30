import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiActivity, FiAlertTriangle, FiChevronLeft, FiChevronRight, FiDownload, FiEye, FiFilter,
  FiLogIn, FiRefreshCw, FiSearch, FiShield, FiUser, FiUsers, FiXCircle,
} from "react-icons/fi";
import toast from "react-hot-toast";
import api from "../../core/api";
import { getAuditSummary, getAuditoria } from "../../core/api/auditoriaApi";
import Modal from "../../core/ui/components/Modal";
import { AnimatedTabs, EmptyIllustrated, HeroButton, PageHero, SectionCard, StatTile, fadeUp } from "../../core/ui/components/PageKit";
import { getAuditActionLabel, getAuditActorLabel, getAuditModuleLabel, getModuleLabel } from "../auditoria/utils/auditDisplay";

/*
 * Auditoría y trazabilidad (skill diseno-ui-spi). Arriba el resumen del período para gerencia
 * (cambios reales, acciones fallidas, acciones sensibles, por módulo y por persona); abajo el
 * registro completo con filtros por módulo/persona/fecha y las sesiones activas.
 * Por defecto el registro muestra solo cambios: las lecturas (list, meta, get…) lo llenaban.
 */

const PERIODS = [
  { key: 1, label: "Hoy" },
  { key: 7, label: "7 días" },
  { key: 30, label: "30 días" },
];

const when = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("es-EC", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

const inputClass = "min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-100";

function Bars({ rows, labelOf, onPick }) {
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li key={labelOf(row)}>
          <button type="button" onClick={() => onPick?.(row)} className="group w-full text-left">
            <div className="mb-1 flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-slate-700 group-hover:text-blue-700">{labelOf(row)}</span>
              <span className="shrink-0 tabular-nums text-slate-500">{row.total}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-sky-400 transition-all group-hover:bg-blue-500" style={{ width: `${(row.total / max) * 100}%` }} />
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

function EventRow({ item, tone, onOpen }) {
  return (
    <li>
      <button type="button" onClick={() => onOpen(item.id)} className="flex w-full items-center gap-3 rounded-2xl border border-slate-100 px-3 py-2 text-left transition hover:border-sky-200 hover:bg-sky-50">
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${tone}`}>
          {tone.includes("rose") ? <FiXCircle size={14} /> : <FiAlertTriangle size={14} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-slate-800">{getAuditActionLabel(item)} · {getAuditModuleLabel(item)}</span>
          <span className="block truncate text-[11px] text-slate-500">{item.usuario_email || "Sin usuario"} · {when(item.creado_en)}</span>
        </span>
      </button>
    </li>
  );
}

export default function Auditoria() {
  const reduce = useReducedMotion();
  const [days, setDays] = useState(7);
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 15 });
  const [filters, setFilters] = useState({ module: "", email: "", date_from: "", date_to: "", only_changes: true });
  const [logsLoading, setLogsLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionQuery, setSessionQuery] = useState("");

  const loadSummary = useCallback(async (period) => {
    setSummaryLoading(true);
    try {
      setSummary(await getAuditSummary(period));
    } catch {
      toast.error("No se pudo cargar el resumen de auditoría.");
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  const fetchLogs = useCallback(async (page = 1, nextFilters = filters) => {
    setLogsLoading(true);
    try {
      const params = { page, limit: pagination.limit };
      if (nextFilters.module) params.module = nextFilters.module;
      if (nextFilters.email) params.email = nextFilters.email.trim();
      if (nextFilters.date_from) params.date_from = nextFilters.date_from;
      if (nextFilters.date_to) params.date_to = nextFilters.date_to;
      if (nextFilters.only_changes) params.only_changes = "true";
      const res = await getAuditoria(params);
      setLogs(res.results || []);
      setPagination((prev) => ({ ...prev, total: res.total, page: res.page }));
    } catch {
      toast.error("No se pudo cargar el registro de auditoría.");
    } finally {
      setLogsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagination.limit]);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const { data } = await api.get("/auth/sessions");
      setSessions(data?.sessions || []);
    } catch {
      toast.error("No se pudieron obtener las sesiones.");
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => { loadSummary(days); }, [days, loadSummary]);
  useEffect(() => { fetchLogs(1); loadSessions(); }, [fetchLogs, loadSessions]);

  const applyFilters = (patch) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    fetchLogs(1, next);
    document.getElementById("audit-registro")?.scrollIntoView({ behavior: "smooth" });
  };

  const resetFilters = () => applyFilters({ module: "", email: "", date_from: "", date_to: "", only_changes: true });

  const openDetail = async (id) => {
    try {
      const { data } = await api.get(`/auditoria/${id}`);
      if (data.ok) setSelected(data.audit); else toast.error("Registro no encontrado");
    } catch {
      toast.error("No se pudo abrir el registro.");
    }
  };

  const handleExport = async () => {
    const toastId = toast.loading("Generando archivo CSV…");
    try {
      const params = {};
      if (filters.module) params.module = filters.module;
      if (filters.email) params.email = filters.email.trim();
      if (filters.date_from) params.date_from = filters.date_from;
      if (filters.date_to) params.date_to = filters.date_to;
      const res = await api.get("/auditoria/export/csv", { params, responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", "auditoria.csv");
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success("Archivo descargado", { id: toastId });
    } catch {
      toast.error("No se pudo exportar el CSV", { id: toastId });
    }
  };

  const activeSessions = useMemo(() => {
    const q = sessionQuery.trim().toLowerCase();
    return sessions
      .filter((s) => !s.logout_time)
      .filter((s) => !q || String(s.user_email || "").toLowerCase().includes(q))
      .sort((a, b) => new Date(b.login_time) - new Date(a.login_time));
  }, [sessions, sessionQuery]);

  const totals = summary?.totals || {};
  const periodLabel = days === 1 ? "hoy" : `los últimos ${days} días`;
  const pages = Math.max(1, Math.ceil((pagination.total || 0) / pagination.limit));

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-4 sm:px-6 lg:px-8">
      <PageHero
        eyebrow="Gerencia General"
        title="Auditoría y trazabilidad"
        subtitle="Qué cambió en el sistema, quién lo hizo y qué falló. Cada acción queda registrada y no se puede modificar."
        icon={FiShield}
        accents={[FiActivity, FiUsers, FiAlertTriangle]}
        chips={[totals.failures ? { label: `${totals.failures} acciones fallidas en ${periodLabel}`, icon: FiXCircle } : null]}
        actions={(
          <>
            <HeroButton icon={FiRefreshCw} onClick={() => { loadSummary(days); fetchLogs(pagination.page); loadSessions(); }}>Actualizar</HeroButton>
            <HeroButton icon={FiDownload} onClick={handleExport}>Exportar CSV</HeroButton>
          </>
        )}
      />

      <div className="sm:w-80">
        <AnimatedTabs layoutId="audit-period" active={days} onChange={setDays} tabs={PERIODS} />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile index={0} loading={summaryLoading} icon={FiActivity} tone="bg-sky-50 text-sky-600" label="Cambios" value={totals.changes ?? 0} hint={`Creaciones, firmas y actualizaciones en ${periodLabel}`} />
        <StatTile index={1} loading={summaryLoading} icon={FiUsers} tone="bg-indigo-50 text-indigo-600" label="Personas activas" value={totals.active_users ?? 0} hint="Con al menos un cambio" />
        <StatTile index={2} loading={summaryLoading} icon={FiXCircle} tone="bg-rose-50 text-rose-600" label="Acciones fallidas" value={totals.failures ?? 0} hint="Intentos que el sistema rechazó" />
        <StatTile index={3} loading={summaryLoading} icon={FiAlertTriangle} tone="bg-amber-50 text-amber-600" label="Acciones sensibles" value={totals.sensitive ?? 0} hint="Eliminaciones, rechazos, cancelaciones" />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2 [&>*]:min-w-0">
        <SectionCard index={2} icon={FiActivity} tone="bg-sky-50 text-sky-600" title="Dónde hubo más cambios" subtitle="Toca un módulo para ver su registro.">
          <div className="p-4 sm:p-5">
            {summaryLoading ? <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />
              : summary?.by_module?.length ? <Bars rows={summary.by_module} labelOf={(r) => getModuleLabel(r.module)} onPick={(r) => applyFilters({ module: r.module, email: "" })} />
              : <EmptyIllustrated icon={FiActivity} tone="slate" title={`Sin cambios en ${periodLabel}`} />}
          </div>
        </SectionCard>
        <SectionCard index={3} icon={FiUser} tone="bg-indigo-50 text-indigo-600" title="Quién hizo más cambios" subtitle="Toca una persona para ver su actividad.">
          <div className="p-4 sm:p-5">
            {summaryLoading ? <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />
              : summary?.by_user?.length ? <Bars rows={summary.by_user} labelOf={(r) => r.email} onPick={(r) => applyFilters({ email: r.email, module: "" })} />
              : <EmptyIllustrated icon={FiUser} tone="slate" title={`Nadie hizo cambios en ${periodLabel}`} />}
          </div>
        </SectionCard>
        <SectionCard index={4} icon={FiXCircle} tone="bg-rose-50 text-rose-600" title="Acciones fallidas recientes" subtitle="Lo que la gente intentó y el sistema rechazó: suele indicar un bloqueo o un error a revisar.">
          <div className="p-4 sm:p-5">
            {summary?.failures?.length ? <ul className="space-y-1.5">{summary.failures.map((item) => <EventRow key={item.id} item={item} tone="bg-rose-50 text-rose-600" onOpen={openDetail} />)}</ul>
              : !summaryLoading && <EmptyIllustrated icon={FiShield} tone="emerald" title="Sin acciones fallidas" />}
          </div>
        </SectionCard>
        <SectionCard index={5} icon={FiAlertTriangle} tone="bg-amber-50 text-amber-600" title="Acciones sensibles recientes" subtitle="Eliminaciones, rechazos, cancelaciones y reaperturas.">
          <div className="p-4 sm:p-5">
            {summary?.sensitive?.length ? <ul className="space-y-1.5">{summary.sensitive.map((item) => <EventRow key={item.id} item={item} tone="bg-amber-50 text-amber-600" onOpen={openDetail} />)}</ul>
              : !summaryLoading && <EmptyIllustrated icon={FiShield} tone="emerald" title="Sin acciones sensibles" />}
          </div>
        </SectionCard>
      </div>

      {/* ── Registro completo ── */}
      <div id="audit-registro">
        <SectionCard index={6} icon={FiSearch} tone="bg-sky-50 text-sky-600" title="Registro" subtitle={`${pagination.total || 0} evento${pagination.total === 1 ? "" : "s"}${filters.only_changes ? " (solo cambios)" : ""}`}>
          <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.2fr_0.8fr_0.8fr_auto]">
            <select value={filters.module} onChange={(e) => applyFilters({ module: e.target.value })} className={inputClass} aria-label="Módulo">
              <option value="">Todos los módulos</option>
              {(summary?.modules || []).map((m) => <option key={m} value={m}>{getModuleLabel(m)}</option>)}
            </select>
            <input value={filters.email} onChange={(e) => setFilters((f) => ({ ...f, email: e.target.value }))} onKeyDown={(e) => e.key === "Enter" && applyFilters({})} placeholder="Correo de la persona" className={inputClass} aria-label="Persona" />
            <input type="date" value={filters.date_from} onChange={(e) => applyFilters({ date_from: e.target.value })} className={inputClass} aria-label="Desde" />
            <input type="date" value={filters.date_to} onChange={(e) => applyFilters({ date_to: e.target.value })} className={inputClass} aria-label="Hasta" />
            <div className="flex gap-2">
              <button type="button" onClick={() => applyFilters({})} className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"><FiSearch size={14} /> Buscar</button>
              <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50" title="Quitar filtros"><FiFilter size={14} /></button>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600 sm:col-span-2 lg:col-span-5">
              <input type="checkbox" checked={filters.only_changes} onChange={(e) => applyFilters({ only_changes: e.target.checked })} />
              Ocultar consultas (ver solo lo que cambió algo)
            </label>
          </div>
          <div className="p-2 sm:p-3">
            {logsLoading ? (
              <div className="space-y-2 p-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-12 animate-pulse rounded-2xl bg-slate-100" />)}</div>
            ) : !logs.length ? (
              <EmptyIllustrated icon={FiSearch} tone="slate" title="Sin eventos con estos filtros" description="Prueba con otro módulo, persona o rango de fechas." />
            ) : (
              <ul className="divide-y divide-slate-100">
                {logs.map((item, i) => {
                  const failed = String(item.accion || "").toLowerCase().endsWith("_failed");
                  return (
                    <motion.li key={item.id} {...fadeUp(reduce, Math.min(i, 8))}>
                      <button type="button" onClick={() => openDetail(item.id)} className="grid w-full grid-cols-1 items-center gap-1 px-3 py-2.5 text-left transition hover:bg-sky-50 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto] sm:gap-3">
                        <span className={`truncate text-sm font-semibold ${failed ? "text-rose-700" : "text-slate-800"}`}>{getAuditActionLabel(item)}</span>
                        <span className="truncate text-xs text-slate-600">{getAuditModuleLabel(item)}</span>
                        <span className="truncate text-xs text-slate-600">{getAuditActorLabel(item)}</span>
                        <span className="flex items-center gap-2 text-[11px] text-slate-500">{when(item.creado_en || item.created_at)} <FiEye size={13} className="text-slate-400" /></span>
                      </button>
                    </motion.li>
                  );
                })}
              </ul>
            )}
          </div>
          {pages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
              <span>Página {pagination.page} de {pages}</span>
              <div className="flex gap-2">
                <button type="button" disabled={pagination.page <= 1} onClick={() => fetchLogs(pagination.page - 1)} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold disabled:opacity-40"><FiChevronLeft size={13} /> Anterior</button>
                <button type="button" disabled={pagination.page >= pages} onClick={() => fetchLogs(pagination.page + 1)} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold disabled:opacity-40">Siguiente <FiChevronRight size={13} /></button>
              </div>
            </div>
          )}
        </SectionCard>
      </div>

      {/* ── Sesiones activas ── */}
      <SectionCard index={7} icon={FiLogIn} tone="bg-emerald-50 text-emerald-600" title="Sesiones abiertas" subtitle={`${activeSessions.length} sesión${activeSessions.length === 1 ? "" : "es"} sin cerrar`}
        actions={<input value={sessionQuery} onChange={(e) => setSessionQuery(e.target.value)} placeholder="Buscar por correo" aria-label="Buscar sesión" className={`${inputClass} sm:w-64`} />}>
        <div className="p-2 sm:p-3">
          {sessionsLoading ? <div className="h-24 animate-pulse rounded-2xl bg-slate-100" />
            : !activeSessions.length ? <EmptyIllustrated icon={FiLogIn} tone="slate" title="No hay sesiones abiertas" />
            : (
              <ul className="divide-y divide-slate-100">
                {activeSessions.slice(0, 30).map((s) => (
                  <li key={s.id} className="grid grid-cols-1 gap-1 px-3 py-2 text-xs sm:grid-cols-[minmax(0,1.4fr)_auto_minmax(0,1.6fr)] sm:gap-3">
                    <span className="truncate font-semibold text-slate-800">{s.user_email}</span>
                    <span className="text-slate-500">Desde {when(s.login_time)}{s.ip ? ` · ${s.ip}` : ""}</span>
                    <span className="truncate text-slate-400" title={s.user_agent || ""}>{s.user_agent || "—"}</span>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </SectionCard>

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Detalle del registro" maxWidth="max-w-2xl">
        {selected && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-slate-700">
              <dt className="font-semibold text-slate-500">Acción</dt><dd>{getAuditActionLabel(selected)}</dd>
              <dt className="font-semibold text-slate-500">Módulo</dt><dd>{getAuditModuleLabel(selected)}</dd>
              <dt className="font-semibold text-slate-500">Persona</dt><dd className="break-words">{getAuditActorLabel(selected)}{selected.rol ? ` (${String(selected.rol).replace(/_/g, " ")})` : ""}</dd>
              <dt className="font-semibold text-slate-500">Fecha</dt><dd>{new Date(selected.creado_en || selected.created_at).toLocaleString("es-EC")}</dd>
              {selected.ip && (<><dt className="font-semibold text-slate-500">IP</dt><dd>{selected.ip}</dd></>)}
              {selected.descripcion && (<><dt className="font-semibold text-slate-500">Descripción</dt><dd className="break-words">{selected.descripcion}</dd></>)}
            </dl>
            <div>
              <p className="mb-1 text-xs font-semibold text-slate-600">Datos registrados</p>
              <pre className="max-h-72 overflow-auto rounded-2xl border border-slate-100 bg-slate-50 p-3 text-xs text-slate-700">{JSON.stringify(selected.datos_nuevos || selected.details || {}, null, 2)}</pre>
            </div>
            {selected.datos_anteriores && (
              <div>
                <p className="mb-1 text-xs font-semibold text-slate-600">Datos anteriores</p>
                <pre className="max-h-72 overflow-auto rounded-2xl border border-slate-100 bg-slate-50 p-3 text-xs text-slate-700">{JSON.stringify(selected.datos_anteriores, null, 2)}</pre>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
