import React, { useCallback, useEffect, useState } from "react";
import { animate, motion, useReducedMotion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
  FiAlertTriangle, FiAward, FiBarChart2, FiBriefcase, FiCalendar, FiCheckCircle, FiChevronRight,
  FiClipboard, FiClock, FiCoffee, FiEdit3, FiFileText, FiHeart, FiRefreshCw, FiUserPlus, FiUsers,
} from "react-icons/fi";

import { DashboardLayout } from "../../core/ui/layouts/DashboardLayout";
import IconIllustration from "../../core/ui/components/IconIllustration";
import { getCollaboratorStats } from "../../core/api/collaboratorsApi";
import { getPersonnelRequestStats } from "../../core/api/personnelRequestsApi";
import LifecycleRail from "./components/command-center/LifecycleRail";
import {
  getAttendanceNonCompliance,
  getAttendanceRegularizationsPanel,
  scheduleAttendanceFollowUpMeeting,
} from "../../core/api/attendanceApi";

const BASE = "/dashboard/talento-humano";

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
};
const initials = (name = "") => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "?";
const fmtDay = (v) => {
  const d = new Date(`${String(v || "").slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "--" : d.toLocaleDateString("es-EC", { weekday: "short", day: "2-digit", month: "short" });
};
const n = (v) => Number(v || 0) || 0;

function CountUp({ value }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  useEffect(() => {
    if (reduce) return setShown(value);
    const controls = animate(0, value, { duration: 0.8, ease: "easeOut", onUpdate: (v) => setShown(Math.round(v)) });
    return () => controls.stop();
  }, [value, reduce]);
  return <>{shown}</>;
}

const fade = (reduce, i = 0) => ({
  initial: reduce ? false : { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.35, delay: reduce ? 0 : i * 0.05 },
});

function KpiCard({ icon: Icon, label, value, hint, tone, onClick, index }) {
  const reduce = useReducedMotion();
  const attention = value > 0;
  return (
    <motion.button
      type="button"
      onClick={onClick}
      {...fade(reduce, index)}
      whileHover={reduce ? undefined : { y: -3 }}
      className="group flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-slate-300 hover:shadow-md"
    >
      <div className="flex items-center justify-between">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}><Icon size={18} /></span>
        {attention ? (
          <span className="relative flex h-2.5 w-2.5">
            {!reduce && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60" />}
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-500" />
          </span>
        ) : (
          <FiCheckCircle className="text-emerald-500" size={16} />
        )}
      </div>
      <div>
        <p className="text-3xl font-semibold tracking-tight text-slate-900"><CountUp value={value} /></p>
        <p className="text-sm font-medium text-slate-700">{label}</p>
        <p className="mt-0.5 text-xs text-slate-500">{hint}</p>
      </div>
      <span className="mt-auto inline-flex items-center gap-1 text-xs font-semibold text-blue-600 opacity-80 transition group-hover:gap-2 group-hover:opacity-100">
        Ver detalle <FiChevronRight size={13} />
      </span>
    </motion.button>
  );
}

function QuickLink({ icon: Icon, title, description, tone, onClick, index }) {
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      onClick={onClick}
      {...fade(reduce, index)}
      whileHover={reduce ? undefined : { y: -2 }}
      className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-slate-300 hover:shadow-sm"
    >
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition group-hover:scale-110 ${tone}`}><Icon size={19} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        <span className="block truncate text-xs text-slate-500">{description}</span>
      </span>
      <FiChevronRight className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500" />
    </motion.button>
  );
}

