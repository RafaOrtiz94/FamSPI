import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { FiAward, FiCalendar, FiCheck, FiClipboard, FiLink, FiRefreshCw, FiStar, FiThumbsUp, FiUsers } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import { getTrainingWorkflow } from "../../../core/api/servicioApi";
import { StatChip } from "../workspace/forms/FormKit";
import EntrenamientoStepper from "./EntrenamientoStepper";
import AsistenciaStepper from "./AsistenciaStepper";
import Fst08ExamPanel from "./Fst08ExamPanel";
import TrainingSurveyPanel from "./TrainingSurveyPanel";
import TrainingConformityStepper from "./TrainingConformityStepper";
import TrainingCertificatePanel from "./TrainingCertificatePanel";
import WorkflowTimeline from "./WorkflowTimeline";
import WorkflowDocumentsPanel from "./WorkflowDocumentsPanel";
import "../design/tokens.css";

const STAGES = [
  { key: "coordination", backend: ["coordination"], code: "F.ST-04", label: "Coordinación", Icon: FiCalendar },
  { key: "attendance", backend: ["attendance"], code: "F.ST-05", label: "Asistencia", Icon: FiUsers },
  { key: "evaluation", backend: ["evaluation"], code: "F.ST-06", label: "Encuesta", Icon: FiClipboard },
  { key: "specialist", backend: ["specialist_evaluation"], code: "F.ST-08", label: "Evaluación", Icon: FiStar },
  { key: "conformity", backend: ["conformity", "software_handoff"], code: "F.ST-12", label: "Conformidad", Icon: FiThumbsUp },
  { key: "certificate", backend: ["certificate", "completed"], code: "Cert.", label: "Certificado", Icon: FiAward },
];

const SOURCE_LABELS = {
  manual: "Registro manual",
  public_purchase: "Compra pública",
  private_purchase: "Compra privada",
  business_case: "Business case",
  commercial_request: "Solicitud comercial",
  maintenance_case: "Mantenimiento",
  corrective_case: "Caso correctivo",
  external_case: "Caso externo",
};

const CERT_LABELS = { pending: "Pendiente", issued: "Emitido", delivered: "Entregado" };

