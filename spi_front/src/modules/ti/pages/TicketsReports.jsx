import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiAlertTriangle,
  FiArrowDown,
  FiArrowLeft,
  FiArrowUp,
  FiBarChart2,
  FiCheckCircle,
  FiDownload,
  FiEdit2,
  FiInbox,
  FiPieChart,
  FiPlus,
  FiRefreshCw,
  FiSliders,
  FiStar,
  FiTarget,
  FiTrash2,
  FiTrendingUp,
  FiUsers,
} from "react-icons/fi";
import { Bar, Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, ArcElement, BarElement, CategoryScale, LinearScale, Tooltip, Legend } from "chart.js";
import {
  deleteTiKpiDefinition,
  exportTiMonthlyReport,
  getTiMonthlyReport,
  listTiKpiDefinitions,
  reorderTiKpiDefinitions,
} from "../../../core/api/supportTicketsApi";
import { useUI } from "../../../core/ui/UIContext";
import { WORKSPACE_PAGE_CLASS } from "../../../core/ui/workspaceLayout";
import { toStatusLabel } from "../../../core/utils/workflowUi";
import Modal from "../../../core/ui/components/Modal";
import { EmptyIllustrated, HeroButton, KpiTile, PageHero, SectionCard } from "../../../core/ui/components/PageKit";
import { statusToTone } from "../design";
import TicketSlaPoliciesCard from "../components/TicketSlaPoliciesCard";

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, Tooltip, Legend);

// Series de identidad (tipo de ticket, SLA respuesta/resolucion). El estado
// de un ticket es semantico, por eso el doughnut usa STATUS_TONE_HEX.
const DATA_SERIES_COLORS = ["#2458D3", "#7654A3", "#167D8D", "#98613C"];

const STATUS_TONE_HEX = {
  success: "#166344",
  warning: "#805500",
  danger: "#B42336",
  info: "#234BA4",
  neutral: "#586A79",
};

const MONTH_LABELS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

const chartOptions = {
  maintainAspectRatio: false,
  plugins: { legend: { display: true, position: "bottom", labels: { boxWidth: 12, font: { size: 11 } } } },
};

function monthKeyToLabel(key) {
  const [year, month] = String(key || "").split("-");
  const idx = Number(month) - 1;
  return `${(MONTH_LABELS[idx] || "").slice(0, 3)} ${String(year).slice(2)}`;
}

function ChartBox({ children, empty }) {
  return <div className="h-64 p-4">{children || <EmptyIllustrated icon={FiBarChart2} tone="slate" title={empty} />}</div>;
}

function Skeleton({ className = "h-24" }) {
  return <div className={`animate-pulse rounded-2xl bg-slate-100 ${className}`} aria-busy="true" />;
}

const TH = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500";
const TD = "px-3 py-2 text-sm text-slate-800";
const iconBtn = "rounded-xl p-2.5 transition hover:bg-slate-100 active:scale-[0.97] disabled:opacity-30";

