import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  FiAlertCircle,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiChevronDown,
  FiClock,
  FiMapPin,
  FiRefreshCw,
  FiRepeat,
  FiUsers,
  FiX,
} from "react-icons/fi";
import Modal from "../../../core/ui/components/Modal";
import Button from "../../../core/ui/components/Button";
import ScheduleStatusBadge from "../components/schedules/ScheduleStatusBadge";
import {
  CoverageBar,
  CoverageRing,
  groupVisitsByTarget,
  resolveCoverage,
  timeRange,
} from "../components/schedules/scheduleCoverage";
import { EmptyIllustrated, fadeUp } from "../../../core/ui/components/PageKit";
import useScheduleApproval from "../hooks/useScheduleApproval";
import {
  WORKSPACE_2COL_CLASS,
  WORKSPACE_SIDEBAR_CLASS,
  WORKSPACE_MAIN_CLASS,
} from "../../../core/ui/workspaceLayout";
import { fetchScheduleDetail } from "../../../core/api/schedulesApi";
import { useUI } from "../../../core/ui/useUI";

// ── Helpers ────────────────────────────────────────────────────────────────────

const MONTHS = [
  "Enero","Febrero","Marzo","Abril","Mayo","Junio",
  "Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre",
];
const monthLabel = (month, year) =>
  `${MONTHS[(Number(month) || 1) - 1]} ${year}`;

const formatDate = (dateStr) => {
  if (!dateStr) return "";
  const [y, m, d] = String(dateStr).slice(0, 10).split("-");
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  return date.toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" });
};

const formatShort = (dateStr) => {
  if (!dateStr) return "";
  const [y, m, d] = String(dateStr).slice(0, 10).split("-");
  return new Date(Number(y), Number(m) - 1, Number(d)).toLocaleDateString("es-EC", { weekday: "short", day: "numeric", month: "short" });
};

const getWeekOfMonth = (dateStr) => {
  const dayOfMonth = Number(String(dateStr || "").slice(8, 10));
  return dayOfMonth ? Math.ceil(dayOfMonth / 7) : null;
};

const initials = (name = "") =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("");

const pct = (ratio) => (ratio == null ? null : Math.round(ratio * 100));

const inputCls =
  "w-full rounded-xl border border-[#D1D5DB] bg-white px-3 py-2.5 text-sm text-[#1F2937] outline-none transition-colors focus:border-[#2563EB] focus:ring-2 focus:ring-[#0EA5E9]/20 disabled:bg-[#F9FAFB]";
const labelCls = "block mb-1 text-[12px] font-medium text-[#1F2937] tracking-[0.01em]";

const VISIT_STATUS_CLS = {
  visited: "bg-emerald-50 text-emerald-700",
  skipped: "bg-rose-50 text-rose-600",
  in_visit: "bg-blue-50 text-blue-700",
  pending: "bg-slate-100 text-slate-500",
};
const VISIT_STATUS_LABELS = { visited: "Visitado", skipped: "Omitido", in_visit: "En visita", pending: "Pendiente" };

// ── Modal: Rechazar ────────────────────────────────────────────────────────────

const RejectModal = ({ open, onClose, onSubmit, busy, schedule }) => {
  const [notes, setNotes] = useState("");
  useEffect(() => { if (open) setNotes(""); }, [open]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!notes.trim()) return;
    await onSubmit(notes.trim());
  };

  return (
    <Modal open={open} onClose={onClose} title="Rechazar cronograma" maxWidth="max-w-md">
      {schedule && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl bg-rose-50 px-3 py-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-rose-500 ring-1 ring-rose-100"><FiCalendar size={16} /></span>
          <div>
            <p className="text-xs font-semibold text-rose-700">{schedule.user_name || schedule.user_email}</p>
            <p className="text-xs text-rose-600">{monthLabel(schedule.month, schedule.year)}</p>
          </div>
        </div>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label className={labelCls}>
            Motivo de rechazo <span className="text-[#DC2626]">*</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={4}
            placeholder="Explica al asesor los motivos del rechazo y qué debe corregir"
            className={inputCls}
            autoFocus
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button type="submit" variant="danger" disabled={busy || !notes.trim()}>
            {busy ? <FiRefreshCw size={14} className="animate-spin" /> : <FiX size={14} />}
            Rechazar cronograma
          </Button>
        </div>
      </form>
    </Modal>
  );
};

