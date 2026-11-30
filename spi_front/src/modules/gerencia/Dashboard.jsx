import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiActivity, FiAlertTriangle, FiArrowRight, FiBarChart2, FiBriefcase, FiCalendar, FiCheckCircle,
  FiClipboard, FiClock, FiDownload, FiFileText, FiGrid, FiLayers, FiMapPin, FiPenTool, FiRefreshCw,
  FiShield, FiShoppingCart, FiUserCheck, FiUserPlus, FiUsers, FiZap,
} from "react-icons/fi";
import { DashboardLayout } from "../../core/ui/layouts/DashboardLayout";
import BusinessCasePendingWidget from "../../core/ui/widgets/BusinessCasePendingWidget";
import Modal from "../../core/ui/components/Modal";
import { EmptyIllustrated, HeroButton, PageHero, QuickLinks, SectionCard, StatTile, fadeUp } from "../../core/ui/components/PageKit";
import { useAuth } from "../../core/auth/useAuth";
import { useUI } from "../../core/ui/useUI";
import { getGerenciaHome } from "../../core/api/dashboardApi";
import { getAttendanceNonCompliance, getAttendanceRange, scheduleAttendanceFollowUpMeeting } from "../../core/api/attendanceApi";
import { usePurchaseSSE } from "../../core/hooks/usePurchaseSSE";
import { getPurchaseStatusLabel } from "../shared/purchases-workspace/purchaseStatusLabels";
import { firstName, greeting, monthName, todayLabel } from "../comercial/components/dashboard/homeKit";

/*
 * Inicio de Gerencia General (skill diseno-ui-spi, esqueleto A).
 * Arriba lo que solo gerencia decide ("Te toca"), luego el panorama del negocio
 * (compras, Business Case, equipo comercial, personas) y al final los accesos.
 */

const ACTION_META = {
  contracts: { icon: FiFileText, tone: "bg-blue-50 text-blue-600" },
  proformas: { icon: FiPenTool, tone: "bg-indigo-50 text-indigo-600" },
  personnel: { icon: FiUserPlus, tone: "bg-sky-50 text-sky-600" },
  leave: { icon: FiCalendar, tone: "bg-amber-50 text-amber-600" },
  appeals: { icon: FiShield, tone: "bg-rose-50 text-rose-600" },
};

const QUICK_LINKS = [
  { label: "Workspace de compras", description: "Expedientes públicos y privados", icon: FiShoppingCart, path: "/dashboard/purchases/workspace" },
  { label: "Contratos y compras", description: "Aprobar contratos y ver el avance", icon: FiLayers, path: "/dashboard/gerencia/aprobaciones-contratos" },
  { label: "Business Case", description: "Factibilidad y seguimiento", icon: FiBriefcase, path: "/dashboard/business-case" },
  { label: "Control de consumibles", description: "Consumo y valores por contrato", icon: FiGrid, path: "/dashboard/purchases/workspace/consumibles" },
  { label: "Planificación comercial", description: "Cronogramas por aprobar", icon: FiClipboard, path: "/dashboard/comercial/aprobaciones-planificacion" },
  { label: "Personal", description: "Requisiciones e ingresos", icon: FiUserCheck, path: "/dashboard/talento-humano/workspace-personal" },
  { label: "Permisos y vacaciones", description: "Aprobaciones de jefaturas", icon: FiCalendar, path: "/dashboard/talento-humano/permisos" },
  { label: "Control gerencial", description: "Activos TI, asignaciones y tiempos", icon: FiGrid, path: "/dashboard/gerencia/control" },
  { label: "Auditoría", description: "Trazabilidad del sistema", icon: FiShield, path: "/dashboard/auditoria" },
];

const daysSince = (value) => {
  if (!value) return null;
  const diff = Date.now() - new Date(value).getTime();
  return Number.isNaN(diff) ? null : Math.max(0, Math.floor(diff / 86400000));
};
const sinceLabel = (value) => {
  const d = daysSince(value);
  if (d === null) return "";
  if (d === 0) return "hoy";
  if (d === 1) return "hace 1 día";
  return `hace ${d} días`;
};
const todayIso = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

