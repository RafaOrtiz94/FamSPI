// Planes de cuenta: todos los planes visibles en un solo lugar, con su avance contra la meta y el
// ritmo esperado a hoy. El asesor ve los suyos; jefe y gerencia, todo el equipo y el resumen por vendedor.
// Esqueleto B (lista de expedientes): cabecera → indicadores que filtran → vistas y filtros → tarjetas.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiAlertTriangle, FiCheckCircle, FiExternalLink, FiFlag, FiPlus, FiRefreshCw, FiTarget, FiTrendingUp, FiUsers,
} from "react-icons/fi";
import { useAuth } from "../../../core/auth/AuthContext";
import { useUI } from "../../../core/ui/UIContext";
import { fadeUp } from "../../../core/ui/components/PageKit";
import { fetchPlansBoard } from "../../../core/api/crmFamApi";
import {
  Badge, Btn, cx, EmptyState, ErrorNote, FilterChip, PageHeader, Panel, SearchInput, SelectInput, Skeleton, Tabs,
} from "../ui/kit";
import { money, number } from "../ui/format";
import { accountClassification } from "../ui/status";
import { isManager } from "../ui/roles";
import { useLoad } from "../ui/useLoad";
import { useUrlState } from "../ui/useUrlState";
import { PACE_ORDER, PlanProgress, planPace, planPeriodLabel, planYears } from "../ui/plans";
import { PlanFormModal } from "./account/AccountPlans";

const BASE = "/dashboard/crm-fam";
const PACE_FILTERS = [
  { value: "", label: "Todos los ritmos" },
  { value: "behind", label: "Atrasados o vencidos" },
  { value: "watch", label: "Atención" },
  { value: "on_track", label: "En ritmo" },
  { value: "met", label: "Meta cumplida" },
  { value: "upcoming", label: "Por iniciar" },
];
const matchesPace = (pace, filter) => {
  if (!filter) return true;
  if (filter === "behind") return pace.key === "behind" || pace.key === "expired";
  if (filter === "met") return pace.key === "met" || pace.key === "closed_met";
  return pace.key === filter;
};
const SORTS = {
  urgent: { label: "Lo urgente primero", fn: (a, b) => PACE_ORDER[a.pace.key] - PACE_ORDER[b.pace.key] || b.pace.gap - a.pace.gap },
  target: { label: "Meta más alta", fn: (a, b) => b.target_amount - a.target_amount },
  progress: { label: "Menor avance", fn: (a, b) => (a.pace.achieved ?? 0) - (b.pace.achieved ?? 0) },
  closing: { label: "Cierra antes", fn: (a, b) => String(a.period_end || "9999").localeCompare(String(b.period_end || "9999")) },
};