// ── UserCard (sidebar) ─────────────────────────────────────────────────────────

const UserCard = ({ group, selected, onClick }) => {
  const ini = initials(group.userName);
  const hasPending = group.pendingCount > 0;
  const latest = group.latestApproved;

  return (
    <motion.button
      layout
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.98 }}
      className={`relative w-full cursor-pointer overflow-hidden rounded-2xl border px-3 py-3 text-left transition-colors ${
        selected
          ? "border-blue-200 bg-gradient-to-br from-sky-50 to-indigo-50 shadow-sm"
          : "border-slate-200 bg-white hover:border-sky-200 hover:bg-sky-50/40"
      }`}
    >
      {selected && <motion.span layoutId="advisor-selected" className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-blue-600" />}
      <div className="flex items-center gap-3">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
            selected ? "bg-blue-600 text-white" : "bg-gradient-to-br from-sky-100 to-indigo-100 text-blue-700"
          }`}
        >
          {ini || "?"}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-800">{group.userName}</p>
          <p className="text-[11px] text-slate-500">
            {group.schedules.length} cronograma{group.schedules.length !== 1 ? "s" : ""}
            {hasPending ? ` · ${group.pendingCount} por revisar` : ""}
          </p>
        </div>
        {hasPending && (
          <span className="relative ml-auto flex shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-300 opacity-60" />
            <span className="relative rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">{group.pendingCount}</span>
          </span>
        )}
      </div>
      {latest && latest.targets_count > 0 && (
        <div className="mt-2.5">
          <div className="mb-1 flex justify-between text-[10px] text-slate-500">
            <span>{MONTHS[(Number(latest.month) || 1) - 1]}: {latest.targets_visited} de {latest.targets_count} clientes</span>
            <span className="font-semibold text-slate-700">{pct(latest.efficiency_ratio)}%</span>
          </div>
          <CoverageBar ratio={latest.efficiency_ratio} />
        </div>
      )}
    </motion.button>
  );
};

// ── Plan del mes por cliente ───────────────────────────────────────────────────

// Un cliente planificado en varias semanas aparece una vez, con sus semanas:
// si ya se visito en la semana 1, su repeticion de la semana 3 no se ve como pendiente.
const VisitsList = ({ visits, unexpectedClients }) => {
  const reduce = useReducedMotion();
  const targets = useMemo(
    () => groupVisitsByTarget(visits || []).sort((a, b) => String(a.plannedDates[0]).localeCompare(String(b.plannedDates[0]))),
    [visits],
  );

  if (!targets.length && !unexpectedClients?.length) {
    return (
      <EmptyIllustrated icon={FiCalendar} accents={[FiMapPin]} tone="slate" title="Sin visitas en este cronograma" />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2 md:grid-cols-2">
        {targets.map((t, i) => {
          const weeks = [...new Set(t.plannedDates.map(getWeekOfMonth).filter(Boolean))];
          return (
            <motion.div
              key={t.key}
              {...fadeUp(reduce, Math.min(i, 8))}
              className={`flex items-start gap-3 rounded-2xl border bg-white p-3 ${t.visited ? "border-emerald-100" : "border-slate-200"}`}
            >
              <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${t.visited ? "bg-emerald-50 text-emerald-600" : "bg-sky-50 text-sky-600"}`}>
                {t.visited ? <FiCheck size={15} /> : <FiMapPin size={15} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-800">{t.name}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {weeks.map((w) => (
                    <span key={w} className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700">Semana {w}</span>
                  ))}
                  {t.plannedDates.length > 1 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] text-indigo-700"><FiRepeat size={9} /> {t.plannedDates.length} fechas</span>
                  )}
                  {t.status && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${VISIT_STATUS_CLS[t.status] || VISIT_STATUS_CLS.pending}`}>
                      {VISIT_STATUS_LABELS[t.status] || t.status}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {t.visited
                    ? `Visitado el ${formatShort(t.visitDate)}${t.hora_entrada && t.hora_salida ? ` · ${timeRange(t.hora_entrada, t.hora_salida)}` : ""}${t.duracion_minutos ? ` (${t.duracion_minutos} min)` : ""}`
                    : `${t.city ? `${t.city} · ` : ""}${t.plannedDates.map(formatShort).join(", ")}`}
                </p>
                {t.justification && (
                  <p className="mt-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] text-amber-700">Justificación: {t.justification}</p>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>

      {unexpectedClients?.length > 0 && (
        <>
          <p className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-600">
            <FiAlertCircle size={12} /> Visitas no planificadas
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            {unexpectedClients.map((v) => (
              <div key={v.id} className="flex items-center gap-3 rounded-2xl border border-amber-100 bg-amber-50/60 p-3">
                <FiAlertCircle size={14} className="shrink-0 text-amber-500" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-800">{v.client_name || `Cliente #${v.client_request_id}`}</p>
                  <p className="text-[11px] text-slate-500">{formatShort(v.visit_date)}</p>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

// ── ScheduleRow (tarjeta desplegable del expediente) ───────────────────────────

const ScheduleRow = ({ schedule, expanded, onToggle, onApprove, onReject, busy }) => {
  const [detail, setDetail]   = useState(null);
  const [loading, setLoading] = useState(false);
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!expanded || detail) return;
    setLoading(true);
    fetchScheduleDetail(schedule.id)
      .then(setDetail)
      .catch(() => setDetail(null))
      .finally(() => setLoading(false));
  }, [expanded, schedule.id, detail]);

  const visits            = Array.isArray(detail?.visits) ? detail.visits : [];
  const unexpectedClients = Array.isArray(detail?.unexpected_client_visits) ? detail.unexpected_client_visits : [];
  const visitCount        = Number(schedule.visits_count || visits.length);
  // Cumplimiento por cliente del mes (antes: visitas por fila, castigaba repetir ciudad).
  const coverage          = resolveCoverage(detail || { ...schedule, visits: undefined });
  const isPending         = schedule.status === "pending_approval";
  const showCoverage      = schedule.status === "approved" && coverage.targets > 0;

  return (
    <motion.div layout className={`overflow-hidden rounded-3xl border bg-white transition-shadow ${expanded ? "border-blue-200 shadow-sm" : "border-slate-200"}`}>
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}
        className="w-full cursor-pointer px-4 py-3.5 text-left transition-colors hover:bg-sky-50/40"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isPending ? "bg-amber-50 text-amber-600" : "bg-sky-50 text-sky-600"}`}>
              {isPending ? <FiClock size={17} /> : <FiCalendar size={17} />}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-800">{monthLabel(schedule.month, schedule.year)}</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <ScheduleStatusBadge status={schedule.status} size="xs" />
                {schedule.submitted_at && (
                  <span className="text-[11px] text-slate-500">Enviado {formatDate(schedule.submitted_at)}</span>
                )}
                {visitCount > 0 && (
                  <span className="text-[11px] text-slate-500">
                    {coverage.targets ? `${coverage.targets} clientes · ` : ""}{visitCount} visitas
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {showCoverage && (
              <div className="hidden w-36 sm:block">
                <div className="mb-1 flex justify-between text-[10px] text-slate-500">
                  <span>{coverage.visited}/{coverage.targets} visitados</span>
                  <span className="font-semibold text-slate-700">{pct(coverage.ratio)}%</span>
                </div>
                <CoverageBar ratio={coverage.ratio} />
              </div>
            )}
            {isPending && (
              <>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onReject(); }}
                  disabled={busy}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:border-rose-200 hover:bg-rose-50 disabled:opacity-50"
                >
                  <FiX size={12} /> Rechazar
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onApprove(); }}
                  disabled={busy}
                  className="flex items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 active:scale-[0.97] disabled:opacity-50"
                >
                  <FiCheck size={12} /> Aprobar
                </button>
              </>
            )}
            <motion.span animate={{ rotate: expanded ? 180 : 0 }} className="text-slate-400">
              <FiChevronDown size={16} />
            </motion.span>
          </div>
        </div>

        {schedule.rejection_reason && (
          <div className="mt-2 flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2">
            <FiAlertCircle size={12} className="mt-0.5 shrink-0 text-rose-500" />
            <p className="text-[11px] text-rose-600">
              <span className="font-semibold">Motivo rechazo: </span>{schedule.rejection_reason}
            </p>
          </div>
        )}
        {schedule.notes && !schedule.rejection_reason && (
          <p className="mt-1.5 text-[11px] text-slate-500">Notas: {schedule.notes}</p>
        )}
        {schedule.reviewed_by_email && (
          <p className="mt-0.5 text-[11px] text-slate-500">Revisado por {schedule.reviewed_by_email}</p>
        )}
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="body"
            initial={reduce ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduce ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden"
          >
            <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-4">
              {detail?.general_justification && (
                <div className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-700">
                  Justificación del asesor: {detail.general_justification}
                </div>
              )}
              {showCoverage && detail && (
                <p className="mb-3 flex items-center gap-2 rounded-xl bg-sky-50 px-3 py-2 text-[11px] text-sky-800">
                  <FiCheckCircle size={13} className="shrink-0" />
                  {coverage.visited} de {coverage.targets} clientes visitados. Se mide por cliente del mes: si una ciudad se repite en varias semanas, basta una visita.
                </p>
              )}
              {loading ? (
                <div className="grid gap-2 md:grid-cols-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-100" />
                  ))}
                </div>
              ) : (
                <VisitsList visits={visits} unexpectedClients={unexpectedClients} />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

// ── UserExpediente (panel principal) ───────────────────────────────────────────

const UserExpediente = ({ group, onApprove, onReject, busy }) => {
  const [expandedId, setExpandedId] = useState(null);
  const reduce = useReducedMotion();

  const sorted = useMemo(
    () => [...group.schedules].sort((a, b) => {
      if (a.year !== b.year) return Number(b.year) - Number(a.year);
      return Number(b.month) - Number(a.month);
    }),
    [group.schedules],
  );

  useEffect(() => {
    const firstPending = sorted.find((s) => s.status === "pending_approval");
    setExpandedId(firstPending?.id || sorted[0]?.id || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group.userId]);

  const ini = initials(group.userName);
  const latest = group.latestApproved;

  return (
    <div className="flex h-full flex-col">
      <motion.div {...fadeUp(reduce)} className="relative overflow-hidden border-b border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 px-5 py-4">
        <div className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-sky-200/40 blur-3xl" aria-hidden="true" />
        <div className="relative flex flex-wrap items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-100 to-blue-200 text-sm font-bold text-blue-700 ring-4 ring-white">
            {ini || "?"}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-700">Expediente del asesor</p>
            <h2 className="text-lg font-semibold text-slate-900">{group.userName}</h2>
            <p className="text-xs text-slate-500">
              {group.schedules.length} cronograma{group.schedules.length !== 1 ? "s" : ""}
              {group.pendingCount > 0
                ? ` · ${group.pendingCount} pendiente${group.pendingCount !== 1 ? "s" : ""} de aprobación`
                : " · todo al día"}
            </p>
          </div>
          {latest && latest.targets_count > 0 && (
            <div className="flex items-center gap-3 rounded-2xl bg-white/80 px-3 py-2 ring-1 ring-slate-100">
              <CoverageRing ratio={latest.efficiency_ratio} size={60} stroke={7} />
              <div className="text-[11px] text-slate-500">
                <p className="font-semibold text-slate-700">{monthLabel(latest.month, latest.year)}</p>
                <p>{latest.targets_visited} de {latest.targets_count} clientes</p>
              </div>
            </div>
          )}
        </div>
      </motion.div>

      <div className="flex-1 overflow-y-auto bg-slate-50/60 p-4 lg:p-5">
        {sorted.length === 0 ? (
          <EmptyIllustrated icon={FiCalendar} accents={[FiMapPin]} tone="slate" title="Sin cronogramas registrados" />
        ) : (
          <div className="flex flex-col gap-3">
            {sorted.map((s) => (
              <ScheduleRow
                key={s.id}
                schedule={s}
                expanded={expandedId === s.id}
                onToggle={() => setExpandedId(expandedId === s.id ? null : s.id)}
                onApprove={() => onApprove(s)}
                onReject={() => onReject(s)}
                busy={busy}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ── Página ─────────────────────────────────────────────────────────────────────

const AprobacionCronogramas = () => {
  const { teamSchedules, analytics, loading, error, approve, reject, loadPending, loadTeamSchedules } =
    useScheduleApproval();
  const { showToast } = useUI();

  const [selectedUserId, setSelectedUserId] = useState(null);
  const [actionSchedule, setActionSchedule] = useState(null);
  const [modalReject,    setModalReject]    = useState(false);
  const [busy,           setBusy]           = useState("");

  useEffect(() => {
    loadPending();
    loadTeamSchedules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const userGroups = useMemo(() => {
    const map = {};
    teamSchedules.forEach((s) => {
      const key = s.user_id || s.user_email;
      if (!map[key]) {
        map[key] = {
          userId: s.user_id || s.user_email,
          userEmail: s.user_email,
          userName: s.user_name || s.user_email || "Usuario",
          schedules: [],
          pendingCount: 0,
          latestApproved: null,
        };
      }
      const group = map[key];
      group.schedules.push(s);
      if (s.status === "pending_approval") group.pendingCount++;
      const isNewer = (a, b) => Number(a.year) * 12 + Number(a.month) > Number(b.year) * 12 + Number(b.month);
      if (s.status === "approved" && (!group.latestApproved || isNewer(s, group.latestApproved))) group.latestApproved = s;
    });
    return Object.values(map).sort(
      (a, b) => b.pendingCount - a.pendingCount || a.userName.localeCompare(b.userName),
    );
  }, [teamSchedules]);

  const selectedGroup = useMemo(
    () => userGroups.find((g) => g.userId === selectedUserId) || null,
    [userGroups, selectedUserId],
  );

  useEffect(() => {
    if (!selectedUserId && userGroups.length > 0) {
      setSelectedUserId(userGroups[0].userId);
    }
  }, [userGroups, selectedUserId]);

  const totalPending = useMemo(
    () => userGroups.reduce((acc, g) => acc + g.pendingCount, 0),
    [userGroups],
  );

  const handleApprove = useCallback(async (schedule) => {
    if (!schedule) return;
    setBusy("approve");
    try {
      await approve(schedule.id);
      showToast("Cronograma aprobado", "success");
      await loadTeamSchedules();
    } catch (err) {
      showToast(err.message || "No se pudo aprobar", "error");
    } finally {
      setBusy("");
    }
  }, [approve, loadTeamSchedules, showToast]);

  const handleReject = useCallback(async (notes) => {
    if (!actionSchedule) return;
    setBusy("reject");
    try {
      await reject(actionSchedule.id, notes);
      setModalReject(false);
      setActionSchedule(null);
      showToast("Cronograma rechazado", "success");
      await loadTeamSchedules();
    } catch (err) {
      showToast(err.message || "No se pudo rechazar", "error");
    } finally {
      setBusy("");
    }
  }, [actionSchedule, reject, loadTeamSchedules, showToast]);

  const openReject = useCallback((schedule) => {
    setActionSchedule(schedule);
    setModalReject(true);
  }, []);

  return (
    <>
      <div className={WORKSPACE_2COL_CLASS}>
        <aside className={`${WORKSPACE_SIDEBAR_CLASS} col-span-12 lg:col-span-4`}>
          <div className="sticky top-0 z-10 border-b border-slate-100 bg-gradient-to-b from-sky-50 to-white px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-blue-600 shadow-sm ring-1 ring-sky-100">
                  <FiUsers size={16} />
                </span>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-sky-700">Cronogramas</p>
                  <h1 className="text-sm font-semibold text-slate-800">Asesores comerciales</h1>
                  <p className="text-[11px] text-slate-500">
                    {userGroups.length} asesor{userGroups.length !== 1 ? "es" : ""}
                    {totalPending > 0 ? ` · ${totalPending} por revisar` : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { loadPending(); loadTeamSchedules(); }}
                disabled={loading}
                title="Actualizar"
                className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition-colors hover:bg-sky-50 disabled:opacity-50"
              >
                <FiRefreshCw size={13} className={loading ? "animate-spin" : ""} />
              </button>
            </div>

            {analytics?.byStatus && (
              <div className="mt-3 grid grid-cols-3 gap-2">
                {[
                  { label: "Pendientes", val: analytics.byStatus.pending_approval || 0, icon: FiClock, cls: "bg-amber-50 text-amber-600" },
                  { label: "Aprobados",  val: analytics.byStatus.approved || 0, icon: FiCheckCircle, cls: "bg-emerald-50 text-emerald-600" },
                  { label: "Rechazados", val: analytics.byStatus.rejected || 0, icon: FiX, cls: "bg-rose-50 text-rose-500" },
                ].map((s) => (
                  <div key={s.label} className="flex items-center gap-2 rounded-xl bg-white px-2 py-2 ring-1 ring-slate-100">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${s.cls}`}><s.icon size={13} /></span>
                    <div className="leading-tight">
                      <p className="text-sm font-bold text-slate-800">{s.val}</p>
                      <p className="text-[9px] text-slate-500">{s.label}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-3">
            {loading && !userGroups.length && (
              <div className="flex flex-col gap-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-100" />
                ))}
              </div>
            )}
            {!loading && !userGroups.length && (
              <EmptyIllustrated icon={FiUsers} accents={[FiCalendar]} tone="slate" title="Sin cronogramas en el equipo" />
            )}
            {error && <p className="mt-2 text-xs text-[#DC2626]">{error}</p>}
            <div className="flex flex-col gap-2">
              {userGroups.map((group) => (
                <UserCard
                  key={group.userId}
                  group={group}
                  selected={selectedUserId === group.userId}
                  onClick={() => setSelectedUserId(group.userId)}
                />
              ))}
            </div>
          </div>
        </aside>

        <main className={`${WORKSPACE_MAIN_CLASS} col-span-12 lg:col-span-8`}>
          {!selectedGroup ? (
            <div className="flex h-full items-center justify-center">
              <EmptyIllustrated
                icon={FiUsers}
                accents={[FiCalendar, FiMapPin]}
                tone="sky"
                title="Selecciona un asesor"
                description="Elige un asesor del panel izquierdo para revisar sus cronogramas y su avance de visitas."
              />
            </div>
          ) : (
            <UserExpediente
              key={selectedGroup.userId}
              group={selectedGroup}
              onApprove={handleApprove}
              onReject={openReject}
              busy={Boolean(busy)}
            />
          )}
        </main>
      </div>

      <RejectModal
        open={modalReject}
        onClose={() => { if (!busy) { setModalReject(false); setActionSchedule(null); } }}
        onSubmit={handleReject}
        busy={busy === "reject"}
        schedule={actionSchedule}
      />
    </>
  );
};

export default AprobacionCronogramas;
