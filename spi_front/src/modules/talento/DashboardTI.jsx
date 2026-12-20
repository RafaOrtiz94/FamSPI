import React, { useCallback, useEffect, useMemo, useState } from "react";
import personFirstName from "../../core/utils/personName";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiActivity,
  FiAlertTriangle,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiCpu,
  FiGrid,
  FiInbox,
  FiLink,
  FiLifeBuoy,
  FiMonitor,
  FiRefreshCw,
  FiServer,
  FiSettings,
  FiShield,
  FiUsers,
  FiZap,
} from "react-icons/fi";
import api from "../../core/api";
import { getUsers } from "../../core/api/usersApi";
import { getDepartments } from "../../core/api/departmentsApi";
import { getSupportTicketsWorkspaceKpi, listSupportTicketsWorkspace } from "../../core/api/supportTicketsApi";
import { listTiAssets, listTiMaintenance } from "../../core/api/tiAssetsApi";
import { EmptyIllustrated, HeroButton, PageHero, QuickLinks, SectionCard, StatTile, fadeUp } from "../../core/ui/components/PageKit";
import PermisosStatusWidget from "../shared/solicitudes/components/PermisosStatusWidget";
import useAuditStatus from "../../core/hooks/useAuditStatus";
import { useAuth } from "../../core/auth/AuthContext";

const TICKETS = "/dashboard/ti/workspace";
const DEVICES = "/dashboard/ti/dispositivos";

// Estados de ticket que siguen pidiendo trabajo de TI.
const PENDING_STATUSES = new Set(["abierto", "reabierto", "triage"]);
const DONE_STATUSES = new Set(["resuelto", "cerrado"]);
const STATUS_LABELS = {
  abierto: "Nuevo",
  reabierto: "Reabierto",
  triage: "En revisión",
  en_progreso: "En progreso",
  en_espera: "En espera",
};
const STATUS_TONES = {
  abierto: "bg-blue-50 text-blue-700",
  reabierto: "bg-rose-50 text-rose-700",
  triage: "bg-sky-50 text-sky-700",
  en_progreso: "bg-amber-50 text-amber-700",
  en_espera: "bg-slate-100 text-slate-600",
};

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
};
const firstName = (user) => personFirstName(user, "equipo");
const n = (v) => Number(v || 0) || 0;
const minutesLabel = (m) => {
  const v = n(m);
  if (!v) return "Sin datos";
  if (v < 60) return `${Math.round(v)} min`;
  if (v < 1440) return `${(v / 60).toFixed(1)} h`;
  return `${(v / 1440).toFixed(1)} días`;
};
const isOverdue = (t) => {
  const now = Date.now();
  const resp = !t.first_response_at && t.first_response_due_at && new Date(t.first_response_due_at).getTime() < now;
  const reso = !t.resolved_at && t.resolution_due_at && new Date(t.resolution_due_at).getTime() < now;
  return Boolean(resp || reso);
};

function SkeletonRows({ rows = 3 }) {
  return (
    <div className="space-y-2 p-5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />
      ))}
    </div>
  );
}

// Fila de dato dentro de una tarjeta de contexto.
function Metric({ icon: Icon, tone, label, value, hint, index = 0, reduce }) {
  return (
    <motion.div {...fadeUp(reduce, index)} whileHover={reduce ? undefined : { y: -2 }} className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-white p-3 transition-shadow hover:shadow-md hover:shadow-sky-100">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon size={18} /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-snug text-slate-800">{label}</p>
        {hint && <p className="truncate text-xs text-slate-600">{hint}</p>}
      </div>
      <p className="shrink-0 text-xl font-semibold text-slate-800">{value}</p>
    </motion.div>
  );
}

// Barra apilada (disponibles / asignados / inactivos) sin dependencias.
function StackedBar({ parts, reduce }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <div className="h-2.5 rounded-full bg-slate-100" />;
  return (
    <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Distribución de dispositivos">
      {parts.map((p, i) =>
        p.value ? (
          <motion.div
            key={p.label}
            className={p.color}
            initial={reduce ? false : { width: 0 }}
            animate={{ width: `${(p.value / total) * 100}%` }}
            transition={{ duration: 0.6, delay: 0.15 + i * 0.1, ease: "easeOut" }}
          />
        ) : null,
      )}
    </div>
  );
}

