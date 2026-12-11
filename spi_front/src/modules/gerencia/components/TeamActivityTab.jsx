import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiActivity, FiBarChart2, FiBriefcase, FiCalendar, FiCheckCircle, FiChevronRight, FiClock, FiExternalLink, FiLayers, FiMapPin, FiSearch, FiUser, FiUsers,
} from "react-icons/fi";
import Modal from "../../../core/ui/components/Modal";
import { AnimatedTabs, EmptyIllustrated, SectionCard, StatTile, fadeUp } from "../../../core/ui/components/PageKit";
import { getControlTeam, getControlTeamPerson } from "../../../core/api/dashboardApi";

/*
 * Control gerencial › Equipo (skill diseno-ui-spi, esqueleto B). Qué hizo cada colaborador en un
 * mes, un año o todo el historial, con los registros reales de SPI: marcaciones, visitas, cronograma,
 * CRM, Business Case (fase 1) y las acciones de Servicio, Logística, Operaciones, Calidad, TH,
 * Finanzas, TI y jefaturas (fase 2). Solo lectura; backend en dashboard/gerenciaTeam.service.js.
 */

const SCHEDULE_LABELS = { draft: "Borrador", pending_approval: "Por aprobar", approved: "Aprobado", rejected: "Rechazado" };
const CRM_TYPE_LABELS = { visita: "Visita", llamada: "Llamada", tarea: "Tarea", demo: "Demostración", email: "Correo", propuesta: "Propuesta", seguimiento: "Seguimiento", reunion: "Reunión" };
const CRM_STATUS_LABELS = { scheduled: "Programada", completed: "Hecha", cancelled: "Cancelada", in_progress: "En curso", visited_pending_followup: "Visitada sin seguimiento" };
const FALLBACK_LABELS = { venta: "Venta directa", alquiler: "Alquiler", alquiler_transferencia_dominio: "Alquiler con transferencia de dominio" };
const FEASIBILITY_LABELS = { factible: "Factible", no_factible: "No factible" };
const AREA_TONES = {
  Servicio: "bg-sky-50 text-sky-700", "Logística": "bg-amber-50 text-amber-700", Operaciones: "bg-indigo-50 text-indigo-700",
  Calidad: "bg-emerald-50 text-emerald-700", "Talento Humano": "bg-rose-50 text-rose-700", Finanzas: "bg-emerald-50 text-emerald-700",
  TI: "bg-sky-50 text-sky-700", Jefaturas: "bg-indigo-50 text-indigo-700",
};
const ROLE_LABEL = (r) => (r && r !== "null" ? String(r).replace(/_/g, " ") : "sin rol");
const plural = (n, one, many) => `${n} ${Number(n) === 1 ? one : many}`;
const nf = (v) => Number(v || 0).toLocaleString("es-EC", { maximumFractionDigits: 1 });
const timeLabel = (v) => (v ? new Date(v).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" }) : "—");
const dayLabel = (v) => (v ? new Date(`${String(v).slice(0, 10)}T12:00:00`).toLocaleDateString("es-EC", { weekday: "short", day: "2-digit", month: "short" }) : "—");
const dateTimeLabel = (v) => (v ? new Date(v).toLocaleString("es-EC", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const minutesBetween = (a, b) => (a && b && new Date(b) > new Date(a) ? Math.round((new Date(b) - new Date(a)) / 60000) : null);
const ecNow = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });
const monthTitle = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString("es-EC", { month: "long", year: "numeric" });
const monthHeading = (m) => { const t = monthTitle(m); return t.charAt(0).toUpperCase() + t.slice(1); };
const periodTitle = (kind, period) => (kind === "all" ? "todo el historial" : kind === "year" ? `año ${period}` : monthTitle(period));

function Skeleton({ rows = 4 }) {
  return <div className="space-y-2">{Array.from({ length: rows }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-100" />)}</div>;
}

function Metric({ icon: Icon, label, value, hint, tone = "text-slate-900" }) {
  return (
    <div className="min-w-0 rounded-2xl border border-slate-100 bg-slate-50/70 px-3 py-2">
      <p className="flex items-center gap-1.5 truncate text-xs text-slate-600"><Icon size={12} className="shrink-0" aria-hidden="true" /> <span className="truncate">{label}</span></p>
      <p className={`text-base font-semibold tabular-nums ${tone}`}>{value}</p>
      {hint ? <p className="truncate text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

const scheduleTone = (pct) => (pct == null ? "text-slate-900" : pct >= 80 ? "text-emerald-700" : pct >= 50 ? "text-amber-700" : "text-rose-700");

// ── Fila de una persona ──────────────────────────────────────────────────
function PersonRow({ p, index, onOpen }) {
  const reduce = useReducedMotion();
  const visits = p.visits.prospect_visits + p.visits.client_visits;
  const bc = p.business_case;
  const sch = p.schedule;
  const actions = [...(p.actions || [])].sort((a, b) => b.count - a.count);
  const shownActions = actions.slice(0, 3);
  const moreActions = actions.slice(3).reduce((s, a) => s + a.count, 0);
  return (
    <motion.li {...fadeUp(reduce, Math.min(index, 8))}>
      <button
        type="button"
        onClick={() => onOpen(p)}
        className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-sky-200 hover:shadow-md hover:shadow-sky-100"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600"><FiUser size={18} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{p.name}{p.active ? "" : " · inactivo"}</p>
            <p className="truncate text-xs capitalize text-slate-600">{ROLE_LABEL(p.role)}{p.department ? ` · ${p.department}` : ""}</p>
          </div>
          <FiChevronRight className="mt-2 shrink-0 text-slate-400" aria-hidden="true" />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <Metric icon={FiClock} label="Asistencia" value={plural(p.attendance.days_worked, "día", "días")} hint={`${nf(p.attendance.hours)} h en jornada`} />
          {p.is_commercial || visits > 0 ? (
            <Metric icon={FiMapPin} label="Visitas" value={visits} hint={`${p.visits.prospect_visits} prospectos · ${p.visits.client_visits} clientes`} />
          ) : null}
          {sch ? <Metric icon={FiCalendar} label="Cronograma" value={sch.pct == null ? "—" : `${sch.pct} %`} hint={`${sch.visited} de ${sch.targets} clientes${sch.months > 1 ? ` · ${sch.months} meses` : ""}`} tone={scheduleTone(sch.pct)} /> : null}
          {p.crm && (p.is_commercial || p.crm.done > 0) ? (
            <Metric icon={FiActivity} label="CRM" value={p.crm.done} hint={p.crm.overdue ? `${p.crm.overdue} vencidas` : "actividades hechas"} />
          ) : null}
          {bc.decisions > 0 || bc.created > 0 ? (
            <Metric icon={FiBriefcase} label="Business Case" value={bc.decisions ? `${bc.decisions} factib.` : `${bc.created} creados`} hint={bc.decisions ? `${bc.feasible} sí · ${bc.not_feasible} no${bc.created ? ` · ${bc.created} creados` : ""}` : "casos nuevos"} />
          ) : null}
          {shownActions.map((a) => <Metric key={a.key} icon={FiLayers} label={a.label} value={a.count} hint={a.area} />)}
        </div>
        {moreActions > 0 ? <p className="mt-2 text-xs text-slate-600">+{moreActions} acciones más en otras áreas (ver detalle)</p> : null}
        {p.attendance.days_without_exit > 0 || p.attendance.pending_regularization > 0 ? (
          <p className="mt-2 text-xs text-amber-700">
            {[p.attendance.days_without_exit ? `${p.attendance.days_without_exit} día(s) sin salida marcada` : null,
              p.attendance.pending_regularization ? `${p.attendance.pending_regularization} entrada(s) por regularizar` : null].filter(Boolean).join(" · ")}
          </p>
        ) : null}
      </button>
    </motion.li>
  );
}

// ── Detalle de una persona ───────────────────────────────────────────────
function DetailList({ items, empty, render }) {
  if (!items?.length) return <p className="rounded-2xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-600">{empty}</p>;
  return <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">{items.map(render)}</ul>;
}

function ByMonthList({ rows, onPickMonth }) {
  return (
    <DetailList items={rows} empty="Sin actividad registrada en el período." render={(m) => (
      <li key={m.month}>
        <button type="button" onClick={() => onPickMonth(m.month)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50" title="Ver el detalle día a día de este mes">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900">{monthHeading(m.month)}</span>
            <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600">
              <span>{plural(m.days_worked, "día", "días")} · {nf(m.hours)} h</span>
              {m.prospect_visits + m.client_visits > 0 ? <span>{plural(m.prospect_visits + m.client_visits, "visita", "visitas")}</span> : null}
              {m.schedule ? <span className={scheduleTone(m.schedule.pct)}>cronograma {m.schedule.pct == null ? "—" : `${m.schedule.pct} %`}</span> : null}
              {m.crm_done ? <span>{plural(m.crm_done, "actividad CRM", "actividades CRM")}</span> : null}
              {m.decisions ? <span>{plural(m.decisions, "factibilidad", "factibilidades")} ({m.feasible} sí)</span> : null}
              {m.bc_created ? <span>{plural(m.bc_created, "BC creado", "BC creados")}</span> : null}
              {m.actions ? <span>{plural(m.actions, "acción", "acciones")} de otras áreas</span> : null}
            </span>
          </span>
          <FiChevronRight className="shrink-0 text-slate-400" aria-hidden="true" />
        </button>
      </li>
    )} />
  );
}

function ActionsList({ actions }) {
  const groups = useMemo(() => {
    const map = new Map();
    (actions || []).forEach((a) => {
      if (!map.has(a.key)) map.set(a.key, { key: a.key, label: a.label, area: a.area, items: [] });
      map.get(a.key).items.push(a);
    });
    return [...map.values()].sort((a, b) => b.items.length - a.items.length);
  }, [actions]);
  if (!groups.length) return <EmptyIllustrated icon={FiLayers} tone="slate" title="Sin acciones de otras áreas" description="No aparecen aprobaciones, despachos, formularios ni registros de esta persona en el período." />;
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <div key={g.key}>
          <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
            {g.label}
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${AREA_TONES[g.area] || "bg-slate-100 text-slate-700"}`}>{g.area}</span>
            <span className="text-xs font-normal text-slate-600">{g.items.length}</span>
          </p>
          <DetailList items={g.items} empty="" render={(a, i) => (
            <li key={`${g.key}-${i}`} className="flex flex-col gap-0.5 px-4 py-2 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <span className="min-w-0 truncate text-slate-800">{a.title || g.label}</span>
              <span className="shrink-0 text-xs text-slate-600">{dateTimeLabel(a.at)}</span>
            </li>
          )} />
        </div>
      ))}
    </div>
  );
}

function PersonDetail({ person, kind, period, onClose, onPickMonth }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState(kind === "month" ? "asistencia" : "meses");

  useEffect(() => {
    if (!person) return;
    setData(null);
    setError("");
    setTab(kind === "month" ? "asistencia" : "meses");
    getControlTeamPerson(person.user_id, { period })
      .then(setData)
      .catch(() => setError("No se pudo cargar el detalle. Cierra y vuelve a abrir."));
  }, [person, period, kind]);

  const isMonth = data?.kind === "month";
  const visits = isMonth ? [
    ...(data.prospect_visits || []).map((v) => ({ key: `p${v.id}`, kind: "Prospecto", name: v.prospect_name, date: v.visit_date, from: v.check_in_time, to: v.check_out_time, status: v.status, planned: v.is_planned, notes: v.observations })),
    ...(data.client_visits || []).map((v) => ({ key: `c${v.id}`, kind: "Cliente", name: v.client_name, date: v.visit_date, from: v.hora_entrada, to: v.hora_salida, status: v.status, planned: v.is_planned, notes: v.observaciones })),
  ].sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.from || "").localeCompare(String(b.from || ""))) : [];
  const bcCount = data ? data.feasibility_decisions.length + data.business_cases_created.length : 0;
  const tabs = data ? [
    ...(isMonth
      ? [{ key: "asistencia", label: "Asistencia", icon: FiClock, count: data.attendance?.length ?? 0 },
         { key: "visitas", label: "Visitas", icon: FiMapPin, count: visits.length }]
      : [{ key: "meses", label: "Por mes", icon: FiBarChart2, count: data.by_month?.length ?? 0 }]),
    { key: "crm", label: "CRM", icon: FiActivity, count: data.crm_activities?.length ?? 0 },
    { key: "bc", label: "Business Case", icon: FiBriefcase, count: bcCount },
    { key: "otras", label: "Otras áreas", icon: FiLayers, count: data.actions?.length ?? 0 },
  ] : [];
  const goBc = (id) => () => navigate(`/dashboard/business-case/workspace/${id}`);

  return (
    <Modal open={Boolean(person)} onClose={onClose} title={person ? `${person.name} · ${periodTitle(kind, period)}` : ""} maxWidth="max-w-4xl">
      {error ? <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : !data ? <Skeleton rows={5} /> : (
        <div className="flex flex-col gap-4">
          <p className="text-sm capitalize text-slate-600">{ROLE_LABEL(data.person.role)}{data.person.department ? ` · ${data.person.department}` : ""}{data.person.active ? "" : " · inactivo"}</p>
          {data.schedule ? (
            <div className="rounded-2xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-sm text-slate-700">
              <FiCalendar className="mr-1.5 inline text-sky-600" aria-hidden="true" />
              {data.schedule.months > 1 ? `Cronogramas de ${data.schedule.months} meses` : `Cronograma ${SCHEDULE_LABELS[data.schedule.status] || "registrado"}`}: visitó <b>{data.schedule.visited}</b> de <b>{data.schedule.targets}</b> clientes planificados{data.schedule.pct != null ? ` (${data.schedule.pct} %)` : ""}.
            </div>
          ) : null}
          <AnimatedTabs layoutId="team-detail-tabs" active={tab} onChange={setTab} tabs={tabs} />

          {tab === "meses" && !isMonth && <ByMonthList rows={data.by_month} onPickMonth={onPickMonth} />}

          {tab === "asistencia" && isMonth && (
            <DetailList items={data.attendance} empty="Sin marcaciones en el mes." render={(r) => (
              <li key={r.date} className="grid grid-cols-2 gap-x-3 gap-y-1 px-4 py-2.5 text-sm sm:grid-cols-[8rem_1fr_1fr_1fr_5rem]">
                <span className="col-span-2 font-medium capitalize text-slate-800 sm:col-span-1">{dayLabel(r.date)}</span>
                <span className="text-slate-600">Entrada <b className="text-slate-800">{timeLabel(r.entry_time)}</b></span>
                <span className="text-slate-600">Almuerzo {r.lunch_start_time ? `${timeLabel(r.lunch_start_time)}–${timeLabel(r.lunch_end_time)}` : "—"}</span>
                <span className="text-slate-600">Salida <b className={r.exit_time ? "text-slate-800" : "text-amber-700"}>{r.exit_time ? timeLabel(r.exit_time) : "sin marcar"}</b></span>
                <span className="text-right font-semibold tabular-nums text-slate-800">{r.hours != null ? `${nf(r.hours)} h` : "—"}</span>
              </li>
            )} />
          )}

          {tab === "visitas" && isMonth && (
            <DetailList items={visits} empty="Sin visitas registradas en el mes." render={(v) => {
              const mins = minutesBetween(v.from, v.to);
              return (
                <li key={v.key} className="px-4 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium capitalize text-slate-800">{dayLabel(v.date)}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${v.kind === "Cliente" ? "bg-indigo-50 text-indigo-700" : "bg-sky-50 text-sky-700"}`}>{v.kind}</span>
                    {v.planned ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Planificada</span> : null}
                    {v.status !== "visited" ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">En visita</span> : null}
                  </div>
                  <p className="mt-0.5 font-semibold text-slate-900">{v.name || "Sin nombre"}</p>
                  <p className="text-xs text-slate-600">{timeLabel(v.from)} – {v.to ? timeLabel(v.to) : "sin salida"}{mins != null && mins <= 600 ? ` · ${mins} min` : ""}{v.notes ? ` · ${v.notes}` : ""}</p>
                </li>
              );
            }} />
          )}

          {tab === "crm" && (data.crm_activities == null
            ? <EmptyIllustrated icon={FiActivity} tone="amber" title="CRM no disponible" description="El CRM no está activado en este entorno." />
            : (
              <DetailList items={data.crm_activities} empty="Sin actividades del CRM en el período." render={(a) => (
                <li key={a.id} className="px-4 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">{CRM_TYPE_LABELS[a.activity_type] || "Actividad"}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${a.status === "completed" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{CRM_STATUS_LABELS[a.status] || "Registrada"}</span>
                    <span className="text-xs text-slate-600">{dateTimeLabel(a.completed_at || a.scheduled_at)}</span>
                  </div>
                  <p className="mt-0.5 font-semibold text-slate-900">{a.subject || "Sin asunto"}</p>
                  {a.account_name || a.outcome ? <p className="text-xs text-slate-600">{[a.account_name, a.outcome].filter(Boolean).join(" · ")}</p> : null}
                </li>
              )} />
            ))}

          {tab === "bc" && (
            <div className="flex flex-col gap-4">
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Factibilidades que dio</p>
                <DetailList items={data.feasibility_decisions} empty="No decidió factibilidades en el período." render={(d) => (
                  <li key={d.id}>
                    <button type="button" onClick={goBc(d.id)} className="flex w-full items-start justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-slate-50">
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${d.is_feasible ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{d.is_feasible ? "Factible" : "No factible"}</span>
                          <span className="text-xs text-slate-600">{dateTimeLabel(d.decided_at)}</span>
                        </span>
                        <span className="mt-0.5 block font-semibold text-slate-900">{d.client_name || "Cliente sin nombre"}</span>
                        {!d.is_feasible && (d.fallback_offer_kind || d.notes) ? <span className="block text-xs text-slate-600">{[FALLBACK_LABELS[d.fallback_offer_kind], d.notes].filter(Boolean).join(" · ")}</span> : null}
                      </span>
                      <FiExternalLink className="mt-1 shrink-0 text-slate-400" aria-hidden="true" />
                    </button>
                  </li>
                )} />
              </div>
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Business Case que creó</p>
                <DetailList items={data.business_cases_created} empty="No creó Business Case en el período." render={(b) => (
                  <li key={b.id}>
                    <button type="button" onClick={goBc(b.id)} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-slate-50">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-slate-900">{b.client_name || "Cliente sin nombre"}</span>
                        <span className="text-xs text-slate-600">{dateTimeLabel(b.created_at)} · {FEASIBILITY_LABELS[b.feasibility_status] || "Sin decisión de factibilidad"}</span>
                      </span>
                      <FiExternalLink className="shrink-0 text-slate-400" aria-hidden="true" />
                    </button>
                  </li>
                )} />
              </div>
            </div>
          )}

          {tab === "otras" && <ActionsList actions={data.actions} />}
          {!isMonth && (tab === "crm" || tab === "bc" || tab === "otras") ? (
            <p className="text-xs text-slate-600">Se muestran los 300 registros más recientes del período. Para ver un mes completo, elige el mes en «Por mes».</p>
          ) : null}
        </div>
      )}
    </Modal>
  );
}

// ── Pestaña ──────────────────────────────────────────────────────────────
export default function TeamActivityTab({ reloadKey }) {
  const [kind, setKind] = useState("month");
  const [month, setMonth] = useState(() => ecNow().slice(0, 7));
  const [year, setYear] = useState(() => ecNow().slice(0, 4));
  const [department, setDepartment] = useState("");
  const [query, setQuery] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const period = kind === "month" ? month : kind === "year" ? year : "all";

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await getControlTeam({ period, department: department || undefined }));
    } catch {
      setError("No se pudo cargar la actividad del equipo. Intenta con «Actualizar».");
    } finally {
      setLoading(false);
    }
  }, [period, department]);

  useEffect(() => { load(); }, [load, reloadKey]);

  const people = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.people || []).filter((p) => !q || `${p.name} ${p.role} ${p.department || ""}`.toLowerCase().includes(q));
  }, [data, query]);

  const totals = useMemo(() => people.reduce((acc, p) => ({
    present: acc.present + (p.attendance.days_worked > 0 ? 1 : 0),
    visits: acc.visits + p.visits.prospect_visits + p.visits.client_visits,
    decisions: acc.decisions + p.business_case.decisions,
    feasible: acc.feasible + p.business_case.feasible,
    actions: acc.actions + (p.actions || []).reduce((s, a) => s + a.count, 0),
  }), { present: 0, visits: 0, decisions: 0, feasible: 0, actions: 0 }), [people]);

  const pickMonth = (m) => { setMonth(m); setKind("month"); };
  const years = data?.years?.length ? data.years : [Number(ecNow().slice(0, 4))];
  const wait = loading && !data;
  const fieldClass = "min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-100";

  return (
    <div className="flex flex-col gap-4 pb-24 sm:pb-0">
      <div className="flex flex-col gap-3 rounded-3xl border border-slate-200 bg-white p-4">
        <div className="sm:w-96">
          <AnimatedTabs layoutId="team-period-kind" active={kind} onChange={setKind} tabs={[{ key: "month", label: "Mes" }, { key: "year", label: "Año" }, { key: "all", label: "Todo" }]} />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[11rem_14rem_minmax(0,1fr)]">
          {kind === "month" ? (
            <label className="text-xs font-medium text-slate-600">
              Mes
              <input type="month" value={month} max={ecNow().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className={`mt-1 ${fieldClass}`} />
            </label>
          ) : kind === "year" ? (
            <label className="text-xs font-medium text-slate-600">
              Año
              <select value={year} onChange={(e) => setYear(e.target.value)} className={`mt-1 ${fieldClass}`}>
                {years.map((y) => <option key={y} value={String(y)}>{y}</option>)}
              </select>
            </label>
          ) : (
            <div className="text-xs font-medium text-slate-600">
              Período
              <p className="mt-1 flex min-h-10 items-center rounded-xl border border-slate-100 bg-slate-50 px-3 text-sm text-slate-700">Todo el historial</p>
            </div>
          )}
          <label className="text-xs font-medium text-slate-600">
            Área
            <select value={department} onChange={(e) => setDepartment(e.target.value)} className={`mt-1 ${fieldClass}`}>
              <option value="">Todas las áreas</option>
              {(data?.departments || []).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Buscar
            <span className="relative mt-1 block">
              <FiSearch className="absolute left-3 top-3 text-slate-400" size={15} aria-hidden="true" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nombre, rol o área" className={`${fieldClass} pl-9`} />
            </span>
          </label>
        </div>
      </div>

      {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile index={0} loading={wait} icon={FiUsers} tone="bg-sky-50 text-sky-600" label="Con marcaciones" value={totals.present} hint={`de ${people.length} personas`} />
        <StatTile index={1} loading={wait} icon={FiMapPin} tone="bg-indigo-50 text-indigo-600" label="Visitas" value={totals.visits} hint="A prospectos y clientes" />
        <StatTile index={2} loading={wait} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Factibilidades" value={totals.decisions} hint={`${totals.feasible} factibles`} />
        <StatTile index={3} loading={wait} icon={FiLayers} tone="bg-amber-50 text-amber-600" label="Acciones de otras áreas" value={totals.actions} hint="Servicio, Logística, TH, TI…" />
      </div>

      <SectionCard index={2} icon={FiUsers} tone="bg-sky-50 text-sky-600" title={`Por persona · ${periodTitle(data?.kind || kind, data?.period || period)}`} subtitle="Toca una persona para ver su detalle: mes a mes, marcaciones, visitas, CRM, Business Case y acciones en otras áreas.">
        <div className="p-3 sm:p-4">
          {wait ? <Skeleton /> : !people.length ? (
            <EmptyIllustrated icon={FiUsers} tone="slate" title={query || department ? "Nadie coincide con el filtro" : "Sin colaboradores"} description={query || department ? "Quita la búsqueda o elige «Todas las áreas»." : "No hay colaboradores activos en este período."} />
          ) : (
            <ul className="flex flex-col gap-2">
              {people.map((p, i) => <PersonRow key={p.user_id} p={p} index={i} onOpen={setSelected} />)}
            </ul>
          )}
        </div>
      </SectionCard>

      <PersonDetail person={selected} kind={kind} period={period} onClose={() => setSelected(null)} onPickMonth={pickMonth} />
    </div>
  );
}
