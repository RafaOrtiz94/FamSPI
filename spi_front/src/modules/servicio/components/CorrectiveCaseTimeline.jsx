import React from "react";
import { motion } from "framer-motion";
import { FiClock, FiExternalLink, FiFileText, FiMessageSquare, FiRefreshCw, FiUser } from "react-icons/fi";
import { formatDateTime } from "../workspace/forms/FormKit";

const TYPES = {
  event: { label: "Evento", Icon: FiClock, color: "var(--st-accent)" },
  comment: { label: "Comentario", Icon: FiMessageSquare, color: "var(--st-info)" },
  evidence: { label: "Evidencia", Icon: FiFileText, color: "var(--st-success)" },
};

/** Historial del caso: eventos técnicos, comentarios y evidencias en una línea de tiempo. */
const CorrectiveCaseTimeline = ({ rows = [], loading = false, onRefresh }) => (
  <div>
    {!rows.length ? (
      <p className="py-6 text-center text-sm" style={{ color: "var(--st-text-faint)" }}>{loading ? "Cargando historial…" : "El caso todavía no tiene movimientos."}</p>
    ) : (
      <ol className="relative ml-3 space-y-4 border-l pl-5" style={{ borderColor: "var(--st-border)" }}>
        {rows.map((row, i) => {
          const t = TYPES[row.entry_type] || { label: row.entry_type || "Registro", Icon: FiClock, color: "var(--st-text-muted)" };
          const evidence = row.entry_type === "evidence" ? row?.payload?.evidence_ref : null;
          return (
            <motion.li key={row.id || i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 10) * 0.04 }} className="relative">
              <span className="absolute -left-[33px] flex h-6 w-6 items-center justify-center rounded-full" style={{ background: "var(--st-surface)", border: `2px solid ${t.color}`, color: t.color }}>
                <t.Icon size={11} />
              </span>
              <p className="text-sm font-semibold" style={{ color: "var(--st-text)" }}>
                <span style={{ color: t.color }}>{t.label}</span> · {row.label}
              </p>
              {row.description ? <p className="mt-0.5 text-sm" style={{ color: "var(--st-text-muted)" }}>{row.description}</p> : null}
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs" style={{ color: "var(--st-text-faint)" }}>
                <span>{formatDateTime(row.created_at)}</span>
                <span className="inline-flex items-center gap-1"><FiUser size={11} /> {row.actor_name || row.actor_email || "Sistema"}</span>
                {evidence ? <a href={evidence} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold" style={{ color: "var(--st-accent)" }}><FiExternalLink size={11} /> Abrir evidencia</a> : null}
              </p>
            </motion.li>
          );
        })}
      </ol>
    )}
    {onRefresh ? (
      <button type="button" onClick={onRefresh} className="mt-4 inline-flex items-center gap-1 text-xs font-semibold" style={{ color: "var(--st-accent)" }}>
        <FiRefreshCw size={12} className={loading ? "animate-spin" : ""} /> Recargar
      </button>
    ) : null}
  </div>
);

export default CorrectiveCaseTimeline;