/** Riel de etapas: las anteriores a la etapa del backend se marcan hechas; cualquiera se puede abrir. */
const StageRail = ({ active, reachedIndex, onSelect }) => {
  const reduce = useReducedMotion();
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <ol className="flex min-w-max items-center gap-1">
        {STAGES.map((stage, index) => {
          const done = index < reachedIndex;
          const current = index === reachedIndex;
          const selected = stage.key === active;
          const color = done ? "var(--st-success)" : current ? "var(--st-accent)" : "var(--st-text-faint)";
          return (
            <li key={stage.key} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSelect(stage.key)}
                aria-current={selected ? "step" : undefined}
                className="flex items-center gap-2 rounded-2xl border px-2.5 py-2 text-left transition-colors"
                style={{ borderColor: selected ? "var(--st-accent)" : "var(--st-border)", background: selected ? "var(--st-accent-soft)" : "var(--st-surface)" }}
              >
                <span className="relative flex h-8 w-8 items-center justify-center rounded-full" style={{ background: done ? "var(--st-success)" : current ? "var(--st-accent)" : "var(--st-surface-sunken)", color: done || current ? "#fff" : color }}>
                  {done ? <FiCheck size={15} /> : <stage.Icon size={15} />}
                  {current && !reduce ? (
                    <motion.span className="absolute inset-0 rounded-full" style={{ border: "2px solid var(--st-accent)" }} animate={{ scale: [1, 1.35], opacity: [0.7, 0] }} transition={{ duration: 1.6, repeat: Infinity }} />
                  ) : null}
                </span>
                <span>
                  <span className="block text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--st-text-faint)" }}>{stage.code}</span>
                  <span className="block text-xs font-semibold" style={{ color: selected ? "var(--st-accent-strong)" : "var(--st-text)" }}>{stage.label}</span>
                </span>
              </button>
              {index < STAGES.length - 1 ? <span className="h-0.5 w-4 rounded-full" style={{ background: done ? "var(--st-success)" : "var(--st-border)" }} /> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
};

/**
 * Entrenamiento guiado ST-01-01: el contexto llega desde la actividad (modal) o desde la URL;
 * si no hay, se vincula a mano. Cada etapa abre su formulario.
 */
const TrainingWorkflowWorkspace = ({ workflowContext: incomingContext = null, prefill = null, onWorkflowChange = null }) => {
  const [searchParams] = useSearchParams();
  const fixed = Boolean(incomingContext?.source_type && incomingContext?.source_id);
  const [sourceType, setSourceType] = useState(incomingContext?.source_type || searchParams.get("source_type") || "manual");
  const [sourceId, setSourceId] = useState(String(incomingContext?.source_id || searchParams.get("source_id") || ""));
  const [requestId, setRequestId] = useState(String(incomingContext?.request_id || searchParams.get("request_id") || ""));
  const [workflow, setWorkflow] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeStage, setActiveStage] = useState(null);
  const [sideTab, setSideTab] = useState("timeline");

  const workflowContext = useMemo(
    () => ({ source_type: sourceType || undefined, source_id: sourceId || undefined, request_id: requestId || undefined }),
    [sourceType, sourceId, requestId],
  );

  const refresh = useCallback(async () => {
    if (!sourceType || !sourceId) return;
    setLoading(true);
    setError("");
    try {
      const detail = (await getTrainingWorkflow({ source_type: sourceType, source_id: sourceId })) || null;
      setWorkflow(detail);
      onWorkflowChange?.(detail);
    } catch (err) {
      if (err?.response?.status === 404) setWorkflow(null);
      else setError(err?.response?.data?.error || err?.message || "No se pudo consultar el entrenamiento");
    } finally {
      setLoading(false);
    }
  }, [sourceType, sourceId, onWorkflowChange]);

  useEffect(() => {
    refresh();
    // Solo al abrir: en modo manual se sincroniza con el botón, no a cada tecla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const event = workflow?.event || {};
  const metrics = workflow?.metrics || {};
  // F.ST-06: la etapa queda hecha cuando todos los participantes respondieron la encuesta.
  const surveysDone = Number(metrics.surveys_total) > 0 && metrics.surveys_completed === metrics.surveys_total;
  const reachedIndex = useMemo(() => {
    if (event.stage === "completed") return STAGES.length;
    const byStage = Math.max(STAGES.findIndex((s) => s.backend.includes(String(event.stage || "coordination"))), 0);
    // Cada formato registrado cuenta como etapa hecha (el F.ST-04 deja la etapa en "coordination").
    const docs = [event.fst04_document_id, event.fst05_document_id, surveysDone, event.fst08_document_id, event.fst12_document_id];
    const byDocuments = docs.findIndex((doc) => !doc);
    return Math.max(byStage, byDocuments === -1 ? docs.length : byDocuments);
  }, [event.stage, event.fst04_document_id, event.fst05_document_id, surveysDone, event.fst08_document_id, event.fst12_document_id]);
  const stage = activeStage || STAGES[Math.min(reachedIndex, STAGES.length - 1)].key;
  const pct = (v) => `${Math.round(Number(v) || 0)}%`;
  const done = (v) => (Number(v) || 0) >= 100;

  const stageBody = {
    coordination: <EntrenamientoStepper workflowContext={workflowContext} prefill={prefill} onCompleted={refresh} hideHeader />,
    attendance: <AsistenciaStepper workflowContext={workflowContext} prefill={prefill} onCompleted={refresh} hideHeader />,
    evaluation: <TrainingSurveyPanel workflowContext={workflowContext} workflow={workflow} onRefresh={refresh} />,
    specialist: <Fst08ExamPanel workflowContext={workflowContext} workflow={workflow} onRefresh={refresh} />,
    conformity: <TrainingConformityStepper workflowContext={workflowContext} onCompleted={refresh} />,
    certificate: <TrainingCertificatePanel workflowContext={workflowContext} workflow={workflow} onRefresh={refresh} />,
  };

  return (
    <div className="st-scope st-form min-w-0 space-y-4">
      <section className="rounded-[var(--st-radius-lg)] border p-4" style={{ borderColor: "var(--st-border)", background: "var(--st-surface)", boxShadow: "var(--st-shadow-card)" }}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: "var(--st-text-faint)" }}>Procedimiento ST-01-01</p>
            <h2 className="text-lg font-semibold" style={{ color: "var(--st-text)" }}>Entrenamiento técnico y de aplicaciones</h2>
            {fixed ? (
              <p className="mt-1 inline-flex items-center gap-1.5 text-sm" style={{ color: "var(--st-text-muted)" }}>
                <FiLink size={13} /> {SOURCE_LABELS[sourceType] || sourceType} #{sourceId}
              </p>
            ) : null}
          </div>
          <Button size="sm" variant="secondary" leftIcon={FiRefreshCw} onClick={refresh} loading={loading} disabled={!sourceId}>Actualizar</Button>
        </div>

        {!fixed ? (
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <select value={sourceType} onChange={(e) => setSourceType(e.target.value)} aria-label="Origen">
              {Object.entries(SOURCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <input value={sourceId} onChange={(e) => setSourceId(e.target.value)} placeholder="N.º del origen" aria-label="N.º del origen" />
            <input value={requestId} onChange={(e) => setRequestId(e.target.value)} placeholder="N.º de solicitud (opcional)" aria-label="N.º de solicitud" />
            <Button leftIcon={FiLink} onClick={refresh} loading={loading} disabled={!sourceId}>Vincular</Button>
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-1.5">
          <StatChip icon={FiUsers} label="Asistencia" value={pct(event.attendance_percent)} tone={done(event.attendance_percent) ? "success" : "neutral"} />
          <StatChip icon={FiClipboard} label="Encuestas F.ST-06" value={`${metrics.surveys_completed || 0}/${metrics.surveys_total || 0}`} tone={surveysDone ? "success" : "neutral"} />
          <StatChip icon={FiStar} label="Aprobación F.ST-08" value={pct(event.evaluation_percent)} tone={(Number(event.evaluation_percent) || 0) >= 80 ? "success" : "neutral"} />
          <StatChip icon={FiAward} label="Certificado" value={CERT_LABELS[event.certificate_status] || "Pendiente"} tone={event.certificate_status === "delivered" ? "success" : event.certificate_status === "issued" ? "info" : "neutral"} />
          {!workflow && sourceId && !loading ? <StatChip label="Sin iniciar" value="" tone="warning" /> : null}
        </div>
        {error ? <p className="mt-2 text-xs" style={{ color: "var(--st-danger)" }}>{error}</p> : null}
      </section>

      <StageRail active={stage} reachedIndex={reachedIndex} onSelect={setActiveStage} />

      <AnimatePresence mode="wait">
        <motion.div key={stage} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }} className="min-w-0">
          {stageBody[stage]}
        </motion.div>
      </AnimatePresence>

      {sourceId ? (
        <section className="rounded-[var(--st-radius-lg)] border p-4" style={{ borderColor: "var(--st-border)", background: "var(--st-surface)" }}>
          <div className="mb-3 flex gap-1.5">
            {[["timeline", "Historial"], ["documents", "Documentos"]].map(([key, label]) => (
              <button key={key} type="button" onClick={() => setSideTab(key)} className="rounded-full px-3 py-1 text-xs font-semibold" style={{ background: sideTab === key ? "var(--st-accent-soft)" : "var(--st-surface-sunken)", color: sideTab === key ? "var(--st-accent-strong)" : "var(--st-text-muted)" }}>
                {label}
              </button>
            ))}
          </div>
          {sideTab === "timeline" ? <WorkflowTimeline sourceType={sourceType} sourceId={sourceId} /> : <WorkflowDocumentsPanel sourceType={sourceType} sourceId={sourceId} />}
        </section>
      ) : null}
    </div>
  );
};

export default TrainingWorkflowWorkspace;
