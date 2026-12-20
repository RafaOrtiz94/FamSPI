import React, { useCallback, useEffect, useState } from "react";
import { FiActivity, FiAlertTriangle, FiBarChart2, FiClock, FiRefreshCw, FiTrendingUp, FiZap } from "react-icons/fi";
import { getBusinessCaseObservabilityDashboard } from "../../../core/api/businessCaseApi";
import { EmptyIllustrated, HeroButton, PageHero, SectionCard, StatTile } from "../../../core/ui/components/PageKit";

const percent = (value = 0) => `${(Number(value || 0) * 100).toFixed(2)} %`;

const formatCapturedAt = (value) => {
  if (!value) return "sin dato";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" });
};

const EndpointTable = ({ title, icon, tone, rows = [], loading, index }) => (
  <SectionCard icon={icon} tone={tone} title={title} index={index}>
    {loading ? (
      <div className="space-y-2 p-4">
        {[0, 1, 2].map((i) => <div key={i} className="h-9 animate-pulse rounded-xl bg-slate-100" />)}
      </div>
    ) : rows.length === 0 ? (
      <EmptyIllustrated icon={FiActivity} tone="sky" title="Sin tráfico en esta ventana" description="Cuando haya solicitudes al módulo aparecerán aquí. Prueba con Actualizar más tarde." />
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <tr>
              <th className="px-4 py-2.5 text-left">Ruta</th>
              <th className="px-4 py-2.5 text-right">Solicitudes</th>
              <th className="px-4 py-2.5 text-right">P95</th>
              <th className="px-4 py-2.5 text-right">Errores</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${title}-${row.endpoint}`} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-800">{row.endpoint}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{row.total}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{row.p95_ms} ms</td>
                <td className={`px-4 py-2.5 text-right tabular-nums ${Number(row.error_rate) > 0.05 ? "font-semibold text-rose-700" : "text-slate-700"}`}>{percent(row.error_rate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </SectionCard>
);

export default function BusinessCaseObservabilityDashboard() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const snapshot = await getBusinessCaseObservabilityDashboard();
      setData(snapshot || null);
    } catch (err) {
      setError("No se pudieron cargar las métricas del Business Case. Intenta con Actualizar.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const summary = data?.summary || {};

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 pb-24">
      <PageHero
        eyebrow="Business Case · Observabilidad"
        title="Salud del módulo Business Case"
        subtitle={`Últimos ${data?.window_minutes || 15} minutos de solicitudes al módulo: tiempos de respuesta y errores por ruta.`}
        icon={FiActivity}
        accents={[FiBarChart2, FiClock]}
        chips={[{ label: `Medido: ${formatCapturedAt(data?.captured_at)}`, icon: FiClock }]}
        actions={<HeroButton icon={FiRefreshCw} onClick={loadData} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>}
      />

      {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</div>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile index={0} loading={loading} icon={FiClock} tone="bg-sky-50 text-sky-600" label="P95 global" value={`${summary.p95_ms || 0} ms`} hint="95 % responde en menos de esto" />
        <StatTile index={1} loading={loading} icon={FiAlertTriangle} tone={Number(summary.error_rate) > 0.05 ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"} label="Errores" value={percent(summary.error_rate)} hint="Del total de solicitudes" />
        <StatTile index={2} loading={loading} icon={FiTrendingUp} tone="bg-indigo-50 text-indigo-600" label="Solicitudes" value={summary.total_requests || 0} hint="En la ventana medida" />
      </div>

      <EndpointTable index={2} loading={loading} icon={FiTrendingUp} tone="bg-sky-50 text-sky-600" title="Rutas con más tráfico" rows={data?.top_endpoints || []} />
      <EndpointTable index={3} loading={loading} icon={FiClock} tone="bg-amber-50 text-amber-600" title="Rutas más lentas (P95)" rows={data?.top_latency || []} />
      <EndpointTable index={4} loading={loading} icon={FiZap} tone="bg-rose-50 text-rose-600" title="Rutas con más errores" rows={data?.top_error_rate || []} />
    </div>
  );
}
