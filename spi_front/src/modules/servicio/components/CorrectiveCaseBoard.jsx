import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FiAlertTriangle, FiAlertCircle } from "react-icons/fi";
import { TONE_STYLE } from "../workspace/activityModel";

// Estados del caso correctivo (backend: servicio/corrective_cases.status) en lenguaje del área.
export const CASE_STATUS = {
  ceac_received: { label: "CEAC recibido", tone: "info" },
  ceac_diagnosis: { label: "Diagnóstico CEAC", tone: "info" },
  escalated_dispatch: { label: "Escalado a dispatcher", tone: "warning" },
  visit_scheduled: { label: "Visita programada", tone: "accent" },
  parts_pending_quote: { label: "Repuesto en cotización", tone: "warning" },
  parts_pending_client_approval: { label: "Repuesto por aprobar", tone: "warning" },
  pending_disinfection: { label: "Pendiente F.ST-02", tone: "warning" },
  parts_rejected: { label: "Repuesto rechazado", tone: "danger" },
  cancelled: { label: "Cancelado", tone: "danger" },
  closed: { label: "Cerrado", tone: "success" },
};
export const caseStatusOf = (status) =>
  CASE_STATUS[String(status || "").toLowerCase()] || { label: String(status || "Sin estado").replaceAll("_", " "), tone: "neutral" };

const PRIORITY_TONE = { critica: "danger", alta: "warning", media: "info", baja: "neutral" };
const COLUMN_TONE = { unclassified: "warning", ingenieria: "info", aplicaciones: "accent", mine: "info", closed: "success" };

const CaseCard = ({ item, selected, onSelect, currentUserId, index }) => {
  const status = caseStatusOf(item.status);
  const tone = TONE_STYLE[status.tone];
  const priority = TONE_STYLE[PRIORITY_TONE[String(item.priority || "").toLowerCase()] || "neutral"];
  const mine = currentUserId && (Number(item.assigned_specialist_user_id) === currentUserId || Number(item.dispatcher_user_id) === currentUserId);
  const breached = item.sla_response_breached || item.sla_resolution_breached;
  return (
    <motion.button
      layout
      type="button"
      onClick={() => onSelect(item.id)}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ delay: Math.min(index, 10) * 0.03 }}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.985 }}
      className="group w-full rounded-[var(--st-radius-md)] border p-3 text-left"
      style={{ borderColor: breached ? "var(--st-danger)" : selected ? "var(--st-accent)" : "var(--st-border)", background: "var(--st-surface)", boxShadow: "var(--st-shadow-card)" }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-bold" style={{ color: "var(--st-text)" }}>
          <span className="h-2 w-2 rounded-full" style={{ background: priority.color }} title={`Prioridad ${item.priority || "—"}`} />
          {item.code}
        </span>
        <span className="truncate rounded-full px-2 py-0.5 text-[10px] font-bold uppercase" style={{ background: tone.soft, color: tone.color }}>{status.label}</span>
      </div>
      <p className="mt-1.5 line-clamp-2 text-sm font-medium leading-snug" style={{ color: "var(--st-text)" }}>{item.problem_summary}</p>
      <p className="mt-0.5 truncate text-xs" style={{ color: "var(--st-text-muted)" }}>{[item.client_name, item.equipment_name].filter(Boolean).join(" · ") || "Sin cliente"}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {breached ? (
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase" style={{ background: "var(--st-danger-soft)", color: "var(--st-danger)" }}>
            <FiAlertTriangle size={10} /> SLA vencido
          </span>
        ) : null}
        {mine ? <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase" style={{ background: "var(--st-success-soft)", color: "var(--st-success)" }}>Mío</span> : null}
        {item.classification && !item.assigned_specialist_user_id ? (
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase" style={{ background: "var(--st-warning-soft)", color: "var(--st-warning)" }}>
            <FiAlertCircle size={10} /> Sin tomar
          </span>
        ) : null}
      </div>
    </motion.button>
  );
};

/** Tablero por etapa del correctivo: por clasificar → especialidad → cerrados. */
const CorrectiveCaseBoard = ({ columns, selectedId, onSelect, currentUserId }) => (
  <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2">
    {columns.map((column) => {
      const tone = TONE_STYLE[COLUMN_TONE[column.key] || "neutral"];
      return (
        <section key={column.key} className="flex w-[280px] shrink-0 flex-col rounded-[var(--st-radius-lg)] border lg:w-auto lg:min-w-0 lg:flex-1" style={{ borderColor: "var(--st-border)", background: "var(--st-surface-sunken)" }}>
          <header className="flex items-center justify-between rounded-t-[var(--st-radius-lg)] border-b px-3 py-2.5" style={{ borderColor: "var(--st-border)", borderTop: `3px solid ${tone.color}` }}>
            <h3 className="text-sm font-semibold" style={{ color: "var(--st-text)" }}>{column.label}</h3>
            <motion.span key={column.rows.length} initial={{ scale: 1.4 }} animate={{ scale: 1 }} className="rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: tone.soft, color: tone.color }}>
              {column.rows.length}
            </motion.span>
          </header>
          <div className="flex max-h-[60vh] min-h-[140px] flex-col gap-2 overflow-y-auto p-2.5">
            <AnimatePresence>
              {column.rows.map((item, i) => (
                <CaseCard key={item.id} item={item} index={i} selected={Number(selectedId) === Number(item.id)} onSelect={onSelect} currentUserId={currentUserId} />
              ))}
            </AnimatePresence>
            {!column.rows.length ? <p className="flex flex-1 items-center justify-center py-6 text-xs" style={{ color: "var(--st-text-faint)" }}>Nada aquí</p> : null}
          </div>
        </section>
      );
    })}
  </div>
);

export default CorrectiveCaseBoard;
