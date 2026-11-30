import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { FiBookOpen, FiHelpCircle, FiMonitor, FiRefreshCw, FiShield, FiUsers, FiLayers } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import api from "../../../core/api";
import { useAuth } from "../../../core/auth/AuthContext";
import { DashboardLayout } from "../../../core/ui/layouts/DashboardLayout";
import Modal from "../../../core/ui/components/Modal";
import QuestionBankManager from "../components/QuestionBankManager";
import { ServiceFormModal } from "../workspace/ServiceForms";
import { TrainingIllustration, ClearDayIllustration } from "../workspace/ServiceIllustrations";
import { EmptyState, FilterPill, LoadingState, PageHero, Panel, SearchField } from "../workspace/WorkspaceUi";
import { TONE_STYLE } from "../workspace/activityModel";
import "../design/tokens.css";

const normalizeText = (value) => String(value || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const MODALIDAD = {
  presencial: { label: "Presencial", Icon: FiUsers, tone: "accent" },
  virtual: { label: "Virtual", Icon: FiMonitor, tone: "info" },
  hibrida: { label: "Híbrida", Icon: FiLayers, tone: "success" },
};
const modalidadOf = (row) => normalizeText(row.modalidad || row.mode);
const monthKey = (value) => String(value || "").slice(0, 7);
const MONTH_FMT = new Intl.DateTimeFormat("es-EC", { month: "long", year: "numeric" });
const monthLabel = (key) => {
  const [y, m] = key.split("-").map(Number);
  return y && m ? MONTH_FMT.format(new Date(y, m - 1, 1)) : "Sin fecha definida";
};
const dayLabel = (value) => {
  const date = value ? new Date(`${String(value).slice(0, 10)}T00:00:00`) : null;
  return date && !Number.isNaN(date.getTime()) ? { day: date.getDate(), wd: date.toLocaleDateString("es-EC", { weekday: "short" }).replace(".", "") } : null;
};

// Catálogo/agenda de formación (/servicio/capacitaciones). La ejecución de un entrenamiento
// (coordinación, asistencia, evaluación, conformidad, certificado) se abre aquí mismo en un modal.
const CapacitacionesPage = () => {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [modalidad, setModalidad] = useState("all");
  const [workflowOpen, setWorkflowOpen] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  // Banco de preguntas del F.ST-08: lo carga el jefe de servicio.
  const canEditBank = [user?.role, user?.scope].flatMap((v) => String(v || "").toLowerCase().split(",")).some((r) => ["jefe_servicio", "jefe_servicio_tecnico", "admin", "administrador"].includes(r.trim()));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/servicio/capacitaciones");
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

  const counts = useMemo(() => rows.reduce((acc, row) => ({ ...acc, [modalidadOf(row)]: (acc[modalidadOf(row)] || 0) + 1 }), {}), [rows]);
  const months = useMemo(() => {
    const term = normalizeText(query);
    const filtered = rows
      .filter((row) => modalidad === "all" || modalidadOf(row) === modalidad)
      .filter((row) => !term || normalizeText([row.area, row.tema, row.title, row.responsable, row.owner].join(" ")).includes(term))
      .sort((a, b) => String(a.fecha || a.date || "9999").localeCompare(String(b.fecha || b.date || "9999")));
    const map = new Map();
    filtered.forEach((row) => {
      const key = monthKey(row.fecha || row.date) || "sin-fecha";
      map.set(key, [...(map.get(key) || []), row]);
    });
    return Array.from(map.entries());
  }, [rows, query, modalidad]);

  return (
    <DashboardLayout includeWidgets={false}>
      <div className="st-scope space-y-5">
        <PageHero
          eyebrow="Servicio técnico · Plan de formación"
          title="Capacitaciones"
          description="El plan de formación del área. Para ejecutar un entrenamiento con cliente (coordinación, asistencia, evaluación, conformidad y certificado), usa el entrenamiento guiado."
          illustration={<TrainingIllustration className="h-32 w-44" />}
          actions={
            <>
              <Button leftIcon={FiShield} onClick={() => setWorkflowOpen(true)}>Entrenamiento guiado ST-01-01</Button>
              {canEditBank ? <Button variant="secondary" leftIcon={FiHelpCircle} onClick={() => setBankOpen(true)}>Banco de preguntas F.ST-08</Button> : null}
              <button type="button" onClick={load} className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm" style={{ color: "var(--st-text-muted)" }}>
                <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} /> Actualizar
              </button>
            </>
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <FilterPill active={modalidad === "all"} onClick={() => setModalidad("all")} count={rows.length}>Todas</FilterPill>
            {Object.entries(MODALIDAD).filter(([key]) => counts[key]).map(([key, meta]) => (
              <FilterPill key={key} tone={meta.tone} active={modalidad === key} onClick={() => setModalidad(key)} count={counts[key]}>
                <meta.Icon size={12} /> {meta.label}
              </FilterPill>
            ))}
            <SearchField value={query} onChange={setQuery} placeholder="Tema, área o responsable" />
          </div>
        </PageHero>

        {loading ? (
          <LoadingState label="Cargando el plan de formación…" />
        ) : months.length ? (
          months.map(([key, list]) => (
            <Panel key={key}>
              <p className="mb-3 text-sm font-semibold first-letter:uppercase" style={{ color: "var(--st-text)" }}>
                {key === "sin-fecha" ? "Sin fecha definida" : monthLabel(key)} <span style={{ color: "var(--st-text-faint)" }}>· {list.length}</span>
              </p>
              <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                {list.map((cap, i) => {
                  const meta = MODALIDAD[modalidadOf(cap)] || { label: "Capacitación", Icon: FiBookOpen, tone: "neutral" };
                  const tone = TONE_STYLE[meta.tone];
                  const day = dayLabel(cap.fecha || cap.date);
                  return (
                    <motion.div
                      key={cap.id || cap._id || `${cap.tema}-${i}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(i, 9) * 0.04 }}
                      className="flex items-center gap-3 rounded-[var(--st-radius-md)] border p-3"
                      style={{ borderColor: "var(--st-border)", background: "var(--st-surface)" }}
                    >
                      <div className="flex w-12 shrink-0 flex-col items-center rounded-xl py-1.5" style={{ background: "var(--st-surface-sunken)" }}>
                        <span className="text-[10px] font-semibold uppercase" style={{ color: "var(--st-text-faint)" }}>{day ? day.wd : "—"}</span>
                        <span className="text-lg font-semibold leading-none" style={{ color: "var(--st-text)" }}>{day ? day.day : "?"}</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-semibold leading-snug" style={{ color: "var(--st-text)" }}>{cap.tema || cap.title || "Capacitación"}</p>
                        <p className="mt-0.5 truncate text-xs" style={{ color: "var(--st-text-muted)" }}>
                          {cap.area || "Equipo"} · {cap.responsable || cap.owner || "Sin responsable"}
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: tone.soft, color: tone.color }}>
                        <meta.Icon size={11} /> {meta.label}
                      </span>
                    </motion.div>
                  );
                })}
              </div>
            </Panel>
          ))
        ) : (
          <Panel>
            <EmptyState
              illustration={<ClearDayIllustration className="h-24 w-24" />}
              title={rows.length ? "Ninguna capacitación coincide" : "Aún no hay capacitaciones en el plan"}
              text={rows.length ? "Prueba otra modalidad o búsqueda." : "Cuando se programen capacitaciones aparecerán aquí, agrupadas por mes."}
            />
          </Panel>
        )}

        <Modal open={bankOpen} onClose={() => setBankOpen(false)} title="Banco de preguntas F.ST-08" maxWidth="max-w-3xl">
          <QuestionBankManager canEdit />
        </Modal>
        <ServiceFormModal formKey={workflowOpen ? "trainingWorkflow" : null} open={workflowOpen} onClose={() => setWorkflowOpen(false)} prefill={{ responsable: user?.fullname || user?.name || "" }} />
      </div>
    </DashboardLayout>
  );
};

export default CapacitacionesPage;
