import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { FiFileText, FiPlus, FiRefreshCw, FiSend, FiUploadCloud } from "react-icons/fi";
import Button from "../../../../core/ui/components/Button";
import Modal from "../../../../core/ui/components/Modal";
import { Panel, SectionHeader, EmptyState } from "../WorkspaceUi";
import { ClearDayIllustration } from "../ServiceIllustrations";
import { TONE_STYLE } from "../activityModel";

const inputClass = "mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2";
const inputStyle = { borderColor: "var(--st-border)", color: "var(--st-text)", background: "var(--st-surface)" };
const PLAN_STATUS = { active: ["Vigente", "success"], draft: ["Borrador", "warning"], superseded: ["Reemplazado", "neutral"] };
const rateTone = (rate) => (rate >= 90 ? "success" : rate >= 70 ? "warning" : "danger");
// El backend entrega el mes como número (1-12) o como "AAAA-MM": se muestra como "ene", "feb"…
const monthShort = (value) => {
  const n = Number(String(value).slice(-2));
  return n >= 1 && n <= 12 ? new Date(2026, n - 1, 1).toLocaleDateString("es-EC", { month: "short" }).replace(".", "") : String(value);
};

/** Cumplimiento (barra) y carga del equipo (marcador) por mes del plan. */
const MonthlyChart = ({ complianceMonths = [], capacityMonths = [] }) => {
  const months = useMemo(() => {
    const capacity = new Map(capacityMonths.map((row) => [row.month, row]));
    return complianceMonths.map((row) => ({
      month: row.month,
      rate: Number(row.rate) || 0,
      total: row.effective_total || 0,
      onTime: row.on_time || 0,
      load: Number(capacity.get(row.month)?.utilization_pct) || 0,
      over: Boolean(capacity.get(row.month)?.over_capacity),
    }));
  }, [complianceMonths, capacityMonths]);
  if (!months.length) return <p className="py-6 text-center text-xs" style={{ color: "var(--st-text-faint)" }}>Aún no hay datos de cumplimiento para este plan.</p>;
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <div className="flex min-w-[640px] items-end gap-2" style={{ height: 170 }}>
        {months.map((m, i) => {
          const tone = TONE_STYLE[rateTone(m.rate)];
          return (
            <div key={m.month} className="flex flex-1 flex-col items-center gap-1" title={`${monthShort(m.month)}: ${m.onTime}/${m.total} a tiempo · carga ${m.load}%`}>
              <span className="text-[11px] font-semibold tabular-nums" style={{ color: tone.color }}>{m.rate}%</span>
              <div className="relative w-full flex-1 overflow-hidden rounded-lg" style={{ background: "var(--st-surface-sunken)", minHeight: 110 }}>
                <motion.div
                  className="absolute inset-x-0 bottom-0 rounded-lg"
                  style={{ background: tone.color, opacity: 0.85 }}
                  initial={{ height: 0 }}
                  animate={{ height: `${Math.min(100, m.rate)}%` }}
                  transition={{ delay: i * 0.05, type: "spring", stiffness: 120, damping: 18 }}
                />
                <motion.div
                  className="absolute inset-x-1 h-0.5 rounded-full"
                  style={{ background: m.over ? "var(--st-danger)" : "var(--st-text)" }}
                  initial={{ bottom: 0, opacity: 0 }}
                  animate={{ bottom: `${Math.min(100, m.load)}%`, opacity: 1 }}
                  transition={{ delay: 0.3 + i * 0.05 }}
                />
              </div>
              <span className="text-[10px] font-semibold uppercase" style={{ color: m.over ? "var(--st-danger)" : "var(--st-text-faint)" }}>{monthShort(m.month)}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-[11px]" style={{ color: "var(--st-text-muted)" }}>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded" style={{ background: "var(--st-success)" }} /> Cumplimiento a tiempo</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: "var(--st-text)" }} /> Carga del equipo (Anexo 7)</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: "var(--st-danger)" }} /> Sobre capacidad</span>
      </div>
    </div>
  );
};

const NewPlanModal = ({ open, onClose, onCreate, busy }) => {
  const [draft, setDraft] = useState({ year: new Date().getFullYear(), title: "", notes: "", engineers_count: 2, working_days_per_month: 20, hours_per_day: 8, default_average_minutes: 180 });
  const set = (key) => (e) => setDraft((prev) => ({ ...prev, [key]: e.target.value }));
  const field = (label, key, props = {}) => (
    <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
      {label}
      <input className={inputClass} style={inputStyle} value={draft[key]} onChange={set(key)} {...props} />
    </label>
  );
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title="Nuevo plan anual preventivo (F.ST-16)" maxWidth="max-w-2xl">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onCreate({
            year: Number(draft.year),
            title: draft.title || null,
            notes: draft.notes || null,
            anexo7_capacity: {
              engineers_count: Number(draft.engineers_count || 1),
              working_days_per_month: Number(draft.working_days_per_month || 20),
              hours_per_day: Number(draft.hours_per_day || 8),
              default_average_minutes: Number(draft.default_average_minutes || 180),
            },
          });
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {field("Año", "year", { type: "number", required: true })}
          <div className="sm:col-span-2">{field("Título", "title", { placeholder: `Plan anual preventivo ${draft.year}` })}</div>
        </div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--st-text-faint)" }}>Capacidad del equipo (Anexo 7)</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {field("Ingenieros", "engineers_count", { type: "number", min: 1 })}
          {field("Días por mes", "working_days_per_month", { type: "number", min: 1 })}
          {field("Horas por día", "hours_per_day", { type: "number", min: 1, step: 0.5 })}
          {field("Minutos por preventivo", "default_average_minutes", { type: "number", min: 30, step: 10 })}
        </div>
        <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
          Notas
          <textarea rows={2} className={inputClass} style={inputStyle} value={draft.notes} onChange={set("notes")} />
        </label>
        <Button type="submit" loading={busy} leftIcon={FiFileText} className="w-full justify-center">Generar plan y F.ST-16</Button>
      </form>
    </Modal>
  );
};