const TicketsReports = () => {
  const navigate = useNavigate();
  const { showToast } = useUI();
  const now = new Date();
  const [period, setPeriod] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 });
  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(true);
  const [reportError, setReportError] = useState(false);
  const [exporting, setExporting] = useState("");

  const [kpiDefinitions, setKpiDefinitions] = useState([]);
  const [kpiLoading, setKpiLoading] = useState(true);
  const [kpiError, setKpiError] = useState(false);
  const [kpiBusyId, setKpiBusyId] = useState(null);
  const [kpiToDelete, setKpiToDelete] = useState(null);

  const loadReport = async () => {
    setReportLoading(true);
    setReportError(false);
    try {
      setReport(await getTiMonthlyReport(period));
    } catch (error) {
      setReportError(true);
      showToast(error?.response?.data?.message || "No se pudo cargar el reporte mensual", "error");
    } finally {
      setReportLoading(false);
    }
  };

  const loadKpiDefinitions = async () => {
    setKpiLoading(true);
    setKpiError(false);
    try {
      const data = await listTiKpiDefinitions();
      setKpiDefinitions(Array.isArray(data) ? data : []);
    } catch (error) {
      setKpiError(true);
      showToast(error?.response?.data?.message || "No se pudieron cargar los KPIs", "error");
    } finally {
      setKpiLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period.year, period.month]);

  useEffect(() => {
    loadKpiDefinitions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleExport = async (format) => {
    setExporting(format);
    try {
      const { blob, filename } = await exportTiMonthlyReport({ ...period, format });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo exportar el reporte", "error");
    } finally {
      setExporting("");
    }
  };

  const confirmDeleteKpi = async () => {
    if (!kpiToDelete) return;
    const { id } = kpiToDelete;
    setKpiBusyId(id);
    try {
      await deleteTiKpiDefinition(id);
      showToast("KPI eliminado", "success");
      setKpiToDelete(null);
      await loadKpiDefinitions();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo eliminar el KPI", "error");
    } finally {
      setKpiBusyId(null);
    }
  };

  const handleMoveKpi = async (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= kpiDefinitions.length) return;
    const reordered = [...kpiDefinitions];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];
    const payload = reordered.map((def, idx) => ({ id: def.id, display_order: idx }));
    setKpiBusyId(reordered[index].id);
    try {
      await reorderTiKpiDefinitions(payload);
      await loadKpiDefinitions();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo reordenar", "error");
    } finally {
      setKpiBusyId(null);
    }
  };

  const trendByTypeData = useMemo(() => {
    if (!report?.trend?.byType?.length) return null;
    return {
      labels: report.trend.total.labels.map(monthKeyToLabel),
      datasets: report.trend.byType.map((series, idx) => ({
        label: toStatusLabel(series.ticket_type, "Sin tipo"),
        data: series.data,
        backgroundColor: DATA_SERIES_COLORS[idx % DATA_SERIES_COLORS.length],
        borderRadius: 4,
      })),
    };
  }, [report]);

  const statusDoughnutData = useMemo(() => {
    if (!report?.volume?.byStatus?.length) return null;
    return {
      labels: report.volume.byStatus.map((r) => toStatusLabel(r.label)),
      datasets: [{
        data: report.volume.byStatus.map((r) => r.total),
        backgroundColor: report.volume.byStatus.map((r) => STATUS_TONE_HEX[statusToTone(r.label)] || STATUS_TONE_HEX.neutral),
        borderWidth: 2,
        borderColor: "#ffffff",
      }],
    };
  }, [report]);

  const slaTrendData = useMemo(() => {
    if (!report?.sla?.trend?.labels?.length) return null;
    return {
      labels: report.sla.trend.labels.map(monthKeyToLabel),
      datasets: [
        { label: "Respuesta a tiempo (%)", data: report.sla.trend.responseData, backgroundColor: DATA_SERIES_COLORS[0], borderRadius: 4 },
        { label: "Resolución a tiempo (%)", data: report.sla.trend.resolutionData, backgroundColor: DATA_SERIES_COLORS[1], borderRadius: 4 },
      ],
    };
  }, [report]);

  const rankingData = useMemo(() => {
    if (!report?.technicianRanking?.length) return null;
    return {
      labels: report.technicianRanking.map((r) => r.technicianName),
      datasets: [{ label: "Tickets resueltos", data: report.technicianRanking.map((r) => r.resolvedCount), backgroundColor: DATA_SERIES_COLORS[0], borderRadius: 4 }],
    };
  }, [report]);

  const slaPct = report?.sla?.resolutionCompliancePct;
  const slaLow = slaPct !== null && slaPct !== undefined && slaPct < 80;
  const monthLabel = `${MONTH_LABELS[period.month - 1] || ""} ${period.year}`;

  return (
    <div className={`${WORKSPACE_PAGE_CLASS} mx-auto w-full max-w-[1400px] gap-5`}>
      <PageHero
        eyebrow="Workspace TI · Solo jefatura de TI"
        title="Reportes y KPIs"
        subtitle="Mira cómo atiende el equipo cada mes, descarga el reporte y define los tiempos de respuesta y los indicadores que ve todo TI."
        icon={FiBarChart2}
        accents={[FiTrendingUp, FiTarget, FiPieChart]}
        chips={[{ icon: FiCheckCircle, label: monthLabel }]}
        actions={
          <>
            <HeroButton icon={FiArrowLeft} onClick={() => navigate("/dashboard/ti/workspace")}>Volver a tickets</HeroButton>
            <HeroButton icon={FiPlus} primary onClick={() => navigate("/dashboard/ti/workspace/reportes/kpis/nuevo")}>Nuevo KPI</HeroButton>
          </>
        }
      />

      {/* A. Reporte mensual */}
      <SectionCard
        index={1}
        icon={FiPieChart}
        tone="bg-sky-50 text-sky-600"
        title="Reporte mensual"
        subtitle="Elige el mes y descarga el informe"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              aria-label="Mes del reporte"
              value={`${period.year}-${String(period.month).padStart(2, "0")}`}
              onChange={(e) => {
                const [y, m] = e.target.value.split("-");
                if (y && m) setPeriod({ year: Number(y), month: Number(m) });
              }}
              className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />
            <HeroButton icon={FiRefreshCw} onClick={loadReport} disabled={reportLoading}>Actualizar</HeroButton>
            <HeroButton icon={FiDownload} onClick={() => handleExport("pdf")} disabled={Boolean(exporting)}>{exporting === "pdf" ? "Generando…" : "PDF"}</HeroButton>
            <HeroButton icon={FiDownload} onClick={() => handleExport("xlsx")} disabled={Boolean(exporting)}>{exporting === "xlsx" ? "Generando…" : "Excel"}</HeroButton>
          </div>
        }
      >
        <div className="space-y-4 p-4">
          {reportError ? (
            <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              No se pudo cargar el reporte de este mes. Intenta con Actualizar.
            </div>
          ) : null}

          {reportLoading || !report ? (
            !reportError ? (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Skeleton /><Skeleton /><Skeleton />
                </div>
                <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
              </>
            ) : null
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <KpiTile index={0} icon={FiInbox} tone="bg-blue-50 text-blue-600" label="Tickets del mes" value={report.volume.total} hint={monthLabel} />
                <KpiTile
                  index={1}
                  icon={slaLow ? FiAlertTriangle : FiCheckCircle}
                  tone={slaLow ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600"}
                  label="Resueltos a tiempo"
                  value={slaPct !== null && slaPct !== undefined ? `${slaPct}%` : "-"}
                  hint={slaLow ? "Por debajo de la meta de 80 %" : "Cumplimiento del plazo de resolución"}
                />
                <KpiTile
                  index={2}
                  icon={FiStar}
                  tone="bg-indigo-50 text-indigo-600"
                  label="Satisfacción promedio"
                  value={report.csat.average ? `${report.csat.average} / 5` : "-"}
                  hint={`${report.csat.responses} respuestas`}
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <SectionCard index={2} icon={FiTrendingUp} tone="bg-sky-50 text-sky-600" title="Tickets por tipo" subtitle="Últimos 6 meses">
                  <ChartBox empty="No hay tickets en el rango.">
                    {trendByTypeData ? <Bar data={trendByTypeData} options={{ ...chartOptions, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } } }} aria-label="Tendencia mensual de tickets por tipo" /> : null}
                  </ChartBox>
                </SectionCard>

                <SectionCard index={3} icon={FiPieChart} tone="bg-amber-50 text-amber-600" title="Tickets por estado" subtitle="Mes elegido">
                  <ChartBox empty="Sin tickets este mes.">
                    {statusDoughnutData ? <Doughnut data={statusDoughnutData} options={chartOptions} aria-label="Distribución de tickets por estado" /> : null}
                  </ChartBox>
                </SectionCard>

                <SectionCard index={4} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" title="Cumplimiento de plazos" subtitle="Respuesta y resolución a tiempo, últimos 6 meses">
                  <ChartBox empty="Sin datos de plazos en el rango.">
                    {slaTrendData ? <Bar data={slaTrendData} options={{ ...chartOptions, scales: { y: { beginAtZero: true, max: 100 } } }} aria-label="Cumplimiento de plazos de respuesta y resolución" /> : null}
                  </ChartBox>
                </SectionCard>

                <SectionCard index={5} icon={FiUsers} tone="bg-indigo-50 text-indigo-600" title="Quién resolvió más" subtitle="Tickets resueltos por técnico, mes elegido">
                  <ChartBox empty="Sin tickets resueltos asignados este mes.">
                    {rankingData ? <Bar data={rankingData} options={{ ...chartOptions, indexAxis: "y", plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true } } }} aria-label="Ranking de técnicos por tickets resueltos" /> : null}
                  </ChartBox>
                </SectionCard>
              </div>

              {report.kpis.length > 0 ? (
                <SectionCard index={6} icon={FiTarget} tone="bg-blue-50 text-blue-600" title="KPIs configurados" subtitle="Valor del mes frente a su meta">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[520px]">
                      <thead className="bg-slate-50">
                        <tr>{["KPI", "Valor", "Meta", "¿Cumple?"].map((l) => <th key={l} className={TH}>{l}</th>)}</tr>
                      </thead>
                      <tbody>
                        {report.kpis.map((def) => (
                          <tr key={def.id} className="border-t border-slate-100 hover:bg-slate-50">
                            <td className={TD}>{def.name}</td>
                            <td className={TD}>{def.value ?? "-"} {def.unit || ""}</td>
                            <td className={`${TD} text-slate-600`}>{def.goal_value !== null ? `${def.goal_direction === "lte" ? "≤" : "≥"} ${def.goal_value}` : "-"}</td>
                            <td className={TD}>
                              {def.meets_goal === null || def.meets_goal === undefined ? (
                                "-"
                              ) : (
                                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${def.meets_goal ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                                  {def.meets_goal ? "Cumple" : "No cumple"}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </SectionCard>
              ) : null}

              <SectionCard index={7} icon={FiInbox} tone="bg-slate-100 text-slate-600" title="Detalle del mes" subtitle="Cuántos tickets por tipo y por prioridad">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[420px]">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className={TH}>Tipo</th>
                        <th className={`${TH} text-right`}>Tickets</th>
                        <th className={TH}>Prioridad</th>
                        <th className={`${TH} text-right`}>Tickets</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: Math.max(report.volume.byType.length, report.volume.byPriority.length) }).map((_, i) => (
                        <tr key={i} className="border-t border-slate-100 hover:bg-slate-50">
                          <td className={TD}>{report.volume.byType[i] ? toStatusLabel(report.volume.byType[i].label) : ""}</td>
                          <td className={`${TD} text-right font-semibold`}>{report.volume.byType[i]?.total ?? ""}</td>
                          <td className={TD}>{report.volume.byPriority[i] ? toStatusLabel(report.volume.byPriority[i].label) : ""}</td>
                          <td className={`${TD} text-right font-semibold`}>{report.volume.byPriority[i]?.total ?? ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SectionCard>
            </>
          )}
        </div>
      </SectionCard>

      {/* B. Tiempos de respuesta (SLA) */}
      <TicketSlaPoliciesCard index={2} />

      {/* C. Administrar KPIs */}
      <SectionCard
        index={3}
        icon={FiSliders}
        tone="bg-indigo-50 text-indigo-600"
        title="Administrar KPIs"
        subtitle="Define qué indicadores ve el equipo y en qué orden"
        actions={<HeroButton icon={FiPlus} primary onClick={() => navigate("/dashboard/ti/workspace/reportes/kpis/nuevo")}>Nuevo KPI</HeroButton>}
      >
        {kpiError ? (
          <div role="alert" className="m-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            No se pudieron cargar los KPIs. Intenta con Actualizar.
          </div>
        ) : null}
        {kpiLoading ? (
          <div className="space-y-2 p-4"><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
        ) : kpiDefinitions.length === 0 && !kpiError ? (
          <EmptyIllustrated
            icon={FiTarget}
            accents={[FiTrendingUp]}
            tone="sky"
            title="Aún no hay KPIs configurados"
            description="Crea el primero para que el equipo vea sus metas en el tablero de tickets."
            action={<HeroButton icon={FiPlus} primary onClick={() => navigate("/dashboard/ti/workspace/reportes/kpis/nuevo")}>Crear el primer KPI</HeroButton>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead className="bg-slate-50">
                <tr>{["Nombre", "Qué mide", "Meta", "Dónde se ve", "Acciones"].map((l) => <th key={l} className={TH}>{l}</th>)}</tr>
              </thead>
              <tbody>
                {kpiDefinitions.map((def, index) => (
                  <tr key={def.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className={TD}>
                      {def.name}
                      {!def.is_active ? <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">Inactivo</span> : null}
                    </td>
                    <td className={`${TD} text-xs text-slate-600`}>{def.metric_label}</td>
                    <td className={`${TD} text-xs text-slate-600`}>{def.goal_value !== null ? `${def.goal_direction === "lte" ? "≤" : "≥"} ${def.goal_value} ${def.unit || ""}` : "-"}</td>
                    <td className={`${TD} text-xs text-slate-600`}>
                      {[def.show_in_workspace ? "Tablero de tickets" : null, def.show_in_reports ? "Reporte mensual" : null].filter(Boolean).join(" y ") || "-"}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <button type="button" aria-label="Subir" title="Subir" disabled={index === 0 || Boolean(kpiBusyId)} onClick={() => handleMoveKpi(index, -1)} className={`${iconBtn} text-slate-600`}><FiArrowUp size={14} /></button>
                        <button type="button" aria-label="Bajar" title="Bajar" disabled={index === kpiDefinitions.length - 1 || Boolean(kpiBusyId)} onClick={() => handleMoveKpi(index, 1)} className={`${iconBtn} text-slate-600`}><FiArrowDown size={14} /></button>
                        <button type="button" aria-label="Editar" title="Editar" onClick={() => navigate(`/dashboard/ti/workspace/reportes/kpis/${def.id}/editar`)} className={`${iconBtn} text-blue-600`}><FiEdit2 size={14} /></button>
                        <button type="button" aria-label="Eliminar" title="Eliminar" disabled={kpiBusyId === def.id} onClick={() => setKpiToDelete(def)} className={`${iconBtn} text-rose-600`}><FiTrash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <Modal open={Boolean(kpiToDelete)} onClose={() => setKpiToDelete(null)} title="Eliminar KPI">
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-rose-100 bg-rose-50/60 p-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600"><FiAlertTriangle size={18} aria-hidden="true" /></span>
            <p className="text-sm text-slate-700">
              Vas a eliminar <span className="font-semibold text-slate-900">{kpiToDelete?.name}</span>. Dejará de verse en el tablero y en el reporte, y no se puede deshacer.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setKpiToDelete(null)} disabled={Boolean(kpiBusyId)} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] disabled:opacity-60">Cancelar</button>
            <button type="button" onClick={confirmDeleteKpi} disabled={Boolean(kpiBusyId)} className="rounded-xl border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 active:scale-[0.97] disabled:opacity-60">
              {kpiBusyId ? "Eliminando…" : "Eliminar KPI"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default TicketsReports;
