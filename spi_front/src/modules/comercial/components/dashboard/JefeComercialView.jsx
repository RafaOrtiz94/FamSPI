import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiAlertTriangle,
  FiBarChart2,
  FiCalendar,
  FiCheckCircle,
  FiClipboard,
  FiFileText,
  FiGrid,
  FiMap,
  FiMapPin,
  FiRefreshCw,
  FiShield,
  FiShoppingCart,
  FiSun,
  FiTarget,
  FiUsers,
} from "react-icons/fi";
import { useAuth } from "../../../../core/auth/useAuth";
import { EmptyIllustrated, HeroButton, PageHero, fadeUp } from "../../../../core/ui/components/PageKit";
import BusinessCasePendingWidget from "../../../../core/ui/widgets/BusinessCasePendingWidget";
import ScheduleStatusBadge from "../schedules/ScheduleStatusBadge";
import { CoverageBar } from "../schedules/scheduleCoverage";
import { QuickLinks, StatTile, firstName, greeting, monthName, todayLabel, useCommercialHome } from "./homeKit";

// Solo rutas que jefe_comercial puede abrir (se quito Analytics, que no existe).
const LINKS = [
  { label: "Aprobaciones", description: "Cronogramas del equipo", icon: FiCheckCircle, path: "/dashboard/comercial/aprobaciones-planificacion", tone: "bg-amber-50 text-amber-600" },
  { label: "Mapa del equipo", description: "Ubicación en vivo", icon: FiMap, path: "/dashboard/comercial/mapa-equipo", tone: "bg-emerald-50 text-emerald-600" },
  { label: "Clientes", description: "Cartera y asignaciones", icon: FiUsers, path: "/dashboard/comercial/clientes", tone: "bg-teal-50 text-teal-600" },
  { label: "Solicitudes", description: "Historial comercial", icon: FiClipboard, path: "/dashboard/comercial/solicitudes", tone: "bg-sky-50 text-sky-600" },
  { label: "Business Case", description: "Seguimiento", icon: FiFileText, path: "/dashboard/business-case", tone: "bg-orange-50 text-orange-600" },
  { label: "Compras", description: "Públicas y privadas", icon: FiShoppingCart, path: "/dashboard/purchases/workspace", tone: "bg-blue-50 text-blue-600" },
  { label: "FamSheets", description: "Oportunidades", icon: FiGrid, path: "/dashboard/comercial/famsheets", tone: "bg-violet-50 text-violet-600" },
  { label: "CRM", description: "Reportes y leads", icon: FiTarget, path: "/dashboard/crm-fam", tone: "bg-rose-50 text-rose-500" },
  { label: "Auditoría", description: "Preparación", icon: FiShield, path: "/dashboard/auditoria/preparacion", tone: "bg-slate-100 text-slate-600" },
];

const initials = (name = "") => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("");
const pct = (r) => Math.round((r || 0) * 100);