function ActionCard({ action, index, onOpen }) {
  const reduce = useReducedMotion();
  const meta = ACTION_META[action.key] || ACTION_META.contracts;
  const Icon = meta.icon;
  return (
    <motion.div {...fadeUp(reduce, index)} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-start gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${meta.tone}`}><Icon size={18} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-slate-900">{action.title}</p>
            <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white">{action.count}</span>
          </div>
          <p className="text-xs text-slate-500">{action.description}</p>
        </div>
      </div>
      <ul className="mt-3 flex-1 space-y-1.5">
        {action.items.map((item) => (
          <li key={`${action.key}-${item.id}`}>
            <button
              type="button"
              onClick={() => onOpen(item.path)}
              className="group flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-sky-50"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-slate-800">{item.label}</span>
                <span className="block truncate text-[11px] text-slate-500">{item.hint}{item.since ? ` · ${sinceLabel(item.since)}` : ""}</span>
              </span>
              <FiArrowRight size={14} className="shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-blue-500" />
            </button>
          </li>
        ))}
      </ul>
      {action.count > action.items.length && (
        <button type="button" onClick={() => onOpen(action.path)} className="mt-2 self-start text-xs font-semibold text-blue-700 hover:text-blue-800">
          Ver los {action.count} <FiArrowRight className="inline" size={12} />
        </button>
      )}
    </motion.div>
  );
}

function CoverageBar({ value }) {
  const tone = value >= 80 ? "bg-emerald-500" : value >= 50 ? "bg-amber-400" : "bg-rose-400";
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

const Metric = ({ label, value, hint }) => (
  <div className="rounded-2xl border border-slate-100 bg-slate-50/60 px-3 py-2.5">
    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
    <p className="text-xl font-semibold tabular-nums text-slate-900">{value}</p>
    {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
  </div>
);

export default function GerenciaDashboard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast, showLoader, hideLoader } = useUI();
  const [home, setHome] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attendance, setAttendance] = useState(null);
  const [nonCompliance, setNonCompliance] = useState([]);
  const [meetingFor, setMeetingFor] = useState(null);
  const [meetingDate, setMeetingDate] = useState(todayIso());
  const [meetingTime, setMeetingTime] = useState("09:30");
  const [scheduling, setScheduling] = useState(false);
  const reportRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [data, attendanceToday, breaches] = await Promise.all([
        getGerenciaHome(),
        getAttendanceRange({ startDate: todayIso(), endDate: todayIso(), userId: "all" }).catch(() => null),
        getAttendanceNonCompliance(7).catch(() => null),
      ]);
      setHome(data);
      setAttendance(attendanceToday?.summary || null);
      setNonCompliance(Array.isArray(breaches?.data) ? breaches.data : []);
    } catch {
      setError("No se pudieron cargar los indicadores. Intenta con «Actualizar».");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Compras: refresca al llegar un evento (otra persona movió un expediente).
  const refreshSilently = useCallback(() => { getGerenciaHome().then(setHome).catch(() => null); }, []);
  usePurchaseSSE({ type: "public", onEvent: refreshSilently, debounceMs: 10000 });
  usePurchaseSSE({ type: "private", onEvent: refreshSilently, debounceMs: 10000 });

  const pendingActions = useMemo(() => (home?.actions || []).filter((a) => a.count > 0), [home]);
  const clearActions = useMemo(() => (home?.actions || []).filter((a) => !a.count && !a.error), [home]);
  const failedActions = useMemo(() => (home?.actions || []).filter((a) => a.error), [home]);
  const purchases = home?.purchases || {};
  const bc = home?.business_cases || {};
  const commercial = home?.commercial || {};
  const consumables = home?.consumables || {};
  const month = monthName(commercial.month || new Date().getMonth() + 1);
  const name = firstName(user);

  const exportPDF = async () => {
    try {
      showLoader();
      const [{ default: html2canvas }, { default: JsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);
      const canvas = await html2canvas(reportRef.current);
      const pdf = new JsPDF("p", "mm", "a4");
      const width = pdf.internal.pageSize.getWidth();
      pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, width, (canvas.height * width) / canvas.width);
      pdf.save("reporte-gerencial.pdf");
      showToast("Reporte exportado", "success");
    } catch {
      showToast("No se pudo exportar el reporte", "error");
    } finally {
      hideLoader();
    }
  };

  const scheduleMeeting = async () => {
    if (!meetingFor) return;
    setScheduling(true);
    try {
      const result = await scheduleAttendanceFollowUpMeeting(meetingFor.user_id, {
        date: meetingDate,
        start_time: meetingTime,
        duration_minutes: 30,
        reason: `Seguimiento gerencial por incumplimiento de horario: ${meetingFor.breach_label || "Incumplimiento"}`,
      });
      showToast(result?.message || "Reunión agendada", "success");
      setMeetingFor(null);
    } catch (requestError) {
      showToast(requestError?.response?.data?.message || "No se pudo agendar la reunión", "error");
    } finally {
      setScheduling(false);
    }
  };

  const breachesByPerson = useMemo(() => {
    const map = new Map();
    nonCompliance.forEach((row) => {
      const current = map.get(row.user_id) || { ...row, total: 0 };
      current.total += 1;
      map.set(row.user_id, current);
    });
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [nonCompliance]);

  return (
    <DashboardLayout includeWidgets={false}>
      <div ref={reportRef} className="flex flex-col gap-5">
        <PageHero
          eyebrow="Gerencia General"
          title={`${greeting()}${name ? `, ${name}` : ""}`}
          subtitle={`Hoy es ${todayLabel()}. ${home?.pending_total ? `Tienes ${home.pending_total} ${home.pending_total === 1 ? "decisión" : "decisiones"} esperando por ti.` : "No tienes decisiones pendientes."}`}
          icon={FiBarChart2}
          accents={[FiZap, FiShoppingCart, FiUsers]}
          chips={[
            home?.pending_total ? { label: `${home.pending_total} por decidir`, icon: FiZap } : null,
            purchases.stale_count ? { label: `${purchases.stale_count} compras sin movimiento +${purchases.stale_days} días`, icon: FiAlertTriangle } : null,
          ]}
          actions={(
            <>
              <HeroButton icon={FiRefreshCw} onClick={load} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>
              <HeroButton icon={FiDownload} onClick={exportPDF}>Exportar PDF</HeroButton>
            </>
          )}
        />

        {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile index={0} loading={loading && !home} icon={FiZap} tone="bg-blue-50 text-blue-600" label="Por decidir" value={home?.pending_total ?? 0} hint="Decisiones que solo tú tomas" onClick={() => document.getElementById("gerencia-te-toca")?.scrollIntoView({ behavior: "smooth" })} />
          <StatTile index={1} loading={loading && !home} icon={FiShoppingCart} tone="bg-sky-50 text-sky-600" label="Compras en curso" value={purchases.active ?? 0} hint={`${purchases.delivered_month ?? 0} entregadas en ${month}`} onClick={() => navigate("/dashboard/purchases/workspace")} />
          <StatTile index={2} loading={loading && !home} icon={FiMapPin} tone="bg-emerald-50 text-emerald-600" label="Cumplimiento comercial" value={`${commercial.coverage ?? 0}%`} hint={`Clientes visitados en ${month}`} onClick={() => navigate("/dashboard/comercial/aprobaciones-planificacion")} />
          <StatTile index={3} loading={loading && !home} icon={FiBriefcase} tone="bg-indigo-50 text-indigo-600" label="Business Case" value={bc.active ?? 0} hint={`${bc.awaiting_feasibility ?? 0} esperando factibilidad`} onClick={() => navigate("/dashboard/business-case")} />
        </div>

        {/* ── Te toca ── */}
        <div id="gerencia-te-toca">
          <SectionCard index={2} icon={FiZap} tone="bg-blue-50 text-blue-600" title="Te toca" subtitle="Lo que espera tu decisión, lo más antiguo primero.">
            <div className="space-y-4 p-4 sm:p-5">
              {loading && !home ? (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-2xl bg-slate-100" />)}</div>
              ) : pendingActions.length ? (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {pendingActions.map((action, i) => <ActionCard key={action.key} action={action} index={i} onOpen={navigate} />)}
                </div>
              ) : (
                <EmptyIllustrated icon={FiCheckCircle} accents={[FiZap]} tone="emerald" title="Estás al día" description="No hay contratos, proformas, requisiciones ni aprobaciones esperando por ti." />
              )}
              {clearActions.length > 0 && pendingActions.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-semibold">Al día:</span>
                  {clearActions.map((a) => (
                    <span key={a.key} className="inline-flex items-center gap-1 rounded-full border border-emerald-100 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
                      <FiCheckCircle size={11} /> {a.title}
                    </span>
                  ))}
                </div>
              )}
              {failedActions.length > 0 && (
                <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  No se pudo consultar: {failedActions.map((a) => a.title.toLowerCase()).join(", ")}. Intenta con «Actualizar».
                </p>
              )}
              <BusinessCasePendingWidget />
            </div>
          </SectionCard>
        </div>

        {/* ── Panorama ── */}
        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-2 [&>*]:min-w-0">
          <SectionCard index={3} icon={FiShoppingCart} tone="bg-sky-50 text-sky-600" title="Compras" subtitle="Expedientes públicos y privados en curso."
            actions={<button type="button" onClick={() => navigate("/dashboard/purchases/workspace")} className="basis-full text-left text-xs font-semibold text-blue-700 hover:text-blue-800 sm:basis-auto">Abrir workspace <FiArrowRight className="inline" size={12} /></button>}>
            <div className="space-y-4 p-4 sm:p-5">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Metric label="En curso" value={purchases.active ?? 0} hint={`${purchases.active_private ?? 0} privadas · ${purchases.active_public ?? 0} públicas`} />
                <Metric label="Nuevas" value={purchases.created_month ?? 0} hint={`En ${month}`} />
                <Metric label="Entregadas" value={purchases.delivered_month ?? 0} hint={`En ${month}`} />
                <Metric label="Sin movimiento" value={purchases.stale_count ?? 0} hint={`Más de ${purchases.stale_days ?? 7} días`} />
              </div>
              {purchases.stale?.length ? (
                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-700">Más tiempo sin avanzar</p>
                  <ul className="space-y-1.5">
                    {purchases.stale.map((p) => (
                      <li key={`${p.kind}-${p.id}`}>
                        <button type="button" onClick={() => navigate(p.path)} className="group flex w-full items-center gap-3 rounded-2xl border border-slate-100 px-3 py-2 text-left transition hover:border-sky-200 hover:bg-sky-50">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><FiClock size={14} /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-slate-800">{p.label}</span>
                            <span className="block truncate text-[11px] text-slate-500">{p.kind === "private" ? "Privada" : "Pública"} · {getPurchaseStatusLabel(p.status)}</span>
                          </span>
                          <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">{daysSince(p.since)} días</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : !loading ? (
                <p className="flex items-center gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"><FiCheckCircle size={13} /> Ningún expediente lleva más de {purchases.stale_days ?? 7} días detenido.</p>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard index={4} icon={FiMapPin} tone="bg-emerald-50 text-emerald-600" title="Equipo comercial" subtitle={`Cumplimiento de visitas en ${month}.`}
            actions={<button type="button" onClick={() => navigate("/dashboard/comercial/aprobaciones-planificacion")} className="basis-full text-left text-xs font-semibold text-blue-700 hover:text-blue-800 sm:basis-auto">Ver cronogramas <FiArrowRight className="inline" size={12} /></button>}>
            <div className="space-y-4 p-4 sm:p-5">
              <div>
                <div className="mb-1.5 flex items-end justify-between">
                  <p className="text-3xl font-semibold tabular-nums text-slate-900">{commercial.coverage ?? 0}%</p>
                  <p className="text-xs text-slate-500">{commercial.clients_visited ?? 0} de {commercial.clients_planned ?? 0} clientes visitados</p>
                </div>
                <CoverageBar value={commercial.coverage ?? 0} />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Metric label="Visitas hoy" value={`${commercial.today_visited ?? 0}/${commercial.today_planned ?? 0}`} hint="Hechas / planificadas" />
                <Metric label="Asesores" value={commercial.advisors ?? 0} hint={commercial.without_schedule ? `${commercial.without_schedule} sin cronograma` : "Todos con cronograma"} />
                <Metric label="Por aprobar" value={commercial.approvals_pending ?? 0} hint="Cronogramas enviados" />
              </div>
            </div>
          </SectionCard>

          <SectionCard index={5} icon={FiBriefcase} tone="bg-indigo-50 text-indigo-600" title="Business Case" subtitle="Factibilidad y plazos de los casos en curso."
            actions={<button type="button" onClick={() => navigate("/dashboard/business-case")} className="basis-full text-left text-xs font-semibold text-blue-700 hover:text-blue-800 sm:basis-auto">Abrir <FiArrowRight className="inline" size={12} /></button>}>
            <div className="space-y-4 p-4 sm:p-5">
              <div className="grid grid-cols-3 gap-2">
                <Metric label="En curso" value={bc.active ?? 0} />
                <Metric label="Esperan factibilidad" value={bc.awaiting_feasibility ?? 0} />
                <Metric label="Plazo en riesgo" value={bc.at_risk_count ?? 0} />
              </div>
              {bc.at_risk?.length ? (
                <ul className="space-y-1.5">
                  {bc.at_risk.map((item) => (
                    <li key={item.id}>
                      <button type="button" onClick={() => navigate(item.path)} className="flex w-full items-center gap-3 rounded-2xl border border-rose-100 px-3 py-2 text-left transition hover:bg-rose-50">
                        <FiAlertTriangle className="shrink-0 text-rose-500" size={14} />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">{item.label}</span>
                        {item.state && <span className="shrink-0 text-[11px] text-slate-500">{getPurchaseStatusLabel(item.state)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : !loading ? (
                <p className="flex items-center gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"><FiCheckCircle size={13} /> Ningún Business Case con el plazo en riesgo.</p>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard index={6} icon={FiGrid} tone="bg-sky-50 text-sky-600" title="Consumibles" subtitle={`Despachos y control de contratos en ${month}.`}
            actions={<button type="button" onClick={() => navigate("/dashboard/purchases/workspace/consumibles")} className="basis-full text-left text-xs font-semibold text-blue-700 hover:text-blue-800 sm:basis-auto">Abrir control <FiArrowRight className="inline" size={12} /></button>}>
            <div className="space-y-4 p-4 sm:p-5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Valor despachado en {month}</p>
                <p className="text-3xl font-semibold tabular-nums text-slate-900">
                  {Number(consumables.value_month || 0).toLocaleString("es-EC", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Metric label="Excedentes" value={consumables.extras_pending ?? 0} hint="Pedidos por aprobar" />
                <Metric label="Canjes" value={consumables.swaps_pending ?? 0} hint="Por aprobar" />
                <Metric label="Discrepancias" value={consumables.receipts_discrepancy ?? 0} hint="Recepciones (30 días)" />
                <Metric label="Sin precio" value={consumables.lines_without_price ?? 0} hint="Líneas sin valorizar" />
              </div>
            </div>
          </SectionCard>

          <SectionCard index={7} icon={FiUsers} tone="bg-amber-50 text-amber-600" title="Personas hoy" subtitle="Asistencia del día e incumplimientos de horario (7 días)."
            actions={<button type="button" onClick={() => navigate("/dashboard/talento-humano/asistencia-reportes")} className="basis-full text-left text-xs font-semibold text-blue-700 hover:text-blue-800 sm:basis-auto">Reporte completo <FiArrowRight className="inline" size={12} /></button>}>
            <div className="space-y-4 p-4 sm:p-5">
              <div className="grid grid-cols-3 gap-2">
                <Metric label="Trabajando" value={attendance?.byStatus?.working ?? 0} />
                <Metric label="Sin entrada" value={attendance?.byStatus?.no_entry ?? 0} />
                <Metric label="Jornada cerrada" value={attendance?.byStatus?.completed ?? 0} />
              </div>
              {breachesByPerson.length ? (
                <ul className="space-y-1.5">
                  {breachesByPerson.slice(0, 5).map((row) => (
                    <li key={row.user_id} className="flex items-center gap-3 rounded-2xl border border-slate-100 px-3 py-2">
                      <FiActivity className="shrink-0 text-amber-500" size={14} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-800">{row.fullname || row.email || "Colaborador"}</span>
                        <span className="block truncate text-[11px] text-slate-500">{row.total} incumplimiento{row.total === 1 ? "" : "s"} · último: {row.breach_label || "horario"}</span>
                      </span>
                      <button type="button" onClick={() => { setMeetingFor(row); setMeetingDate(todayIso()); setMeetingTime("09:30"); }} className="shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50">
                        Agendar seguimiento
                      </button>
                    </li>
                  ))}
                </ul>
              ) : !loading ? (
                <p className="flex items-center gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"><FiCheckCircle size={13} /> Sin incumplimientos de horario en los últimos 7 días.</p>
              ) : null}
            </div>
          </SectionCard>
        </div>

        <QuickLinks links={QUICK_LINKS} />
      </div>

      <Modal open={Boolean(meetingFor)} onClose={() => !scheduling && setMeetingFor(null)} title="Agendar reunión de seguimiento" maxWidth="max-w-md">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Reunión de 30 minutos con <strong>{meetingFor?.fullname || "el colaborador"}</strong> por {meetingFor?.breach_label?.toLowerCase() || "incumplimiento de horario"}. Le llegará la invitación al calendario.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-slate-600">Fecha
              <input type="date" value={meetingDate} onChange={(e) => setMeetingDate(e.target.value)} className="mt-1 min-h-10 w-full rounded-xl border border-slate-200 px-3 text-sm focus:border-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-100" />
            </label>
            <label className="text-xs font-semibold text-slate-600">Hora
              <input type="time" value={meetingTime} onChange={(e) => setMeetingTime(e.target.value)} className="mt-1 min-h-10 w-full rounded-xl border border-slate-200 px-3 text-sm focus:border-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-100" />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setMeetingFor(null)} disabled={scheduling} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancelar</button>
            <button type="button" onClick={scheduleMeeting} disabled={scheduling || !meetingDate || !meetingTime} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50">
              {scheduling ? "Agendando…" : "Agendar reunión"}
            </button>
          </div>
        </div>
      </Modal>
    </DashboardLayout>
  );
}
