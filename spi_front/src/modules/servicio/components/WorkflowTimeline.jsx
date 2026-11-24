import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { FiActivity, FiAlertTriangle, FiFileText, FiRefreshCw, FiUser } from "react-icons/fi";
import { getWorkflowTimeline } from "../../../core/api/servicioApi";
import { toStatusLabel } from "../../../core/utils/workflowUi";
import { formatDateTime } from "../workspace/forms/FormKit";

const EVENT_META = {
  document_generated: { label: "Documento generado", Icon: FiFileText, color: "var(--st-success)" },
  workflow_upserted: { label: "Flujo actualizado", Icon: FiActivity, color: "var(--st-accent)" },
  template_incompatibility_detected: { label: "Plantilla incompatible", Icon: FiAlertTriangle, color: "var(--st-warning)" },
};

/** Historial del flujo: línea vertical con los últimos eventos. */
const WorkflowTimeline = ({ sourceType, sourceId, procedureCode = "ST-01-01" }) => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    if (!sourceType || !sourceId) return;
    setLoading(true);
    setError("");
    try {
      const data = await getWorkflowTimeline({ source_type: sourceType, source_id: sourceId, procedure_code: procedureCode, limit: 50 });
      setRows(Array.isArray(data) ? data.slice(0, 10) : []);
    } catch (err) {
      setError(err?.message || "No se pudo cargar el historial");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceType, sourceId, procedureCode]);

  if (error) return <p className="text-xs" style={{ color: "var(--st-danger)" }}>{error}</p>;
  if (!rows.length) {
    return <p className="py-4 text-center text-sm" style={{ color: "var(--st-text-faint)" }}>{loading ? "Cargando historial…" : "Todavía no hay movimientos en este flujo."}</p>;
  }
  return (
    <div>
      <ol className="relative ml-3 space-y-3 border-l pl-5" style={{ borderColor: "var(--st-border)" }}>
        {rows.map((row, i) => {
          const meta = EVENT_META[String(row.event_type || "").toLowerCase()] || { label: toStatusLabel(row.event_type, "Evento"), Icon: FiActivity, color: "var(--st-text-muted)" };
          return (
            <motion.li key={row.id || i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }} className="relative">
              <span className="absolute -left-[33px] flex h-6 w-6 items-center justify-center rounded-full" style={{ background: "var(--st-surface)", border: `2px solid ${meta.color}`, color: meta.color }}>
                <meta.Icon size={11} />
              </span>
              <p className="text-sm font-semibold" style={{ color: "var(--st-text)" }}>{meta.label}</p>
              <p className="flex flex-wrap items-center gap-x-2 text-xs" style={{ color: "var(--st-text-muted)" }}>
                <span>{formatDateTime(row.event_at)}</span>
                {row.stage_key ? <span>· {toStatusLabel(row.stage_key)}</span> : null}
                <span className="inline-flex items-center gap-1">· <FiUser size={11} /> {row.actor_email || "sistema"}</span>
              </p>
            </motion.li>
          );
        })}
      </ol>
      <button type="button" onClick={load} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold" style={{ color: "var(--st-accent)" }}>
        <FiRefreshCw size={12} className={loading ? "animate-spin" : ""} /> Recargar
      </button>
    </div>
  );
};

export default WorkflowTimeline;