function TeamTable({ team, loading, nextMonth }) {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  if (loading) {
    return <div className="space-y-2 p-5">{[1, 2, 3, 4].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />)}</div>;
  }
  if (!team?.length) {
    return <EmptyIllustrated icon={FiUsers} accents={[FiCalendar]} tone="slate" title="Sin asesores activos" />;
  }
  return (
    <div className="divide-y divide-slate-100">
      {team.map((m, i) => {
        const ratio = m.targets_count ? m.targets_visited / m.targets_count : null;
        return (
          <motion.button
            key={m.email}
            type="button"
            {...fadeUp(reduce, Math.min(i, 8))}
            onClick={() => navigate("/dashboard/comercial/aprobaciones-planificacion")}
            className="grid w-full grid-cols-1 items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-sky-50/50 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_auto]"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-100 to-indigo-100 text-xs font-bold text-blue-700">
                {initials(m.name) || "?"}
              </span>
              <span className="truncate text-sm font-semibold text-slate-800">{m.name}</span>
            </div>
            <div className="flex items-center gap-2">
              {m.status ? <ScheduleStatusBadge status={m.status} size="xs" /> : (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-medium text-rose-600"><FiAlertTriangle size={10} /> Sin cronograma</span>
              )}
            </div>
            <div className="min-w-0">
              {m.status === "approved" && m.targets_count ? (
                <>
                  <div className="mb-1 flex justify-between text-[10px] text-slate-500">
                    <span>{m.targets_visited}/{m.targets_count} clientes</span>
                    <span className="font-semibold text-slate-700">{pct(ratio)}%</span>
                  </div>
                  <CoverageBar ratio={ratio} />
                </>
              ) : (
                <span className="text-[11px] text-slate-400">—</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:justify-end">
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${m.today_planned ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500"}`} title="Visitas de hoy: hechas / planificadas">
                <FiSun size={10} /> {m.today_visited}/{m.today_planned}
              </span>
              <span className={`rounded-full px-2 py-0.5 ${m.next_status === "approved" ? "bg-emerald-50 text-emerald-700" : m.next_status === "pending_approval" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500"}`} title={`Cronograma de ${nextMonth}`}>
                {nextMonth}: {m.next_status === "approved" ? "aprobado" : m.next_status === "pending_approval" ? "por revisar" : m.next_status ? "borrador" : "sin crear"}
              </span>
            </div>
          </motion.button>
        );
      })}
    </div>
  );
}

const JefeComercialView = ({ onRefresh, summaryData, summaryLoading, summaryError }) => {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const { user } = useAuth();
  const { data: home, isLoading, isFetching, refetch } = useCommercialHome();
  const kpis = summaryData?.data?.kpis || {};
  const alerts = summaryData?.data?.alerts || [];
  const team = useMemo(() => home?.team || [], [home]);
  const name = firstName(user);
  const month = monthName(home?.today?.month);
  const nextMonth = home?.today ? monthName((home.today.month % 12) + 1) : "";

  const teamStats = useMemo(() => {
    const withSchedule = team.filter((m) => m.status === "approved");
    const visited = withSchedule.reduce((a, m) => a + m.targets_visited, 0);
    const targets = withSchedule.reduce((a, m) => a + m.targets_count, 0);
    return {
      approved: withSchedule.length,
      missing: team.filter((m) => !m.status).length,
      coverage: targets ? Math.round((visited / targets) * 100) : 0,
      todayPlanned: team.reduce((a, m) => a + m.today_planned, 0),
      todayVisited: team.reduce((a, m) => a + m.today_visited, 0),
    };
  }, [team]);

  const refreshAll = () => { refetch(); onRefresh?.(); };

  return (
    <div className="flex flex-col gap-5">
      <PageHero
        eyebrow="Gerencia comercial"
        title={`${greeting()}${name ? `, ${name}` : ""}`}
        subtitle={`Hoy es ${todayLabel()}. Así va tu equipo en ${month} y lo que espera tu aprobación.`}
        icon={FiBarChart2}
        accents={[FiUsers, FiMapPin, FiCheckCircle]}
        chips={[
          home?.approvals_pending ? { label: `${home.approvals_pending} cronograma(s) por aprobar`, icon: FiCalendar } : null,
          teamStats.missing ? { label: `${teamStats.missing} asesor(es) sin cronograma de ${month}`, icon: FiAlertTriangle } : null,
        ]}
        actions={(
          <>
            <HeroButton icon={FiRefreshCw} onClick={refreshAll} disabled={isFetching || summaryLoading}>
              {isFetching || summaryLoading ? "Actualizando…" : "Actualizar"}
            </HeroButton>
            <HeroButton primary icon={FiCheckCircle} onClick={() => navigate("/dashboard/comercial/aprobaciones-planificacion")}>
              Revisar cronogramas
            </HeroButton>
          </>
        )}
      />

      {summaryError && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          No se pudieron cargar los indicadores generales. Intenta con “Actualizar”.
        </div>
      )}

      <BusinessCasePendingWidget />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile index={0} loading={isLoading} icon={FiCalendar} tone="bg-amber-50 text-amber-600" label="Por aprobar" value={home?.approvals_pending ?? 0} hint="Cronogramas enviados" onClick={() => navigate("/dashboard/comercial/aprobaciones-planificacion")} />
        <StatTile index={1} loading={isLoading} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Cumplimiento" value={`${teamStats.coverage}%`} hint={`Clientes visitados en ${month}`} />
        <StatTile index={2} loading={isLoading} icon={FiSun} tone="bg-sky-50 text-sky-600" label="Visitas de hoy" value={`${teamStats.todayVisited}/${teamStats.todayPlanned}`} hint="Hechas / planificadas" onClick={() => navigate("/dashboard/comercial/mapa-equipo")} />
        <StatTile index={3} loading={summaryLoading} icon={FiClipboard} tone="bg-indigo-50 text-indigo-600" label="Solicitudes" value={kpis.solicitudesPendientes ?? 0} hint="Pendientes de revisión" onClick={() => navigate("/dashboard/comercial/solicitudes")} />
      </div>

      <motion.section {...fadeUp(reduce, 2)} className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
        <header className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600"><FiUsers size={18} /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900">Mi equipo en {month}</h2>
            <p className="text-xs text-slate-500">{teamStats.approved} de {team.length} con cronograma aprobado · cumplimiento por cliente del mes</p>
          </div>
        </header>
        <TeamTable team={team} loading={isLoading} nextMonth={nextMonth} />
      </motion.section>

      {alerts.length > 0 && (
        <motion.section {...fadeUp(reduce, 3)} className="rounded-3xl border border-amber-100 bg-amber-50/50 p-5">
          <div className="mb-4 flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-amber-600 ring-1 ring-amber-100"><FiShield size={17} /></span>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Novedades de Talento Humano</h2>
              <p className="text-xs text-slate-500">Asesores con permiso o fuera de servicio: revisa su cartera</p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {alerts.map((alert) => (
              <div key={alert.email} className="flex flex-col rounded-2xl border border-amber-100 bg-white p-3">
                <p className="font-semibold text-slate-800">{alert.name}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {alert.status !== "activo" && (
                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-rose-600">{alert.status}</span>
                  )}
                  {alert.permit && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                      <FiCalendar size={10} /> {alert.permit.tipo} hasta {new Date(alert.permit.hasta).toLocaleDateString("es-EC")}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/dashboard/comercial/clientes")}
                  className="mt-3 self-start rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-sky-50"
                >
                  Reasignar clientes
                </button>
              </div>
            ))}
          </div>
        </motion.section>
      )}

      <QuickLinks links={LINKS} />
    </div>
  );
};

export default JefeComercialView;
