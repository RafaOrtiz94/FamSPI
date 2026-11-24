import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { FiAlertTriangle, FiExternalLink, FiFileText, FiRefreshCw } from "react-icons/fi";
import { getWorkflowCatalog, listWorkflowDocuments } from "../../../core/api/servicioApi";
import { toStatusLabel } from "../../../core/utils/workflowUi";
import { driveLink, formatDateTime } from "../workspace/forms/FormKit";

let catalogPromise = null;
const loadCatalogOnce = () => {
  if (!catalogPromise) {
    catalogPromise = getWorkflowCatalog({ with_compatibility: true, include_inactive: false })
      .then((rows) => (Array.isArray(rows) ? rows : []))
      .catch(() => []);
  }
  return catalogPromise;
};

/** Documentos emitidos en el flujo, con aviso si alguna plantilla quedó incompatible. */
const WorkflowDocumentsPanel = ({ sourceType, sourceId }) => {
  const [rows, setRows] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    if (!sourceType || !sourceId) return;
    setLoading(true);
    setError("");
    try {
      const docs = await listWorkflowDocuments({ source_type: sourceType, source_id: sourceId });
      setRows(Array.isArray(docs) ? docs : []);
    } catch (err) {
      setError(err?.message || "No se pudieron cargar los documentos");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceType, sourceId]);

  useEffect(() => {
    let alive = true;
    loadCatalogOnce().then((r) => alive && setCatalog(r));
    return () => { alive = false; };
  }, []);

  const incompatible = useMemo(() => {
    const bad = new Set(catalog.filter((c) => c?.compatibility?.is_compatible === false).map((c) => String(c.document_code || "").toUpperCase()));
    return Array.from(new Set(rows.map((r) => String(r.document_code || "").toUpperCase()))).filter((code) => bad.has(code));
  }, [catalog, rows]);

  if (error) return <p className="text-xs" style={{ color: "var(--st-danger)" }}>{error}</p>;
  return (
    <div className="space-y-2">
      {incompatible.length ? (
        <p className="flex items-start gap-2 rounded-xl p-2.5 text-xs" style={{ background: "var(--st-warning-soft)", color: "var(--st-warning)" }}>
          <FiAlertTriangle size={14} className="mt-0.5 shrink-0" /> Documentos emitidos con plantilla incompatible: {incompatible.join(", ")}.
        </p>
      ) : null}
      {!rows.length ? (
        <p className="py-4 text-center text-sm" style={{ color: "var(--st-text-faint)" }}>{loading ? "Cargando documentos…" : "Aún no se emiten documentos en este flujo."}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {rows.slice(0, 12).map((row, i) => {
            const link = driveLink(row.drive_file_id);
            return (
              <motion.li key={row.id || i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="flex min-w-0 items-center gap-3 rounded-xl border p-2.5" style={{ borderColor: "var(--st-border)" }}>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--st-accent-soft)", color: "var(--st-accent)" }}><FiFileText size={16} /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold" style={{ color: "var(--st-text)" }}>{row.document_code}{row.stage_key ? ` · ${toStatusLabel(row.stage_key)}` : ""}</p>
                  <p className="text-xs" style={{ color: "var(--st-text-muted)" }}>{formatDateTime(row.created_at)}</p>
                </div>
                {link ? (
                  <a href={link} target="_blank" rel="noreferrer" aria-label={`Abrir ${row.document_code}`} className="rounded-lg p-2" style={{ color: "var(--st-accent)" }}><FiExternalLink size={15} /></a>
                ) : <span className="text-[11px]" style={{ color: "var(--st-text-faint)" }}>Sin archivo</span>}
              </motion.li>
            );
          })}
        </ul>
      )}
      <button type="button" onClick={load} className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: "var(--st-accent)" }}>
        <FiRefreshCw size={12} className={loading ? "animate-spin" : ""} /> Recargar
      </button>
    </div>
  );
};

export default WorkflowDocumentsPanel;
