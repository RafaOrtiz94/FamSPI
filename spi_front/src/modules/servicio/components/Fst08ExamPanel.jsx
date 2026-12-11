import React, { useEffect, useMemo, useState } from "react";
import { FiBookOpen, FiCheckCircle, FiClock, FiCopy, FiEdit3, FiExternalLink, FiLink, FiMessageCircle, FiUsers } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import Modal from "../../../core/ui/components/Modal";
import { useAuth } from "../../../core/auth/AuthContext";
import { useUI } from "../../../core/ui/UIContext";
import { createTrainingExamLink, gradeTrainingExam, listQuestionBank, listQuestionBankEquipment } from "../../../core/api/servicioApi";
import { Field, FormSection, Segmented, StatChip, driveLink } from "../workspace/forms/FormKit";
import QuestionBankManager, { EXAM_LEVELS } from "./QuestionBankManager";

const PASS = 80;
const GRADE_OPTIONS = [
  { value: "correct", label: "Correcta", tone: "success", points: 1 },
  { value: "partial", label: "Parcial", tone: "warning", points: 0.5 },
  { value: "incorrect", label: "Incorrecta", tone: "danger", points: 0 },
];
const BANK_EDITORS = ["jefe_servicio", "jefe_servicio_tecnico", "admin", "administrador"];
const examOf = (p) => p?.specialist_evaluation_payload?.exam || null;
const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const levelLabel = (v) => EXAM_LEVELS.find((l) => l.value === v)?.label || v;
const linkStyle = { borderColor: "var(--st-border)", color: "var(--st-text)" };
const linkClass = "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold";

const copyText = async (text, showToast, ok = "Enlace copiado") => {
  try {
    await navigator.clipboard.writeText(text);
    showToast(ok, "success");
  } catch {
    showToast("No se pudo copiar; selecciona el enlace y cópialo", "warning");
  }
};