/** Plan anual preventivo (jefatura): versiones, acciones del plan y cumplimiento mes a mes. */
const PreventivePlanPanel = ({ plans = [], activePlanId, compliance, capacity, busy, onSelectPlan, onCreatePlan, onPublishPlan, onRebaselinePlan, onIssueFst16, onSendMonthlyReport }) => {
  const [creating, setCreating] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportMonth, setReportMonth] = useState(new Date().getMonth() + 1);
  const sorted = useMemo(
    () => [...(Array.isArray(plans) ? plans : [])].sort((a, b) => Number(b.plan_year) - Number(a.plan_year) || Number(b.version) - Number(a.version)),
    [plans],
  );
  const active = sorted.find((p) => Number(p.id) === Number(activePlanId)) || null;

  return (
    <Panel>
      <SectionHeader
        eyebrow="Jefatura · ST-01-02"
        title="Plan anual preventivo"
        count={sorted.length}
        action={<Button size="sm" leftIcon={FiPlus} onClick={() => setCreating(true)}>Nuevo plan</Button>}
      />
      {sorted.length ? (
        <>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
            {sorted.map((plan, i) => {
              const [label, toneKey] = PLAN_STATUS[String(plan.status || "draft").toLowerCase()] || [plan.status, "neutral"];
              const tone = TONE_STYLE[toneKey];
              const selected = Number(plan.id) === Number(activePlanId);
              const pct = plan.total_items ? Math.round(((plan.completed_items || 0) / plan.total_items) * 100) : 0;
              return (
                <motion.button
                  key={plan.id}
                  type="button"
                  onClick={() => onSelectPlan(plan)}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                  className="w-56 shrink-0 rounded-[var(--st-radius-md)] border p-3 text-left"
                  style={{ borderColor: selected ? "var(--st-accent)" : "var(--st-border)", background: selected ? "var(--st-accent-soft)" : "var(--st-surface)" }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-lg font-semibold" style={{ color: "var(--st-text)" }}>{plan.plan_year}</span>
                    <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase" style={{ background: tone.soft, color: tone.color }}>{label}</span>
                  </div>
                  <p className="truncate text-xs" style={{ color: "var(--st-text-muted)" }}>v{plan.version} · {plan.title || "Plan anual"}</p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--st-surface-sunken)" }}>
                    <motion.div className="h-full rounded-full" style={{ background: "var(--st-success)" }} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8 }} />
                  </div>
                  <p className="mt-1 text-[11px]" style={{ color: "var(--st-text-faint)" }}>{plan.completed_items || 0} de {plan.total_items || 0} equipos hechos</p>
                </motion.button>
              );
            })}
          </div>
          {active ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" leftIcon={FiFileText} disabled={busy} onClick={() => onIssueFst16(active)}>PDF F.ST-16</Button>
              <Button size="sm" variant="secondary" leftIcon={FiUploadCloud} disabled={busy} onClick={() => onPublishPlan(active)}>Publicar</Button>
              <Button size="sm" variant="secondary" leftIcon={FiRefreshCw} disabled={busy} onClick={() => onRebaselinePlan(active)}>Nueva versión</Button>
              <Button size="sm" variant="secondary" leftIcon={FiSend} disabled={busy} onClick={() => setReporting(true)}>Enviar avance mensual</Button>
            </div>
          ) : null}
          <div className="mt-5">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--st-text-faint)" }}>Cumplimiento y carga por mes</p>
            <MonthlyChart complianceMonths={compliance?.by_month || []} capacityMonths={capacity?.months || []} />
          </div>
        </>
      ) : (
        <EmptyState illustration={<ClearDayIllustration className="h-20 w-20" />} title="Aún no hay planes preventivos" text="Genera el plan anual (F.ST-16) para programar los preventivos de cada equipo." />
      )}

      <NewPlanModal open={creating} busy={busy} onClose={() => setCreating(false)} onCreate={async (payload) => { await onCreatePlan(payload); setCreating(false); }} />
      <Modal open={reporting} onClose={() => setReporting(false)} title="Enviar avance mensual del plan">
        <div className="space-y-3">
          <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
            Mes del reporte
            <select className={inputClass} style={inputStyle} value={reportMonth} onChange={(e) => setReportMonth(e.target.value)}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1} value={i + 1}>{new Date(2026, i, 1).toLocaleDateString("es-EC", { month: "long" })}</option>
              ))}
            </select>
          </label>
          <Button leftIcon={FiSend} loading={busy} className="w-full justify-center" onClick={async () => { await onSendMonthlyReport({ month: Number(reportMonth) }); setReporting(false); }}>
            Enviar avance
          </Button>
        </div>
      </Modal>
    </Panel>
  );
};

export default PreventivePlanPanel;