const DashboardTI = () => {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const { user } = useAuth();
  const { status: auditStatus } = useAuditStatus();

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [users, setUsers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [kpi, setKpi] = useState({});
  const [assets, setAssets] = useState([]);
  const [maintenance, setMaintenance] = useState([]);

  const role = String(user?.role || "").toLowerCase();
  const auditActive = Boolean(auditStatus?.active);
  const canSeeAudit = auditActive || ["admin_ti", "jefe_ti", "ti"].includes(role);
  const canManagePeopleAdmin = ["ti", "jefe_ti"].includes(role);
  const canManageModules = ["jefe_ti", "admin_ti"].includes(role);

  // Cada bloque carga por separado: si uno falla el resto del inicio sigue útil.
  const load = useCallback(async () => {
    setLoading(true);
    const year = new Date().getFullYear();
    const results = await Promise.allSettled([
      getSupportTicketsWorkspaceKpi(),
      listSupportTicketsWorkspace(),
      listTiAssets(),
      listTiMaintenance({ year }),
      getUsers(),
      getDepartments({ include_inactive: true }),
      api.get("/auth/sessions"),
    ]);
    const ok = (i, fallback) => (results[i].status === "fulfilled" ? results[i].value : fallback);
    setKpi(ok(0, {}) || {});
    setTickets(Array.isArray(ok(1, [])) ? ok(1, []) : []);
    setAssets(Array.isArray(ok(2, [])) ? ok(2, []) : []);
    setMaintenance(Array.isArray(ok(3, [])) ? ok(3, []) : []);
    setUsers(ok(4, []) || []);
    setDepartments(ok(5, []) || []);
    setSessions(results[6].status === "fulfilled" ? results[6].value?.data?.sessions || [] : []);
    setFailed(results.some((r) => r.status === "rejected"));
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // ---- Tickets: lo que le toca a esta persona ----
  const myId = String(user?.id ?? "");
  const queue = useMemo(() => {
    const mine = [];
    const unassigned = [];
    tickets.forEach((t) => {
      const status = String(t.status || "").toLowerCase();
      if (DONE_STATUSES.has(status)) return;
      const assignee = t.assigned_ti_user_id != null ? String(t.assigned_ti_user_id) : "";
      if (assignee && assignee === myId) mine.push(t);
      else if (!assignee && PENDING_STATUSES.has(status)) unassigned.push(t);
    });
    const sortFn = (a, b) => Number(isOverdue(b)) - Number(isOverdue(a)) || new Date(a.created_at || 0) - new Date(b.created_at || 0);
    return { mine: mine.sort(sortFn), unassigned: unassigned.sort(sortFn) };
  }, [tickets, myId]);
  const toAttend = [...queue.mine, ...queue.unassigned].slice(0, 6);
  const toAttendTotal = queue.mine.length + queue.unassigned.length;

  // ---- Dispositivos y mantenimientos ----
  const deviceCount = useMemo(() => {
    const c = { available: 0, assigned: 0, inactive: 0 };
    assets.forEach((a) => {
      if (a.status in c) c[a.status] += 1;
    });
    return c;
  }, [assets]);
  const maintOverdue = maintenance.filter((m) => m.status === "overdue").length;
  const maintPending = maintenance.filter((m) => m.status === "pending").length;

  // ---- Plataforma ----
  const activeUsers = users.filter((u) => u.active !== false).length;
  const inactiveUsers = users.length - activeUsers;
  const activeDepartments = departments.filter((d) => String(d.status || "").toLowerCase() !== "inactive").length;

  const unattended = n(kpi.abiertos) + n(kpi.triage);
  const slaBreaches = n(kpi.response_overdue) + n(kpi.resolution_overdue);
  const today = new Date().toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long" });

  const links = [
    { label: "Tickets de soporte", description: "Atiende y da seguimiento", icon: FiLifeBuoy, path: TICKETS, tone: "bg-blue-50 text-blue-600" },
    { label: "Dispositivos TI", description: "Equipos, asignaciones y trazabilidad", icon: FiCpu, path: DEVICES, tone: "bg-sky-50 text-sky-600" },
    { label: "Actas de entrega", description: "Entregas y firmas de equipos", icon: FiCheckCircle, path: "/dashboard/ti/actas", tone: "bg-emerald-50 text-emerald-600" },
    canManageModules && { label: "Módulos por usuario", description: "Activa o desactiva módulos", icon: FiGrid, path: "/dashboard/ti/modulos", tone: "bg-indigo-50 text-indigo-600" },
    canManagePeopleAdmin && { label: "Usuarios y departamentos", description: "Roles y estructura", icon: FiSettings, path: "/dashboard/talento-humano/gestion", tone: "bg-sky-50 text-sky-600" },
    { label: "Casos externos", description: "Navify, REXIS y GoApp", icon: FiLink, path: "/dashboard/ti/casos-externos", tone: "bg-amber-50 text-amber-600" },
    { label: "Auditoría y trazabilidad", description: "Bitácora de actividad", icon: FiShield, path: "/dashboard/auditoria", tone: "bg-indigo-50 text-indigo-600" },
    canSeeAudit && {
      label: "Preparación de auditoría",
      description: auditActive ? "Documentación para auditores" : "Configura fechas y modo auditoría",
      icon: FiShield,
      path: "/dashboard/auditoria/preparacion",
      tone: "bg-amber-50 text-amber-600",
    },
    { label: "Kick Off 2026", description: "Evento interno y moderación", icon: FiCalendar, path: "/dashboard/kickoff", tone: "bg-indigo-50 text-indigo-600" },
  ].filter(Boolean);

  return (
    <>
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
        <PageHero
          eyebrow="Tecnología"
          title={`${greeting()}, ${firstName(user)}`}
          subtitle={`Hoy es ${today}. ${
            toAttendTotal ? `Tienes ${toAttendTotal} ticket${toAttendTotal === 1 ? "" : "s"} por atender.` : "No hay tickets pendientes por ahora."
          }`}
          icon={FiMonitor}
          accents={[FiShield, FiServer, FiLifeBuoy]}
          chips={[
            !loading && unattended > 0 ? { icon: FiInbox, label: `${unattended} sin atender` } : null,
            !loading && slaBreaches > 0 ? { icon: FiAlertTriangle, label: `${slaBreaches} fuera de plazo` } : null,
            !loading && maintOverdue > 0 ? { icon: FiClock, label: `${maintOverdue} mantenimientos vencidos` } : null,
          ]}
          actions={
            <>
              <HeroButton icon={FiRefreshCw} onClick={load} disabled={loading}>
                {loading ? "Actualizando…" : "Actualizar"}
              </HeroButton>
              <HeroButton icon={FiLifeBuoy} primary onClick={() => navigate(TICKETS)}>
                Abrir tickets
              </HeroButton>
            </>
          }
        />

        {failed && (
          <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
            Una parte del panel no se pudo cargar. Intenta con Actualizar.
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile index={0} loading={loading} icon={FiInbox} tone="bg-blue-50 text-blue-600" label="Sin atender" value={unattended} hint="Nuevos y en revisión" onClick={() => navigate(TICKETS)} />
          <StatTile index={1} loading={loading} icon={FiActivity} tone="bg-amber-50 text-amber-600" label="En progreso" value={n(kpi.en_progreso)} hint={`${n(kpi.en_espera)} en espera`} onClick={() => navigate(TICKETS)} />
          <StatTile index={2} loading={loading} icon={FiCpu} tone="bg-sky-50 text-sky-600" label="Dispositivos asignados" value={deviceCount.assigned} hint={`${assets.length} en total`} onClick={() => navigate(DEVICES)} />
          <StatTile
            index={3}
            loading={loading}
            icon={maintOverdue ? FiAlertTriangle : FiCheckCircle}
            tone={maintOverdue ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"}
            label="Mantenimientos vencidos"
            value={maintOverdue}
            hint={`${maintPending} por hacer este año`}
            onClick={() => navigate(DEVICES)}
          />
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <SectionCard
            index={2}
            icon={FiZap}
            tone="bg-blue-50 text-blue-600"
            title="Te toca"
            subtitle="Tus tickets abiertos y los que nadie ha tomado"
            actions={
              <button type="button" onClick={() => navigate(TICKETS)} className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] sm:min-h-0">
                Ver todos
              </button>
            }
          >
            {loading ? (
              <SkeletonRows />
            ) : toAttend.length === 0 ? (
              <EmptyIllustrated
                icon={FiCheckCircle}
                accents={[FiLifeBuoy]}
                tone="emerald"
                title="Todo al día"
                description="No tienes tickets asignados ni hay tickets nuevos sin tomar."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {toAttend.map((t, i) => {
                  const status = String(t.status || "").toLowerCase();
                  const mine = String(t.assigned_ti_user_id ?? "") === myId && myId !== "";
                  const late = isOverdue(t);
                  return (
                    <motion.li key={t.id ?? t.code} {...fadeUp(reduce, i)}>
                      <motion.button
                        type="button"
                        whileTap={reduce ? undefined : { scale: 0.98 }}
                        onClick={() => navigate(`${TICKETS}?q=${encodeURIComponent(t.code || "")}`)}
                        className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-slate-50"
                      >
                        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${late ? "bg-rose-50 text-rose-600" : "bg-blue-50 text-blue-600"}`}>
                          {late ? <FiAlertTriangle size={18} /> : <FiLifeBuoy size={18} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 block break-words text-sm font-semibold leading-snug text-slate-800 sm:truncate">{t.title || "Ticket sin título"}</span>
                          <span className="block truncate text-xs text-slate-600">
                            {t.code} · {t.requester_name || "Solicitante"} · {mine ? "Asignado a ti" : "Sin asignar"}
                          </span>
                          <span className="mt-1.5 flex flex-wrap gap-1.5 sm:hidden">
                            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_TONES[status] || "bg-slate-100 text-slate-600"}`}>{STATUS_LABELS[status] || "En curso"}</span>
                            {late && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700">Fuera de plazo</span>}
                          </span>
                        </span>
                        {late && <span className="hidden shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 sm:inline">Fuera de plazo</span>}
                        <span className={`hidden shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold sm:inline ${STATUS_TONES[status] || "bg-slate-100 text-slate-600"}`}>
                          {STATUS_LABELS[status] || "En curso"}
                        </span>
                      </motion.button>
                    </motion.li>
                  );
                })}
              </ul>
            )}
            {!loading && toAttendTotal > toAttend.length && (
              <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600">Y {toAttendTotal - toAttend.length} más en el espacio de tickets.</p>
            )}
          </SectionCard>

          <div className="flex min-w-0 flex-col gap-5">
            <SectionCard index={3} icon={FiClock} tone="bg-amber-50 text-amber-600" title="Salud del servicio" subtitle="Tiempos de atención de los tickets">
              <div className="space-y-2 p-4">
                {loading ? (
                  <SkeletonRows rows={3} />
                ) : (
                  <>
                    <Metric icon={FiAlertTriangle} tone={n(kpi.response_overdue) ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"} label="Sin primera respuesta a tiempo" value={n(kpi.response_overdue)} index={0} reduce={reduce} />
                    <Metric icon={FiAlertTriangle} tone={n(kpi.resolution_overdue) ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"} label="Resolución vencida" value={n(kpi.resolution_overdue)} index={1} reduce={reduce} />
                    <Metric icon={FiClock} tone="bg-sky-50 text-sky-600" label="Primera respuesta promedio" value={minutesLabel(kpi.avg_response_minutes)} index={2} reduce={reduce} />
                  </>
                )}
              </div>
            </SectionCard>

            <SectionCard index={4} icon={FiCpu} tone="bg-sky-50 text-sky-600" title="Dispositivos" subtitle="Cómo están repartidos los equipos">
              <div className="space-y-3 p-5">
                {loading ? (
                  <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
                ) : (
                  <>
                    <StackedBar
                      reduce={reduce}
                      parts={[
                        { label: "Asignados", value: deviceCount.assigned, color: "bg-blue-500" },
                        { label: "Disponibles", value: deviceCount.available, color: "bg-emerald-400" },
                        { label: "Inactivos", value: deviceCount.inactive, color: "bg-slate-300" },
                      ]}
                    />
                    <motion.div {...fadeUp(reduce, 1)} className="flex flex-wrap gap-2 text-xs text-slate-700">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-100 bg-white px-3 py-1"><i className="h-2 w-2 rounded-full bg-blue-500" />{deviceCount.assigned} asignados</span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-100 bg-white px-3 py-1"><i className="h-2 w-2 rounded-full bg-emerald-400" />{deviceCount.available} disponibles</span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-100 bg-white px-3 py-1"><i className="h-2 w-2 rounded-full bg-slate-300" />{deviceCount.inactive} inactivos</span>
                    </motion.div>
                  </>
                )}
              </div>
            </SectionCard>

            <SectionCard index={5} icon={FiUsers} tone="bg-indigo-50 text-indigo-600" title="Plataforma" subtitle="Usuarios, departamentos y sesiones">
              <div className="grid grid-cols-2 gap-2 p-4">
                {[
                  { label: "Usuarios activos", value: activeUsers },
                  { label: "Usuarios inactivos", value: inactiveUsers },
                  { label: "Departamentos", value: activeDepartments },
                  { label: "Registros de sesión", value: sessions.length },
                ].map((m, i) => (
                  <motion.div
                    key={m.label}
                    {...fadeUp(reduce, i)}
                    whileHover={reduce ? undefined : { y: -2 }}
                    className="min-w-0 rounded-2xl border border-slate-100 bg-white p-3 transition-shadow hover:shadow-md hover:shadow-sky-100"
                  >
                    {loading ? <span className="block h-6 w-10 animate-pulse rounded bg-slate-100" /> : <p className="text-xl font-semibold text-slate-800">{m.value}</p>}
                    <p className="text-xs text-slate-600">{m.label}</p>
                  </motion.div>
                ))}
              </div>
            </SectionCard>
          </div>
        </div>

        <QuickLinks links={links} />

        <PermisosStatusWidget />
      </div>
    </>
  );
};

export default DashboardTI;
