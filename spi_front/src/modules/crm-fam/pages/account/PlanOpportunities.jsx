// Historia del plan: las oportunidades de la cuenta a lo largo del tiempo, agrupadas por año.
// Marca cuáles cuentan para la meta del plan (vendidas dentro de su periodo; mismo criterio del avance).
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FiCheckCircle, FiClock } from "react-icons/fi";
import { fetchAccountPlanOpportunities } from "../../../../core/api/crmFamApi";
import { Badge, cx, EmptyState, ErrorNote, SkeletonRows } from "../../ui/kit";
import { date, money, number } from "../../ui/format";
import { opportunityStatus } from "../../ui/status";
import { useLoad } from "../../ui/useLoad";

const FILTERS = [
  { id: "all", label: "Todas" },
  { id: "plan", label: "Cuentan para la meta", test: (o) => o.counts_for_plan },
  { id: "open", label: "Abiertas", test: (o) => o.status === "open" && !o.is_sold },
  { id: "lost", label: "Perdidas", test: (o) => o.status === "lost" },
];

const statusOf = (o) => {
  if (o.status === "open" && o.is_sold) return { label: "Vendida (contrato)", tone: "success" };
  return opportunityStatus(o.status);
};

export default function PlanOpportunities({ accountId, planId }) {
  const [filter, setFilter] = useState("all");
  const { data, loading, error, reload } = useLoad(
    () => (planId ? fetchAccountPlanOpportunities(accountId, planId) : Promise.resolve([])),
    [accountId, planId],
    { keepData: false, fallback: "No se pudo cargar la historia del plan." }
  );
  const rows = useMemo(() => (Array.isArray(data) ? data : []), [data]);

  const years = useMemo(() => {
    const test = FILTERS.find((f) => f.id === filter)?.test;
    const groups = new Map();
    for (const o of rows) {
      const y = String(o.event_date || "").slice(0, 4) || "Sin fecha";
      if (!groups.has(y)) groups.set(y, { year: y, items: [], sold: 0, won: 0, lost: 0, open: 0 });
      const g = groups.get(y);
      if (o.is_sold) { g.sold += Number(o.sold_value) || 0; g.won += 1; }
      else if (o.status === "lost") g.lost += 1;
      else if (o.status === "open") g.open += 1;
      if (!test || test(o)) g.items.push(o);
    }
    return [...groups.values()];
  }, [rows, filter]);

  if (!planId) return null;
  if (loading && !rows.length) return <SkeletonRows rows={4} />;
  if (error) return <ErrorNote message={error} onRetry={reload} className="m-4" />;
  if (!rows.length) return <EmptyState title="Esta cuenta aún no tiene oportunidades" hint="Cuando se cree una oportunidad para la cuenta aparecerá aquí, con su resultado y si suma a la meta." />;

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Filtrar oportunidades">
        {FILTERS.map((f) => {
          const count = f.test ? rows.filter(f.test).length : rows.length;
          const active = filter === f.id;
          return (
            <button key={f.id} type="button" role="tab" aria-selected={active} onClick={() => setFilter(f.id)}
              className={cx("inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-full border px-3 text-sm transition sm:min-h-[36px]",
                active ? "border-blue-200 bg-blue-50 font-medium text-blue-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50")}>
              {f.label}
              <span className={cx("rounded-full px-2 text-xs", active ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-600")}>{count}</span>
            </button>
          );
        })}
      </div>

      {years.map((g) => (
        <section key={g.year} aria-label={`Año ${g.year}`}>
          <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-slate-100 pb-2">
            <h3 className="mb-0 text-base font-semibold text-slate-900">{g.year}</h3>
            <p className="mb-0 text-xs text-slate-600">
              Vendido <span className="fam-numeric font-medium text-slate-900">{money(g.sold)}</span> · {number(g.won)} ganada{g.won === 1 ? "" : "s"} · {number(g.lost)} perdida{g.lost === 1 ? "" : "s"} · {number(g.open)} abierta{g.open === 1 ? "" : "s"}
            </p>
          </header>
          {g.items.length === 0 ? (
            <p className="mb-0 py-3 text-sm text-slate-600">Ninguna con este filtro.</p>
          ) : (
            <ul className="mb-0 divide-y divide-slate-100 pl-0">
              {g.items.map((o) => {
                const st = statusOf(o);
                const amount = o.is_sold ? o.sold_value : o.estimated_amount;
                return (
                  <li key={o.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:gap-4">
                    <span className="fam-numeric w-24 shrink-0 text-xs text-slate-600">{date(String(o.event_date).slice(0, 10))}</span>
                    <span className="min-w-0 flex-1">
                      <Link to={`/dashboard/crm-fam/opportunities/${o.id}`} className="break-words text-sm font-medium text-slate-900 hover:text-blue-700 hover:underline">{o.name}</Link>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {o.status === "open" && o.stage_name && !o.is_sold && <Badge tone="neutral">{o.stage_name}</Badge>}
                        {o.counts_for_plan && <Badge tone="success"><FiCheckCircle className="mr-1 h-3 w-3" aria-hidden="true" />Cuenta para la meta</Badge>}
                        {o.is_sold && !o.in_period && <Badge tone="neutral"><FiClock className="mr-1 h-3 w-3" aria-hidden="true" />Fuera del periodo</Badge>}
                      </span>
                      <span className="mt-1 block text-xs text-slate-600">
                        {o.opportunity_code ? `${o.opportunity_code} · ` : ""}{o.owner_name || "Sin responsable"}
                        {o.status === "lost" && o.lost_reason ? ` · Motivo: ${o.lost_reason}` : ""}
                      </span>
                    </span>
                    <span className="fam-numeric shrink-0 text-sm font-medium text-slate-900 sm:text-right">{money(amount)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
