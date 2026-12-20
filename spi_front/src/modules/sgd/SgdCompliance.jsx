import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiAlertTriangle, FiBookOpen, FiCalendar, FiCopy, FiMessageCircle, FiRefreshCw, FiUsers } from "react-icons/fi";
import { KpiTile, SectionCard } from "../../core/ui/components/PageKit";
import { getSgdCompliance, sgdErrorMessage } from "../../core/api/sgdApi";
import { formatDate, formatDay, statusOf } from "./sgdKit";

const Row = ({ to, code, title, meta, tone = "text-slate-600" }) => (
  <li>
    <Link to={to} className="flex flex-col gap-0.5 rounded-2xl border border-slate-200 px-3 py-2 hover:bg-slate-50">
      <span className="text-sm"><span className="whitespace-nowrap font-mono text-xs font-semibold text-slate-700">{code}</span> <span className="font-medium text-slate-900">{title}</span></span>
      <span className={`text-xs ${tone}`}>{meta}</span>
    </Link>
  </li>
);
const Empty = ({ text }) => <p className="text-sm text-slate-600">{text}</p>;

// Panel de Calidad: lectura por área, revisiones por vencer, plazos vencidos, solicitudes y copias por retirar.
export default function SgdCompliance() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    setLoading(true);
    getSgdCompliance().then((d) => { setData(d); setError(""); })
      .catch((err) => setError(sgdErrorMessage(err, "No se pudo cargar el panel. Intenta con Actualizar.")))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (loading && !data) return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />)}</div>;
  if (error) return <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>;
  const total = data.by_area.reduce((s, a) => s + a.total, 0);
  const done = data.by_area.reduce((s, a) => s + a.done, 0);
  const overdueReviews = data.reviews.filter((r) => r.days_left < 0).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile index={0} icon={FiBookOpen} tone="bg-emerald-50 text-emerald-600" label="Lectura confirmada" value={total ? `${Math.round((done / total) * 100)} %` : "—"} hint={`${done} de ${total}`} />
        <KpiTile index={1} icon={FiCalendar} tone={overdueReviews ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-600"} label="Revisiones vencidas" value={overdueReviews} hint={`${data.reviews.length} en los próximos 90 días`} />
        <KpiTile index={2} icon={FiAlertTriangle} tone="bg-rose-50 text-rose-600" label="Plazos vencidos" value={data.overdue_stages.length} hint="Revisión, corrección o aprobación" />
        <KpiTile index={3} icon={FiMessageCircle} tone="bg-indigo-50 text-indigo-600" label="Solicitudes abiertas" value={data.open_requests.length} />
      </div>

      <SectionCard index={1} icon={FiUsers} tone="bg-emerald-50 text-emerald-600" title="Lectura por área" subtitle="Confirmaciones «Leí y entendí» de las versiones vigentes."
        actions={<button type="button" onClick={load} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"><FiRefreshCw size={15} aria-hidden="true" /> Actualizar</button>}>
        <ul className="flex flex-col gap-3 p-4 sm:p-5">
          {!data.by_area.length && <Empty text="Aún no hay lecturas pedidas." />}
          {data.by_area.map((a) => {
            const pct = a.total ? Math.round((a.done / a.total) * 100) : 0;
            return (
              <li key={a.area}>
                <div className="flex items-center justify-between text-sm"><span className="font-medium text-slate-800">{a.area}</span><span className="text-slate-600">{a.done} de {a.total} · {pct} %</span></div>
                <div className="mt-1 h-2 rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Lectura de ${a.area}`}>
                  <div className={`h-2 rounded-full ${pct >= 90 ? "bg-emerald-500" : pct >= 50 ? "bg-amber-400" : "bg-rose-400"}`} style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard index={2} icon={FiCalendar} tone="bg-amber-50 text-amber-600" title="Revisiones periódicas" subtitle="Vencidas y en los próximos 90 días.">
          <ul className="flex flex-col gap-2 p-4 sm:p-5">
            {!data.reviews.length && <Empty text="Ninguna revisión vence en los próximos 90 días." />}
            {data.reviews.map((r) => (
              <Row key={r.id} to={`/dashboard/sgd/${r.id}`} code={r.code} title={r.title}
                meta={r.days_left < 0 ? `Vencida el ${formatDay(r.review_due_at)}` : `Revisar antes de ${formatDay(r.review_due_at)} (en ${r.days_left} días)`}
                tone={r.days_left < 0 ? "text-rose-700" : "text-amber-700"} />
            ))}
          </ul>
        </SectionCard>
        <SectionCard index={3} icon={FiAlertTriangle} tone="bg-rose-50 text-rose-600" title="Versiones con plazo vencido" subtitle="Ya se avisó a Calidad y al jefe del responsable.">
          <ul className="flex flex-col gap-2 p-4 sm:p-5">
            {!data.overdue_stages.length && <Empty text="Nada vencido." />}
            {data.overdue_stages.map((r) => (
              <Row key={`${r.id}-${r.version_number}`} to={`/dashboard/sgd/${r.id}`} code={r.code} title={r.title}
                meta={`V${r.version_number} · ${statusOf(r.status).label} · venció ${formatDate(r.stage_due_at)}`} tone="text-rose-700" />
            ))}
          </ul>
        </SectionCard>
        <SectionCard index={4} icon={FiBookOpen} tone="bg-sky-50 text-sky-600" title="Lecturas pendientes más antiguas">
          <ul className="flex flex-col gap-2 p-4 sm:p-5">
            {!data.oldest_pending.length && <Empty text="Todos confirmaron sus lecturas." />}
            {data.oldest_pending.map((r, i) => (
              <Row key={`${r.id}-${i}`} to={`/dashboard/sgd/${r.id}`} code={r.code} title={r.title} meta={`${r.fullname} · pedido ${formatDate(r.notified_at)}`} />
            ))}
          </ul>
        </SectionCard>
        <SectionCard index={5} icon={FiMessageCircle} tone="bg-indigo-50 text-indigo-600" title="Solicitudes de cambio abiertas">
          <ul className="flex flex-col gap-2 p-4 sm:p-5">
            {!data.open_requests.length && <Empty text="No hay solicitudes abiertas." />}
            {data.open_requests.map((r) => (
              <Row key={r.id} to={`/dashboard/sgd/${r.document_id}`} code={r.code} title={r.title} meta={`${r.requested_by_name} · ${formatDate(r.created_at)}`} />
            ))}
          </ul>
        </SectionCard>
        <SectionCard index={6} icon={FiCopy} tone="bg-amber-50 text-amber-600" title="Copias controladas por retirar" subtitle="Copias físicas de versiones que ya no están vigentes.">
          <ul className="flex flex-col gap-2 p-4 sm:p-5">
            {!data.copies_to_withdraw.length && <Empty text="No hay copias por retirar." />}
            {data.copies_to_withdraw.map((r) => (
              <Row key={r.id} to={`/dashboard/sgd/${r.document_id}`} code={r.code} title={r.title} meta={`${r.recipient} · V${r.version_number}`} tone="text-amber-700" />
            ))}
          </ul>
        </SectionCard>
      </div>
    </div>
  );
}