const TalentoDashboard = () => {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({});
  const [nonComplianceRows, setNonComplianceRows] = useState([]);
  const [nonComplianceDays, setNonComplianceDays] = useState(7);
  const [meetingDateByUser, setMeetingDateByUser] = useState({});
  const [meetingTimeByUser, setMeetingTimeByUser] = useState({});
  const [schedulingUserId, setSchedulingUserId] = useState(null);

  const loadNonCompliance = useCallback(async (days) => {
    const response = await getAttendanceNonCompliance(days);
    setNonComplianceRows(Array.isArray(response?.data) ? response.data : []);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    // Cada fuente es independiente: si una falla, el resto del inicio igual se muestra.
    const [collab, requests, regs] = await Promise.allSettled([
      getCollaboratorStats(),
      getPersonnelRequestStats(),
      getAttendanceRegularizationsPanel({}),
      loadNonCompliance(nonComplianceDays),
    ]);
    // La API responde { ok, data }: antes se leia el sobre y colaboradores/fichas/certificaciones salian en 0
    const c = collab.status === "fulfilled" ? collab.value?.data || {} : {};
    const r = requests.status === "fulfilled" ? requests.value?.data || {} : {};
    const g = regs.status === "fulfilled" ? regs.value?.data?.summary || {} : {};
    setStats({
      regularizations: n(g.pending_entries) + n(g.formal_pending),
      openVacancies: n(r.aprobadas) + n(r.en_proceso),
      requestsToReview: n(r.pendientes) + n(r.en_revision),
      urgent: n(r.urgentes),
      pendingReview: n(c.pending_review),
      totalCollaborators: n(c.total),
      avgCompletion: n(c.avg_completion),
      certExpired: n(c.certifications_expired),
      certExpiring: n(c.certifications_expiring_soon),
    });
    if ([collab, requests, regs].some((x) => x.status === "rejected")) {
      toast.error("Parte del panel no se pudo cargar.");
    }
    setLoading(false);
  }, [loadNonCompliance, nonComplianceDays]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleScheduleMeeting = useCallback(async (row) => {
    if (!row?.user_id) return;
    const selectedDate = meetingDateByUser[row.user_id] || String(row.date || "").slice(0, 10);
    const selectedTime = meetingTimeByUser[row.user_id] || "09:30";
    setSchedulingUserId(row.user_id);
    try {
      const res = await scheduleAttendanceFollowUpMeeting(row.user_id, {
        date: selectedDate,
        start_time: selectedTime,
        duration_minutes: 30,
        reason: `Seguimiento por incumplimiento de horario: ${row.breach_label || "Incumplimiento"}`,
        breach_date: row.date,
        breach_type: row.breach_type,
      });
      toast.success(res?.message || "Reunión agendada correctamente");
      await loadNonCompliance(nonComplianceDays);
    } catch (err) {
      toast.error(err?.response?.data?.message || "No se pudo agendar la reunión");
    } finally {
      setSchedulingUserId(null);
    }
  }, [loadNonCompliance, meetingDateByUser, meetingTimeByUser, nonComplianceDays]);

  const pendingTotal = n(stats.regularizations) + n(stats.requestsToReview) + nonComplianceRows.length;
  const today = new Date().toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long" });

  const kpis = [
    { icon: FiClock, label: "Regularizaciones", value: n(stats.regularizations), hint: "Entradas y salidas por corregir", tone: "bg-amber-100 text-amber-700", to: `${BASE}/asistencia-reportes?regularizaciones=1` },
    { icon: FiClipboard, label: "Solicitudes de personal", value: n(stats.requestsToReview), hint: stats.urgent ? `${stats.urgent} urgente(s)` : "Pendientes o en revisión", tone: "bg-rose-100 text-rose-700", to: `${BASE}/workspace-personal` },
    { icon: FiBriefcase, label: "Vacantes abiertas", value: n(stats.openVacancies), hint: "Comparte su enlace de postulación", tone: "bg-sky-100 text-sky-700", to: `${BASE}/workspace-personal` },
    { icon: FiEdit3, label: "Fichas por actualizar", value: n(stats.pendingReview), hint: `Completitud promedio ${n(stats.avgCompletion)} %`, tone: "bg-violet-100 text-violet-700", to: `${BASE}/colaboradores` },
    { icon: FiAward, label: "Certificaciones", value: n(stats.certExpired) + n(stats.certExpiring), hint: `${n(stats.certExpired)} vencidas · ${n(stats.certExpiring)} por vencer`, tone: "bg-emerald-100 text-emerald-700", to: `${BASE}/reporte-documentacion` },
  ];

  const links = [
    { icon: FiUsers, title: "Colaboradores", description: "Fichas, documentos y desvinculación", tone: "bg-blue-50 text-blue-600", to: `${BASE}/colaboradores` },
    { icon: FiUserPlus, title: "Selección de personal", description: "Vacantes, postulantes y pipeline", tone: "bg-sky-50 text-sky-600", to: `${BASE}/workspace-personal` },
    { icon: FiCalendar, title: "Permisos y vacaciones", description: "Aprobaciones y saldos", tone: "bg-teal-50 text-teal-600", to: `${BASE}/permisos` },
    { icon: FiBarChart2, title: "Asistencia y reportes", description: "Marcaciones, actas y mapa en vivo", tone: "bg-purple-50 text-purple-600", to: `${BASE}/asistencia-reportes` },
    { icon: FiClipboard, title: "Solicitudes", description: "Todas las solicitudes del área", tone: "bg-orange-50 text-orange-600", to: `${BASE}/solicitudes` },
    { icon: FiFileText, title: "Reporte de documentación", description: "Documentos y certificaciones", tone: "bg-indigo-50 text-indigo-600", to: `${BASE}/reporte-documentacion` },
  ];

  return (
    <DashboardLayout includeWidgets={false}>
      <div className="space-y-6">
        {/* Bienvenida ilustrada */}
        <motion.section
          {...fade(reduce)}
          className="relative overflow-hidden rounded-3xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 px-6 py-6 text-slate-800 sm:px-8"
        >
          <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-sky-200/50 blur-3xl" aria-hidden="true" />
          <div className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-indigo-100/60 blur-3xl" aria-hidden="true" />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
            <IconIllustration icon={FiUsers} accents={[FiHeart, FiCalendar, FiAward]} tone="sky" size="lg" className="self-center" />
            <div className="min-w-0 flex-1 text-left">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">{today}</p>
              <h1 className="mt-1 text-2xl font-semibold text-slate-900 sm:text-3xl">{greeting()}, equipo de Talento Humano</h1>
              <p className="mt-1 text-sm text-slate-600">
                {loading
                  ? "Revisando lo que necesita tu atención…"
                  : pendingTotal > 0
                    ? `Hay ${pendingTotal} pendiente(s) por atender en Talento Humano.`
                    : "Todo al día. ¡Buen trabajo!"}
              </p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {n(stats.totalCollaborators) > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-100 bg-white px-3 py-1 text-slate-700"><FiUsers size={12} /> {n(stats.totalCollaborators)} colaboradores</span>
                )}
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-100 bg-white px-3 py-1 text-slate-700"><FiBriefcase size={12} /> {n(stats.openVacancies)} vacantes abiertas</span>
              </div>
            </div>
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 self-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              <FiRefreshCw className={loading ? "animate-spin" : ""} size={14} /> Actualizar
            </button>
          </div>
        </motion.section>

        {/* Ciclo laboral: el mismo recorrido del centro de colaboradores, de la solicitud a la salida */}
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">Ciclo laboral</h2>
          <LifecycleRail
            active={null}
            counts={{
              requests: loading ? undefined : n(stats.requestsToReview) + n(stats.openVacancies),
              collaborators: loading ? undefined : n(stats.totalCollaborators),
            }}
            onChange={(view) =>
              navigate(`/dashboard/talento-humano/command-center/${{ requests: "solicitudes", collaborators: "colaboradores", offboarding: "desvinculacion" }[view]}`)
            }
          />
        </section>

        {/* Por atender */}
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">Por atender</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {kpis.map((k, i) => (
              <KpiCard key={k.label} {...k} index={i} onClick={() => navigate(k.to)} />
            ))}
          </div>
        </section>

        <div className="grid items-start gap-6 xl:grid-cols-[1.6fr_1fr]">
          {/* Incumplimientos */}
          <motion.section {...fade(reduce, 2)} className="rounded-3xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600"><FiAlertTriangle size={18} /></span>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold text-slate-900">Incumplimientos de horario</h2>
                <p className="text-xs text-slate-500">Atrasos sin justificar y almuerzos de más de 60 minutos.</p>
              </div>
              <div className="flex gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Periodo">
                {[3, 7, 14, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setNonComplianceDays(d)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${nonComplianceDays === d ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                  >
                    {d} d
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="flex h-48 items-center justify-center"><FiRefreshCw className="animate-spin text-slate-300" size={22} /></div>
            ) : nonComplianceRows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                <IconIllustration icon={FiCheckCircle} accents={[FiClock, FiCoffee]} tone="emerald" size="sm" />
                <p className="text-sm font-semibold text-slate-800">Sin incumplimientos</p>
                <p className="text-xs text-slate-500">Nadie incumplió el horario en los últimos {nonComplianceDays} días.</p>
              </div>
            ) : (
              <ul className="max-h-[480px] divide-y divide-slate-100 overflow-y-auto">
                {nonComplianceRows.map((row, i) => {
                  const isLunch = String(row.breach_type || "").includes("lunch") || Boolean(row.lunch_minutes);
                  return (
                    <motion.li
                      key={`${row.user_id}-${row.date}-${row.breach_type}`}
                      {...fade(reduce, Math.min(i, 8))}
                      className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">{initials(row.fullname)}</span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{row.fullname || "Sin nombre"}</p>
                          <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                            <span>{row.department_name || "Sin departamento"}</span>
                            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${isLunch ? "bg-orange-50 text-orange-700" : "bg-rose-50 text-rose-700"}`}>
                              {isLunch ? <FiCoffee size={11} /> : <FiClock size={11} />}
                              {row.breach_label || "Incumplimiento"}
                              {row.late_minutes ? ` · ${row.late_minutes} min` : row.lunch_minutes ? ` · ${row.lunch_minutes} min` : ""}
                            </span>
                            <span>{fmtDay(row.date)}</span>
                          </p>
                        </div>
                      </div>
                      {row.follow_up_meeting ? (
                        <span className="inline-flex items-center gap-1.5 self-start rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 lg:self-center">
                          <FiCheckCircle size={13} /> Reunión {fmtDay(row.follow_up_meeting.meeting_date)} {row.follow_up_meeting.start_time || ""}
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 pl-[3.25rem] lg:pl-0">
                          <input
                            type="date"
                            aria-label="Fecha de la reunión"
                            value={meetingDateByUser[row.user_id] || String(row.date || "").slice(0, 10)}
                            onChange={(e) => setMeetingDateByUser((p) => ({ ...p, [row.user_id]: e.target.value }))}
                            className="h-9 rounded-lg border border-slate-200 px-2 text-xs"
                          />
                          <input
                            type="time"
                            aria-label="Hora de la reunión"
                            value={meetingTimeByUser[row.user_id] || "09:30"}
                            onChange={(e) => setMeetingTimeByUser((p) => ({ ...p, [row.user_id]: e.target.value }))}
                            className="h-9 rounded-lg border border-slate-200 px-2 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleScheduleMeeting(row)}
                            disabled={schedulingUserId === row.user_id}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60"
                          >
                            {schedulingUserId === row.user_id ? <FiRefreshCw className="animate-spin" size={12} /> : <FiCalendar size={12} />}
                            Agendar
                          </button>
                        </div>
                      )}
                    </motion.li>
                  );
                })}
              </ul>
            )}
          </motion.section>

          {/* Accesos rapidos */}
          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">Accesos rápidos</h2>
            <div className="grid gap-2">
              {links.map((l, i) => (
                <QuickLink key={l.title} {...l} index={i} onClick={() => navigate(l.to)} />
              ))}
            </div>
          </section>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default TalentoDashboard;