// Indicador que filtra la lista (KpiTile del sistema con la forma del kit del CRM).
function KpiFilter({ icon: Icon, tone, label, value, hint, active, onClick, index }) {
  const reduce = useReducedMotion();
  const Tag = onClick ? motion.button : motion.div;
  return (
    <Tag
      {...fadeUp(reduce, index)}
      {...(onClick ? { type: "button", onClick, "aria-pressed": active, whileTap: reduce ? undefined : { scale: 0.97 } } : {})}
      className={cx(
        "flex min-w-0 flex-col gap-2 rounded-2xl border bg-white p-3 text-left sm:flex-row sm:items-center sm:gap-3 sm:p-4",
        active ? "border-blue-300 ring-2 ring-blue-100" : "border-slate-200",
        onClick && "transition hover:-translate-y-0.5 hover:shadow-md hover:shadow-sky-100",
      )}
    >
      <span className={cx("inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tone)}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
      <span className="min-w-0">
        <span className="block text-[13px] text-slate-600">{label}</span>
        <span className="fam-numeric block text-xl font-semibold text-slate-900 sm:text-2xl">{value}</span>
        {hint && <span className="block text-xs text-slate-600">{hint}</span>}
      </span>
    </Tag>
  );
}

function PlanCard({ plan, index }) {
  const reduce = useReducedMotion();
  const tier = plan.account_classification ? accountClassification(plan.account_classification) : null;
  const { pace } = plan;
  return (
    <motion.article {...fadeUp(reduce, Math.min(index, 6))} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-4 transition hover:shadow-md hover:shadow-sky-100">
      <div className="flex items-start gap-3">
        <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 sm:inline-flex"><FiFlag className="h-[18px] w-[18px]" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`${BASE}/accounts/${plan.account_id}?tab=planes&plan=${plan.id}`} className="-my-2 inline-flex min-h-[40px] min-w-0 items-center break-words py-2 text-sm font-semibold text-slate-900 hover:text-blue-700 hover:underline sm:my-0 sm:min-h-0 sm:py-0">
              {plan.account_name}
            </Link>
            {tier && tier.label !== "Normal" && <Badge tone={tier.tone}>{tier.label}</Badge>}
          </div>
          <p className="mb-0 mt-0.5 text-[13px] text-slate-600">{plan.name} · {planPeriodLabel(plan)}</p>
        </div>
        <Badge tone={pace.tone} className="shrink-0">{pace.label}</Badge>
      </div>
      <PlanProgress plan={plan} pace={pace} className="mt-4" />
      <dl className="mb-0 mt-3 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-slate-100 pt-3 text-xs">
        <div className="min-w-0"><dt className="text-slate-600">Falta por vender</dt><dd className="fam-numeric mb-0 text-sm font-medium text-slate-900">{money(plan.remaining_amount)}</dd></div>
        <div className="min-w-0"><dt className="text-slate-600">Pipeline abierto</dt><dd className="fam-numeric mb-0 text-sm font-medium text-slate-900">{money(plan.open_amount)} <span className="font-normal text-slate-600">· {number(plan.open_count)}</span></dd></div>
      </dl>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 truncate text-xs text-slate-600">{plan.seller_name || "Sin vendedor"}{plan.account_city ? ` · ${plan.account_city}` : ""}</span>
        <span className="flex gap-1">
          {plan.status === "active" && <Btn size="sm" variant="ghost" to={`${BASE}/opportunities?plan=${plan.id}`}>Embudo</Btn>}
          <Btn size="sm" to={`${BASE}/accounts/${plan.account_id}?tab=planes&plan=${plan.id}`} icon={FiExternalLink}>Abrir</Btn>
        </span>
      </div>
    </motion.article>
  );
}

// Resumen por vendedor: suma de metas y ventas de sus planes filtrados.
function SellerSummary({ rows }) {
  const sellers = useMemo(() => {
    const map = new Map();
    for (const p of rows) {
      const key = p.seller_user_id || 0;
      const s = map.get(key) || { id: key, name: p.seller_name || "Sin vendedor", plans: 0, target: 0, sold: 0, open: 0, behind: 0 };
      s.plans += 1; s.target += p.target_amount; s.sold += p.sold_amount; s.open += p.open_amount;
      if (p.pace.key === "behind" || p.pace.key === "expired") s.behind += 1;
      map.set(key, s);
    }
    return [...map.values()].sort((a, b) => b.target - a.target);
  }, [rows]);
  if (!sellers.length) return <EmptyState title="Sin planes con estos filtros" hint="Quita filtros para ver el resumen por vendedor." />;
  return (
    <ul className="mb-0 grid gap-3 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-3">
      {sellers.map((s) => {
        const pace = { achieved: s.target ? Math.round((s.sold / s.target) * 100) : null, expected: null, tone: s.behind ? "warning" : "success" };
        return (
          <li key={s.id} className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="mb-0 break-words text-sm font-semibold text-slate-900">{s.name}</p>
                <p className="mb-0 text-xs text-slate-600">{number(s.plans)} plan{s.plans === 1 ? "" : "es"} · pipeline {money(s.open)}</p>
              </div>
              {s.behind > 0 ? <Badge tone="danger" className="shrink-0">{s.behind} atrasado{s.behind === 1 ? "" : "s"}</Badge> : <Badge tone="success" className="shrink-0">Al día</Badge>}
            </div>
            <PlanProgress plan={{ sold_amount: s.sold, target_amount: s.target }} pace={pace} className="mt-3" />
          </li>
        );
      })}
    </ul>
  );
}

export default function PlansPage() {
  const { user } = useAuth();
  const { showToast } = useUI();
  const manager = isManager(user);
  const [url, setUrl] = useUrlState({ status: "active", view: "plans", q: "", seller: "", year: "", pace: "", sort: "urgent" });
  const [creating, setCreating] = useState(false);
  const load = useLoad(() => fetchPlansBoard("all"), [], { fallback: "No se pudieron cargar los planes de cuenta." });

  const all = useMemo(() => (Array.isArray(load.data) ? load.data : []).map((p) => ({ ...p, pace: planPace(p) })), [load.data]);
  const byStatus = useMemo(() => all.filter((p) => url.status === "all" || p.status === url.status), [all, url.status]);
  const sellers = useMemo(() => [...new Map(all.filter((p) => p.seller_user_id).map((p) => [String(p.seller_user_id), p.seller_name || "Sin nombre"])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], "es")), [all]);
  const years = useMemo(() => [...new Set(all.flatMap(planYears))].sort(), [all]);

  const term = url.q.trim().toLowerCase();
  const base = useMemo(() => byStatus.filter((p) => (!url.seller || String(p.seller_user_id) === url.seller)
    && (!url.year || planYears(p).includes(Number(url.year)))
    && (!term || `${p.account_name} ${p.name} ${p.seller_name || ""} ${p.account_city || ""}`.toLowerCase().includes(term))), [byStatus, url.seller, url.year, term]);
  const rows = useMemo(() => base.filter((p) => matchesPace(p.pace, url.pace)).sort(SORTS[url.sort]?.fn || SORTS.urgent.fn), [base, url.pace, url.sort]);

  const totals = useMemo(() => {
    const target = base.reduce((s, p) => s + p.target_amount, 0);
    const sold = base.reduce((s, p) => s + p.sold_amount, 0);
    return {
      target, sold, remaining: base.reduce((s, p) => s + p.remaining_amount, 0),
      pct: target ? Math.round((sold / target) * 100) : null,
      behind: base.filter((p) => matchesPace(p.pace, "behind")).length,
      met: base.filter((p) => matchesPace(p.pace, "met")).length,
    };
  }, [base]);
  const counts = useMemo(() => ({ active: all.filter((p) => p.status === "active").length, closed: all.filter((p) => p.status === "closed").length, all: all.length }), [all]);

  const hasFilters = Boolean(url.q || url.seller || url.year || url.pace);
  const clear = () => setUrl({ q: "", seller: "", year: "", pace: "" });
  const togglePace = (value) => setUrl({ pace: url.pace === value ? "" : value, view: "plans" });

  return (
    <div className="pb-24">
      <PageHeader
        title="Planes de cuenta"
        count={load.loading ? undefined : number(all.length)}
        context={manager ? "CRM comercial · Todo el equipo" : "CRM comercial · Tus planes"}
        icon={FiFlag}
        actions={(
          <>
            <Btn icon={FiRefreshCw} onClick={load.reload} loading={load.loading && Boolean(load.data)}>Actualizar</Btn>
            <Btn variant="primary" icon={FiPlus} onClick={() => setCreating(true)}>Nuevo plan</Btn>
          </>
        )}
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {load.loading && !load.data ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[92px] rounded-2xl" />) : (
            <>
              <KpiFilter index={0} icon={FiTarget} tone="bg-sky-50 text-sky-600" label="Meta de los planes" value={money(totals.target)} hint={`${number(base.length)} plan${base.length === 1 ? "" : "es"}`} />
              <KpiFilter index={1} icon={FiTrendingUp} tone="bg-blue-50 text-blue-600" label="Vendido" value={money(totals.sold)} hint={totals.pct !== null ? `${totals.pct} % de la meta · falta ${money(totals.remaining)}` : undefined} />
              <KpiFilter index={2} icon={FiAlertTriangle} tone="bg-rose-50 text-rose-600" label="Atrasados o vencidos" value={number(totals.behind)} hint="Toca para verlos" active={url.pace === "behind"} onClick={() => togglePace("behind")} />
              <KpiFilter index={3} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Meta cumplida" value={number(totals.met)} hint="Toca para verlos" active={url.pace === "met"} onClick={() => togglePace("met")} />
            </>
          )}
        </div>
      </PageHeader>

      <ErrorNote message={load.error} onRetry={load.reload} className="mb-4" />

      <Panel
        flush
        title={url.view === "sellers" ? "Avance por vendedor" : "Planes"}
        icon={url.view === "sellers" ? FiUsers : FiFlag}
        tone={url.view === "sellers" ? "bg-indigo-50 text-indigo-600" : "bg-emerald-50 text-emerald-600"}
        hint="La línea vertical marca cuánto deberías llevar vendido a hoy según el periodo del plan."
      >
        <div className="space-y-3 border-b border-slate-100 p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <Tabs label="Estado del plan" value={url.status} onChange={(v) => setUrl({ status: v })} tabs={[
              { value: "active", label: "Activos", count: counts.active },
              { value: "closed", label: "Cerrados", count: counts.closed },
              { value: "all", label: "Todos", count: counts.all },
            ]} />
            {manager && (
              <Tabs label="Vista" value={url.view} onChange={(v) => setUrl({ view: v })} tabs={[
                { value: "plans", label: "Por plan" },
                { value: "sellers", label: "Por vendedor" },
              ]} />
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
            <SearchInput value={url.q} onChange={(v) => setUrl({ q: v })} placeholder="Buscar cuenta, plan o ciudad…" label="Buscar planes" />
            {sellers.length > 1 && (
              <SelectInput aria-label="Vendedor" value={url.seller} onChange={(e) => setUrl({ seller: e.target.value })}>
                <option value="">Todos los vendedores</option>
                {sellers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </SelectInput>
            )}
            <SelectInput aria-label="Año" value={url.year} onChange={(e) => setUrl({ year: e.target.value })}>
              <option value="">Todos los años</option>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </SelectInput>
            <SelectInput aria-label="Ritmo" value={url.pace} onChange={(e) => setUrl({ pace: e.target.value })}>
              {PACE_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </SelectInput>
            <SelectInput aria-label="Orden" value={url.sort} onChange={(e) => setUrl({ sort: e.target.value })}>
              {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
            </SelectInput>
          </div>
          {hasFilters && (
            <div className="flex flex-wrap items-center gap-2">
              {url.seller && <FilterChip label={`Vendedor: ${sellers.find(([id]) => id === url.seller)?.[1] || "elegido"}`} onRemove={() => setUrl({ seller: "" })} />}
              {url.year && <FilterChip label={`Año: ${url.year}`} onRemove={() => setUrl({ year: "" })} />}
              {url.pace && <FilterChip label={PACE_FILTERS.find((f) => f.value === url.pace)?.label || "Ritmo"} onRemove={() => setUrl({ pace: "" })} />}
              <Btn variant="link" onClick={clear}>Quitar filtros</Btn>
            </div>
          )}
        </div>

        {load.loading && !load.data ? (
          <div className="grid gap-3 p-4 sm:p-5 lg:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[230px] rounded-2xl" />)}</div>
        ) : url.view === "sellers" && manager ? (
          <SellerSummary rows={rows} />
        ) : rows.length === 0 ? (
          hasFilters
            ? <EmptyState title="Ningún plan coincide" hint="Prueba con otro vendedor, año o ritmo." action={<Btn onClick={clear}>Quitar filtros</Btn>} />
            : <EmptyState title="Aún no hay planes" hint="Un plan fija la meta de ventas de una cuenta para un periodo y te dice cuánto pipeline necesitas." action={<Btn variant="primary" icon={FiPlus} onClick={() => setCreating(true)}>Crear el primer plan</Btn>} />
        ) : (
          <div className="grid gap-3 p-4 sm:p-5 lg:grid-cols-2">
            {rows.map((p, i) => <PlanCard key={p.id} plan={p} index={i} />)}
          </div>
        )}
      </Panel>

      {creating && (
        <PlanFormModal
          canEditSeller={manager}
          onClose={() => setCreating(false)}
          onSaved={() => { setCreating(false); load.reload(); showToast("Plan creado", "success"); }}
        />
      )}
    </div>
  );
}