/** Calificación de un participante: cada respuesta Correcta / Parcial / Incorrecta. */
const GradeModal = ({ open, onClose, exam, participant, onSave }) => {
  const record = examOf(participant);
  const [grades, setGrades] = useState({});
  const [comments, setComments] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setGrades(record?.grading?.grades || {});
    setComments(record?.grading?.comments || "");
  }, [record]);
  if (!open || !record) return null;
  const graded = exam.questions.filter((q) => grades[q.id]).length;
  const points = exam.questions.reduce((sum, q) => sum + (GRADE_OPTIONS.find((g) => g.value === grades[q.id])?.points || 0), 0);
  const percent = exam.questions.length ? Math.round((points / exam.questions.length) * 10000) / 100 : 0;
  const complete = graded === exam.questions.length;

  const save = async () => {
    setSaving(true);
    try {
      await onSave({ participant_id: participant.id, grades, comments });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Calificar · ${participant.full_name}`} maxWidth="max-w-3xl">
      <div className="st-scope st-form space-y-4">
        <ol className="space-y-3">
          {exam.questions.map((q, i) => (
            <li key={q.id} className="space-y-2 rounded-2xl border p-3" style={{ borderColor: "var(--st-border)" }}>
              <p className="text-sm font-semibold" style={{ color: "var(--st-text)" }}>{i + 1}. {q.text}</p>
              <p className="whitespace-pre-wrap rounded-xl px-3 py-2 text-sm" style={{ background: "var(--st-surface-sunken)", color: "var(--st-text)" }}>
                {record.answers?.[q.id] || "(sin respuesta)"}
              </p>
              <Segmented value={grades[q.id]} onChange={(v) => setGrades((prev) => ({ ...prev, [q.id]: v }))} options={GRADE_OPTIONS} />
            </li>
          ))}
        </ol>
        <Field label="Comentarios para el participante (opcional)">
          <textarea rows={2} value={comments} onChange={(e) => setComments(e.target.value)} maxLength={1500} />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <StatChip
            icon={FiCheckCircle}
            label={complete ? (percent >= PASS ? "Aprobado" : "No aprobado") : `Calificadas ${graded}/${exam.questions.length}`}
            value={`${percent} %`}
            tone={!complete ? "neutral" : percent >= PASS ? "success" : "danger"}
          />
          <Button onClick={save} loading={saving} disabled={!complete}>Guardar calificación y generar F.ST-08</Button>
        </div>
      </div>
    </Modal>
  );
};

/**
 * F.ST-08 en línea: el evaluador elige equipo y nivel del banco, comparte el enlace, cada asistente
 * responde (se genera su F.ST-08) y luego el evaluador califica. La nota (%) aplica la regla del 80 %.
 */
const Fst08ExamPanel = ({ workflowContext, workflow, onRefresh }) => {
  const { user } = useAuth();
  const { showToast } = useUI();
  const canEditBank = [user?.role, user?.scope].flatMap((v) => String(v || "").toLowerCase().split(",")).some((r) => BANK_EDITORS.includes(r.trim()));
  const participants = workflow?.participants || [];
  const exam = workflow?.event?.metadata?.fst08_exam || null;
  const url = exam?.token ? `${window.location.origin}/evaluacion-entrenamiento/${exam.token}` : "";
  const answered = participants.filter(examOf);
  const gradedCount = answered.filter((p) => examOf(p).grading).length;

  const [bankOpen, setBankOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const [equipmentList, setEquipmentList] = useState([]);
  const [equipment, setEquipment] = useState("");
  const [level, setLevel] = useState("basico");
  const [preview, setPreview] = useState([]);
  const [creating, setCreating] = useState(false);
  const [grading, setGrading] = useState(null);
  const selecting = !exam || changing;

  useEffect(() => {
    if (!selecting || bankOpen) return;
    listQuestionBankEquipment().then((list = []) => {
      setEquipmentList(list);
      const target = norm(workflow?.event?.equipment_name);
      const match = list.find((e) => target && (target.includes(norm(e.equipment)) || norm(e.equipment).includes(target)));
      setEquipment((prev) => prev || exam?.equipment || match?.equipment || list[0]?.equipment || "");
    }).catch(() => setEquipmentList([]));
  }, [selecting, bankOpen, workflow?.event?.equipment_name, exam?.equipment]);

  useEffect(() => {
    if (!selecting || !equipment) return setPreview([]);
    listQuestionBank({ equipment, level }).then((rows) => setPreview(rows || [])).catch(() => setPreview([]));
  }, [selecting, equipment, level]);

  const counts = useMemo(() => equipmentList.find((e) => e.equipment === equipment)?.levels || {}, [equipmentList, equipment]);

  const createLink = async () => {
    setCreating(true);
    try {
      await createTrainingExamLink(workflowContext, equipment, level);
      setChanging(false);
      await onRefresh?.();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo generar el enlace", "error");
    } finally {
      setCreating(false);
    }
  };

  const saveGrade = async (body) => {
    try {
      const res = await gradeTrainingExam(workflowContext, body);
      showToast(`${res.participant}: ${res.percent} % · ${res.passed ? "aprobado" : "no aprobado"}`, res.passed ? "success" : "warning");
      await onRefresh?.();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo guardar la calificación", "error");
      throw error;
    }
  };

  const bankButton = (
    <Button size="sm" variant="secondary" leftIcon={FiBookOpen} onClick={() => setBankOpen(true)}>
      {canEditBank ? "Banco de preguntas" : "Ver banco"}
    </Button>
  );

  return (
    <div className="st-scope st-form space-y-4">
      <FormSection
        icon={FiLink}
        title="F.ST-08 · Evaluación de los asistentes"
        description="Elige el equipo y el nivel, comparte el enlace y cada asistente responde desde su celular. Luego calificas cada respuesta: se aprueba con 80 % o más."
        action={bankButton}
      >
        {!participants.length ? (
          <p className="text-sm" style={{ color: "var(--st-warning)" }}>
            Registra primero la asistencia (F.ST-05): la evaluación usa esa lista de participantes.
          </p>
        ) : selecting ? (
          <div className="space-y-3">
            {equipmentList.length ? (
              <>
                <Field label="Equipo">
                  <select value={equipment} onChange={(e) => setEquipment(e.target.value)}>
                    {equipmentList.map((e) => <option key={e.equipment} value={e.equipment}>{e.equipment}</option>)}
                  </select>
                </Field>
                <Segmented value={level} onChange={setLevel} options={EXAM_LEVELS.map((l) => ({ ...l, label: `${l.label} · ${counts[l.value] || 0}` }))} />
                {preview.length ? (
                  <ol className="list-decimal space-y-1 rounded-2xl border py-3 pl-9 pr-3 text-sm" style={{ borderColor: "var(--st-border)", color: "var(--st-text)" }}>
                    {preview.map((q) => <li key={q.id}>{q.question}</li>)}
                  </ol>
                ) : (
                  <p className="text-sm" style={{ color: "var(--st-text-faint)" }}>Este nivel no tiene preguntas en el banco.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button leftIcon={FiLink} onClick={createLink} loading={creating} disabled={!preview.length}>
                    {exam ? "Guardar cambio de nivel" : `Generar enlace con ${preview.length} pregunta(s)`}
                  </Button>
                  {changing ? <Button variant="secondary" onClick={() => setChanging(false)}>Cancelar</Button> : null}
                </div>
              </>
            ) : (
              <p className="text-sm" style={{ color: "var(--st-warning)" }}>
                El banco de preguntas está vacío. {canEditBank ? "Carga preguntas con «Banco de preguntas»." : "Pide al jefe de servicio que cargue las preguntas del equipo."}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <StatChip icon={FiBookOpen} label={exam.equipment} value={`${levelLabel(exam.level)} · ${exam.questions.length} preguntas`} tone="info" />
              {!answered.length ? (
                <button type="button" onClick={() => setChanging(true)} className="text-sm font-semibold underline" style={{ color: "var(--st-info)" }}>Cambiar equipo o nivel</button>
              ) : null}
            </div>
            <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Enlace de la evaluación" className="w-full" />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" leftIcon={FiCopy} onClick={() => copyText(url, showToast)}>Copiar enlace</Button>
              <a href={`https://wa.me/?text=${encodeURIComponent(`Evaluación del entrenamiento (F.ST-08): ${url}`)}`} target="_blank" rel="noreferrer" className={linkClass} style={linkStyle}>
                <FiMessageCircle size={14} /> Enviar por WhatsApp
              </a>
              <a href={url} target="_blank" rel="noreferrer" className={linkClass} style={linkStyle}><FiExternalLink size={14} /> Abrir</a>
            </div>
          </div>
        )}
      </FormSection>

      {exam && participants.length ? (
        <FormSection
          icon={FiUsers}
          tone="info"
          title="Respuestas y calificación"
          description="Se actualiza al pulsar Actualizar arriba. Comparte a cada asistente su enlace de resultado para que vea su nota."
          action={<StatChip icon={FiCheckCircle} label="Calificados" value={`${gradedCount}/${participants.length}`} tone={gradedCount === participants.length ? "success" : "warning"} />}
        >
          <ul className="divide-y rounded-2xl border" style={{ borderColor: "var(--st-border)" }}>
            {participants.map((p) => {
              const record = examOf(p);
              const g = record?.grading;
              const resultUrl = record?.result_key ? `${url}/resultado/${record.result_key}` : "";
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm" style={{ borderColor: "var(--st-border)" }}>
                  <span className="min-w-0 truncate font-medium" style={{ color: "var(--st-text)" }}>{p.full_name}</span>
                  {!record ? (
                    <span className="inline-flex items-center gap-1" style={{ color: "var(--st-text-faint)" }}><FiClock size={13} /> Sin responder</span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-3">
                      {g ? (
                        <span className="font-semibold" style={{ color: g.passed ? "var(--st-success)" : "var(--st-danger)" }}>{g.percent} % · {g.passed ? "Aprobado" : "No aprobado"}</span>
                      ) : (
                        <span style={{ color: "var(--st-warning)" }}>Por calificar</span>
                      )}
                      <Button size="sm" variant={g ? "secondary" : "primary"} leftIcon={FiEdit3} onClick={() => setGrading(p)}>{g ? "Recalificar" : "Calificar"}</Button>
                      <button type="button" onClick={() => copyText(resultUrl, showToast, "Enlace de resultado copiado")} className="inline-flex items-center gap-1 font-semibold" style={{ color: "var(--st-info)" }}>
                        <FiCopy size={12} /> Resultado
                      </button>
                      {record.file_id ? (
                        <a href={record.link || driveLink(record.file_id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold" style={{ color: "var(--st-info)" }}>
                          F.ST-08 <FiExternalLink size={12} />
                        </a>
                      ) : null}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </FormSection>
      ) : null}

      <GradeModal open={Boolean(grading)} onClose={() => setGrading(null)} exam={exam} participant={grading} onSave={saveGrade} />
      <Modal open={bankOpen} onClose={() => setBankOpen(false)} title="Banco de preguntas F.ST-08" maxWidth="max-w-3xl">
        <QuestionBankManager canEdit={canEditBank} />
      </Modal>
    </div>
  );
};

export default Fst08ExamPanel;
