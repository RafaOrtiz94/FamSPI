import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FiCheckCircle, FiClipboard, FiPlus, FiStar, FiTrash2, FiUser, FiUsers } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import { generateTrainingEvaluationPDF, generateTrainingSpecialistEvaluationPDF } from "../../../core/api/servicioApi";
import { useUI } from "../../../core/ui/UIContext";
import { Field, FormSection, ResultBanner, StatChip, driveLink } from "../workspace/forms/FormKit";

const PASS_SCORE = 80;
let nextId = 1;
const emptyParticipant = () => ({ id: nextId++, full_name: "", role_title: "", email: "", score: "", comments: "", corrective_action: "" });
const toScore = (value) => {
  if (value === "" || value === null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
};

/** Anillo de puntaje: se llena según la nota y cambia a verde al llegar al mínimo de aprobación. */
const ScoreRing = ({ score }) => {
  const value = toScore(score);
  const pass = value !== null && value >= PASS_SCORE;
  const color = value === null ? "var(--st-text-faint)" : pass ? "var(--st-success)" : "var(--st-warning)";
  const c = 2 * Math.PI * 16;
  return (
    <svg viewBox="0 0 40 40" className="h-11 w-11 shrink-0" role="img" aria-label={value === null ? "Sin puntaje" : `Puntaje ${value}`}>
      <circle cx="20" cy="20" r="16" style={{ fill: "none", stroke: "var(--st-surface-sunken)", strokeWidth: 4 }} />
      <motion.circle
        cx="20" cy="20" r="16"
        style={{ fill: "none", stroke: color, strokeWidth: 4, strokeLinecap: "round", transform: "rotate(-90deg)", transformOrigin: "center", transformBox: "fill-box" }}
        strokeDasharray={c}
        initial={false}
        animate={{ strokeDashoffset: c * (1 - (value ?? 0) / 100) }}
        transition={{ type: "spring", stiffness: 90, damping: 18 }}
      />
      <text x="20" y="24" textAnchor="middle" style={{ fontSize: 11, fontWeight: 700, fill: color }}>{value ?? "–"}</text>
    </svg>
  );
};

/** F.ST-06 (participantes) y F.ST-08 (especialista): puntajes con regla de aprobación del 80 %. */
const TrainingEvaluationStepper = ({ workflowContext = null, mode = "participant", onCompleted = null }) => {
  const specialist = mode === "specialist";
  const { showToast } = useUI();
  const [header, setHeader] = useState({ client_name: "", equipment_name: "", specialist_name: "", evaluator_name: "" });
  const [participants, setParticipants] = useState(() => [emptyParticipant()]);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  const valid = useMemo(() => participants.filter((p) => p.full_name.trim()), [participants]);
  const passed = valid.filter((p) => (toScore(p.score) ?? -1) >= PASS_SCORE).length;
  const update = (id, patch) => setParticipants((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const setH = (key) => (e) => setHeader((h) => ({ ...h, [key]: e.target.value }));

  const submit = async () => {
    if (!workflowContext?.source_type || !workflowContext?.source_id) return showToast("Vincula el entrenamiento a su origen antes de registrar.", "error");
    if (!valid.length) return showToast("Registra al menos un participante evaluado.", "error");
    if (valid.some((p) => toScore(p.score) === null)) return showToast("Cada participante necesita un puntaje entre 0 y 100.", "error");
    const list = valid.map((p) => {
      const base = { full_name: p.full_name.trim(), role_title: p.role_title.trim(), email: p.email.trim() };
      return specialist
        ? { ...base, specialist_score: toScore(p.score), comments: p.comments.trim(), corrective_action: p.corrective_action.trim() }
        : { ...base, evaluation_score: toScore(p.score), remarks: p.comments.trim() };
    });
    const payload = Object.fromEntries(Object.entries(header).map(([k, v]) => [k, v.trim() || null]));
    setSubmitting(true);
    try {
      const response = specialist
        ? await generateTrainingSpecialistEvaluationPDF({ ...payload, participants: list }, workflowContext)
        : await generateTrainingEvaluationPDF({ ...payload, participants: list }, workflowContext);
      if (!response?.ok) return showToast(response?.message || "No se pudo registrar la evaluación.", "error");
      setResult(response);
      showToast(specialist ? "Evaluación del especialista registrada" : "Evaluación de participantes registrada", "success");
      onCompleted?.(response);
    } catch (error) {
      showToast(error?.response?.data?.message || "Error registrando la evaluación.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="st-scope st-form space-y-4">
      <FormSection
        icon={specialist ? FiStar : FiClipboard}
        title={specialist ? "F.ST-08 · Evaluación del especialista" : "F.ST-06 · Evaluación de participantes"}
        description={`Aprueba quien tiene asistencia completa y al menos ${PASS_SCORE} puntos.`}
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Cliente"><input value={header.client_name} onChange={setH("client_name")} /></Field>
          <Field label="Equipo"><input value={header.equipment_name} onChange={setH("equipment_name")} /></Field>
          <Field label="Especialista"><input value={header.specialist_name} onChange={setH("specialist_name")} /></Field>
          <Field label={specialist ? "Evaluador del especialista" : "Evaluador"}><input value={header.evaluator_name} onChange={setH("evaluator_name")} /></Field>
        </div>
      </FormSection>

      <FormSection
        icon={FiUsers}
        tone="info"
        title="Participantes evaluados"
        description="Escribe el puntaje y el anillo muestra si aprueba."
        action={<Button size="sm" variant="secondary" leftIcon={FiPlus} onClick={() => setParticipants((p) => [...p, emptyParticipant()])}>Agregar</Button>}
      >
        <div className="space-y-3">
          <AnimatePresence>
            {participants.map((p, index) => (
              <motion.div key={p.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -20 }} className="rounded-2xl border p-3" style={{ borderColor: "var(--st-border)", background: "var(--st-surface-sunken)" }}>
                <div className="mb-3 flex items-center gap-3">
                  <ScoreRing score={p.score} />
                  <p className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-semibold" style={{ color: "var(--st-text)" }}>
                    <FiUser size={14} /> <span className="truncate">{p.full_name.trim() || `Participante ${index + 1}`}</span>
                  </p>
                  <button type="button" onClick={() => setParticipants((prev) => prev.filter((x) => x.id !== p.id))} disabled={participants.length <= 1} aria-label="Quitar participante" className="rounded-lg p-2 disabled:opacity-30" style={{ color: "var(--st-danger)" }}>
                    <FiTrash2 size={15} />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <Field label="Nombre" required><input value={p.full_name} onChange={(e) => update(p.id, { full_name: e.target.value })} /></Field>
                  <Field label="Cargo"><input value={p.role_title} onChange={(e) => update(p.id, { role_title: e.target.value })} /></Field>
                  <Field label="Correo"><input type="email" value={p.email} onChange={(e) => update(p.id, { email: e.target.value })} /></Field>
                  <Field label="Puntaje (0 a 100)" required><input type="number" min="0" max="100" value={p.score} onChange={(e) => update(p.id, { score: e.target.value })} /></Field>
                  <Field label={specialist ? "Comentarios del especialista" : "Observaciones"} span><textarea rows={2} value={p.comments} onChange={(e) => update(p.id, { comments: e.target.value })} /></Field>
                  {specialist ? <Field label="Acción correctiva" span><textarea rows={2} value={p.corrective_action} onChange={(e) => update(p.id, { corrective_action: e.target.value })} /></Field> : null}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            <StatChip icon={FiUsers} label="Evaluados" value={valid.length} tone="info" />
            <StatChip icon={FiCheckCircle} label="Aprueban" value={`${passed}/${valid.length}`} tone={valid.length && passed === valid.length ? "success" : "warning"} />
          </div>
          <Button leftIcon={FiCheckCircle} onClick={submit} loading={submitting}>{specialist ? "Registrar F.ST-08" : "Registrar F.ST-06"}</Button>
        </div>
      </FormSection>

      {result?.ok ? <ResultBanner title="Evaluación registrada en el expediente" detail="El PDF quedó guardado en la carpeta del entrenamiento." link={driveLink(result.pdfId)} /> : null}
    </div>
  );
};

export default TrainingEvaluationStepper;
