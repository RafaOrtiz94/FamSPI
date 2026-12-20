import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { FiCpu, FiFileText, FiMapPin, FiRefreshCw, FiUser, FiTool, FiCheckCircle, FiHelpCircle, FiExternalLink } from "react-icons/fi";
import api from "../../../core/api";
import { DashboardLayout } from "../../../core/ui/layouts/DashboardLayout";
import { EquipmentIllustration, ClearDayIllustration } from "../workspace/ServiceIllustrations";
import { EmptyState, FilterPill, LoadingState, PageHero, SearchField } from "../workspace/WorkspaceUi";
import { TONE_STYLE } from "../workspace/activityModel";
import "../design/tokens.css";

const STATE = {
  operativo: { label: "Operativo", tone: "success", Icon: FiCheckCircle },
  en_mantenimiento: { label: "En mantenimiento", tone: "warning", Icon: FiTool },
  otro: { label: "Otro estado", tone: "neutral", Icon: FiHelpCircle },
};
const stateOf = (row) => {
  const value = String(row.estado || "").toLowerCase();
  if (["operativo", "ok"].includes(value)) return "operativo";
  if (["en_mantenimiento", "maintenance"].includes(value)) return "en_mantenimiento";
  return "otro";
};

// Fichas técnicas, manuales y documentos vienen en varios formatos según el origen del registro.
const docsOf = (row) => {
  const docs = [];
  const push = (label, value) => {
    if (!value) return;
    if (Array.isArray(value)) return value.filter(Boolean).forEach((v, i) => push(`${label} ${i + 1}`, v));
    if (typeof value === "string") return docs.push({ label, url: value });
    if (typeof value === "object" && (value.url || value.link || value.path)) docs.push({ label: value.name || value.label || label, url: value.url || value.link || value.path });
    return undefined;
  };
  push("Ficha técnica", row.ficha_tecnica || row.fichaTecnica || row.ficha || row.fichas_tecnicas);
  push("Manual", row.manual || row.manual_usuario || row.manuales);
  push("Documento", row.documento || row.documentos);
  return docs;
};

const EquiposPage = () => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [state, setState] = useState("all");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/servicio/equipos");
      setRows(Array.isArray(data?.rows) ? data.rows : Array.isArray(data?.result?.rows) ? data.result.rows : Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : []);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => rows.reduce((acc, row) => ({ ...acc, [stateOf(row)]: (acc[stateOf(row)] || 0) + 1 }), {}), [rows]);
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (state !== "all" && stateOf(row) !== state) return false;
      if (!term) return true;
      const text = [row.nombre, row.serial, row.modelo, row.fabricante, row.categoria, row.tipo, row.ubicacion, row.ubicacion_actual, row.responsable, ...docsOf(row).map((d) => d.label)]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return text.includes(term);
    });
  }, [rows, query, state]);

  return (
    <DashboardLayout includeWidgets={false}>
      <div className="st-scope space-y-5">
        <PageHero
          eyebrow="Servicio técnico · Inventario"
          title="Equipos de servicio"
          description={rows.length ? `${counts.operativo || 0} de ${rows.length} equipos están operativos. Consulta su ubicación, responsable, fichas técnicas y manuales.` : "Inventario técnico del área con fichas técnicas y manuales."}
          illustration={<EquipmentIllustration className="h-32 w-44" />}
          actions={
            <button type="button" onClick={load} className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm" style={{ color: "var(--st-text-muted)" }}>
              <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} /> Actualizar
            </button>
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <FilterPill active={state === "all"} onClick={() => setState("all")} count={rows.length}>Todos</FilterPill>
            {Object.entries(STATE).filter(([key]) => counts[key]).map(([key, meta]) => (
              <FilterPill key={key} tone={meta.tone} active={state === key} onClick={() => setState(key)} count={counts[key]}>
                <meta.Icon size={12} /> {meta.label}
              </FilterPill>
            ))}
            <SearchField value={query} onChange={setQuery} placeholder="Equipo, serie, ubicación o manual" />
          </div>
        </PageHero>

        {loading ? (
          <LoadingState label="Cargando el inventario…" />
        ) : visible.length ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visible.map((eq, i) => {
              const meta = STATE[stateOf(eq)];
              const tone = TONE_STYLE[meta.tone];
              const docs = docsOf(eq);
              return (
                <motion.article
                  key={eq.id || eq._id || `${eq.nombre}-${i}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i, 12) * 0.03 }}
                  whileHover={{ y: -2 }}
                  className="flex flex-col gap-3 rounded-[var(--st-radius-md)] border p-4"
                  style={{ borderColor: "var(--st-border)", background: "var(--st-surface)", boxShadow: "var(--st-shadow-card)" }}
                >
                  <div className="flex items-start gap-3">
                    <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: tone.soft, color: tone.color }}>
                      <FiCpu size={18} />
                      {meta.tone === "success" ? (
                        <motion.span
                          className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full"
                          style={{ background: tone.color }}
                          animate={{ opacity: [1, 0.3, 1] }}
                          transition={{ duration: 1.8, repeat: Infinity }}
                        />
                      ) : null}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="line-clamp-2 text-sm font-semibold leading-snug" style={{ color: "var(--st-text)" }}>{eq.nombre || eq.serial || "Equipo"}</h3>
                      <p className="mt-0.5 truncate text-xs" style={{ color: "var(--st-text-muted)" }}>{[eq.tipo || eq.categoria, eq.serial ? `Serie ${eq.serial}` : null].filter(Boolean).join(" · ") || "Sin tipo"}</p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: tone.soft, color: tone.color }}>
                      <meta.Icon size={11} /> {stateOf(eq) === "otro" ? eq.estado || meta.label : meta.label}
                    </span>
                  </div>
                  <div className="space-y-1 text-xs" style={{ color: "var(--st-text-muted)" }}>
                    <p className="flex items-center gap-1.5"><FiMapPin size={12} /> {eq.ubicacion || eq.ubicacion_actual || eq.location || "Ubicación no registrada"}</p>
                    <p className="flex items-center gap-1.5"><FiUser size={12} /> {eq.responsable || "Sin responsable"}</p>
                  </div>
                  <div className="mt-auto flex flex-wrap gap-1.5 border-t pt-3" style={{ borderColor: "var(--st-border)" }}>
                    {docs.length ? (
                      docs.map((doc, idx) => (
                        <a key={`${doc.url}-${idx}`} href={doc.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold" style={{ borderColor: "var(--st-border)", color: "var(--st-accent)" }}>
                          <FiFileText size={11} className="shrink-0" /> <span className="truncate">{doc.label}</span> <FiExternalLink size={10} className="shrink-0" />
                        </a>
                      ))
                    ) : (
                      <span className="text-[11px]" style={{ color: "var(--st-text-faint)" }}>Sin fichas ni manuales cargados</span>
                    )}
                  </div>
                </motion.article>
              );
            })}
          </div>
        ) : (
          <EmptyState illustration={<ClearDayIllustration className="h-24 w-24" />} title={rows.length ? "Ningún equipo coincide" : "Aún no hay equipos registrados"} text={rows.length ? "Prueba otro estado o búsqueda." : null} />
        )}
      </div>
    </DashboardLayout>
  );
};

export default EquiposPage;
