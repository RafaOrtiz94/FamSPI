// Avance y ritmo de un plan de cuenta. Lo usan la pantalla Planes, la pestaña Planes de la cuenta y
// la franja del embudo, para que un plan diga lo mismo en los tres sitios.
//  - Avance: vendido ÷ meta (puede pasar de 100 %).
//  - Ritmo: avance esperado a hoy según los días transcurridos del periodo; compara contra lo vendido.
import { cx } from "./kit";
import { date, money } from "./format";

const DAY = 86400000;
const toDay = (v) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`) : null);

export const planPeriodLabel = (p) => {
  if (!p.period_start && !p.period_end) return "Sin periodo";
  if (p.period_start && p.period_end) return `${date(String(p.period_start).slice(0, 10))} – ${date(String(p.period_end).slice(0, 10))}`;
  return p.period_end ? `Hasta ${date(String(p.period_end).slice(0, 10))}` : `Desde ${date(String(p.period_start).slice(0, 10))}`;
};

export const planYears = (p) => {
  const s = toDay(p.period_start); const e = toDay(p.period_end);
  if (!s && !e) return [];
  const from = (s || e).getFullYear(); const to = (e || s).getFullYear();
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
};

// key: met | on_track | watch | behind | upcoming | expired | open_ended | no_target | closed_met | closed_missed
export function planPace(p, today = new Date()) {
  const target = Number(p.target_amount || 0);
  const sold = Number(p.sold_amount || 0);
  const achieved = target > 0 ? Math.round((sold / target) * 100) : null;
  const base = { achieved, expected: null, gap: 0, daysLeft: null };
  if (!target) return { ...base, key: "no_target", label: "Sin meta", tone: "neutral" };
  if (p.status === "closed") {
    return achieved >= 100
      ? { ...base, key: "closed_met", label: "Cerrado · cumplido", tone: "success" }
      : { ...base, key: "closed_missed", label: "Cerrado · no cumplido", tone: "neutral" };
  }
  if (achieved >= 100) return { ...base, key: "met", label: "Meta cumplida", tone: "success" };
  const s = toDay(p.period_start); const e = toDay(p.period_end);
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!e) return { ...base, key: "open_ended", label: "Sin fecha de cierre", tone: "info" };
  const daysLeft = Math.round((e - now) / DAY);
  if (s && now < s) return { ...base, daysLeft, key: "upcoming", label: "Por iniciar", tone: "info" };
  if (daysLeft < 0) return { ...base, daysLeft, key: "expired", label: "Periodo vencido", tone: "danger" };
  const start = s || new Date(e.getFullYear(), 0, 1);
  const total = Math.max(1, (e - start) / DAY);
  const expected = Math.min(100, Math.round(((now - start) / DAY / total) * 100));
  const gap = Math.max(0, Math.round((target * expected) / 100 - sold));
  const delta = achieved - expected;
  if (delta >= -5) return { ...base, expected, gap, daysLeft, key: "on_track", label: "En ritmo", tone: "success" };
  if (delta >= -20) return { ...base, expected, gap, daysLeft, key: "watch", label: "Atención", tone: "warning" };
  return { ...base, expected, gap, daysLeft, key: "behind", label: "Atrasado", tone: "danger" };
}

// Orden "lo urgente primero".
export const PACE_ORDER = { behind: 0, expired: 1, watch: 2, on_track: 3, upcoming: 4, open_ended: 5, met: 6, no_target: 7, closed_missed: 8, closed_met: 9 };

const BAR = { success: "bg-emerald-500", warning: "bg-amber-500", danger: "bg-rose-500", info: "bg-sky-500", neutral: "bg-slate-400" };

// Barra de avance con marca del avance esperado a hoy. Texto siempre visible: no depende del color.
export function PlanProgress({ plan, pace = planPace(plan), compact = false, className }) {
  const pct = Math.min(100, pace.achieved ?? 0);
  return (
    <div className={className}>
      {!compact && (
        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span className="fam-numeric text-sm font-semibold text-slate-900">
            {money(plan.sold_amount)} <span className="font-normal text-slate-600">de {money(plan.target_amount)}</span>
          </span>
          <span className="fam-numeric text-sm font-semibold text-slate-900">{pace.achieved ?? "—"}{pace.achieved !== null && " %"}</span>
        </div>
      )}
      <div
        className="relative h-2.5 w-full rounded-full bg-slate-100"
        role="img"
        aria-label={pace.achieved === null ? "Plan sin meta" : `Avance ${pace.achieved} %${pace.expected !== null ? `, esperado a hoy ${pace.expected} %` : ""}`}
      >
        <div className={cx("h-full rounded-full transition-[width] duration-300", BAR[pace.tone] || BAR.neutral)} style={{ width: `${pct}%` }} />
        {pace.expected !== null && (
          <span className="absolute -top-1 h-[18px] w-0.5 rounded-full bg-slate-600" style={{ left: `calc(${pace.expected}% - 1px)` }} title={`Esperado a hoy: ${pace.expected} %`} aria-hidden="true" />
        )}
      </div>
      {!compact && pace.expected !== null && (
        <p className="mt-1.5 text-xs text-slate-600">
          Esperado a hoy: {pace.expected} %{pace.gap > 0 ? ` · faltan ${money(pace.gap)} para ir en ritmo` : ""}{pace.daysLeft !== null ? ` · ${pace.daysLeft} días para cerrar` : ""}
        </p>
      )}
    </div>
  );
}
