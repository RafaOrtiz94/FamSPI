import React, { useCallback, useEffect, useState } from "react";
import { FiCheck, FiEdit2, FiPlus, FiTrash2, FiX } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import {
  addQuestionBankQuestions,
  deleteQuestionBankQuestion,
  listQuestionBank,
  listQuestionBankEquipment,
  updateQuestionBankQuestion,
} from "../../../core/api/servicioApi";
import { useUI } from "../../../core/ui/UIContext";
import { Field, Segmented } from "../workspace/forms/FormKit";

export const EXAM_LEVELS = [
  { value: "basico", label: "Básico", tone: "success" },
  { value: "medio", label: "Medio", tone: "info" },
  { value: "avanzado", label: "Avanzado", tone: "accent" },
];
const NEW = "__new__";

/** Banco de preguntas del F.ST-08 por equipo y nivel. Solo jefe de servicio edita (canEdit). */
const QuestionBankManager = ({ canEdit = false }) => {
  const { showToast } = useUI();
  const [equipmentList, setEquipmentList] = useState([]);
  const [equipment, setEquipment] = useState("");
  const [newEquipment, setNewEquipment] = useState("");
  const [level, setLevel] = useState("basico");
  const [questions, setQuestions] = useState([]);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  const current = equipment === NEW ? newEquipment.trim() : equipment;
  const counts = equipmentList.find((e) => e.equipment.toLowerCase() === current.toLowerCase())?.levels || {};
  const pending = draft.split(/\r?\n/).map((q) => q.trim()).filter(Boolean);

  const loadEquipment = useCallback(async () => {
    const list = (await listQuestionBankEquipment().catch(() => [])) || [];
    setEquipmentList(list);
    setEquipment((prev) => prev || list[0]?.equipment || NEW);
  }, []);

  const loadQuestions = useCallback(async () => {
    if (!current || equipment === NEW) return setQuestions([]);
    setQuestions((await listQuestionBank({ equipment: current, level }).catch(() => [])) || []);
  }, [current, equipment, level]);

  useEffect(() => { loadEquipment(); }, [loadEquipment]);
  useEffect(() => { loadQuestions(); }, [loadQuestions]);

  const run = async (fn, ok) => {
    setBusy(true);
    try {
      await fn();
      if (ok) showToast(ok, "success");
      await loadEquipment();
      await loadQuestions();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo guardar", "error");
    } finally {
      setBusy(false);
    }
  };

  const add = () => run(async () => {
    await addQuestionBankQuestions({ equipment: current, level, questions: pending });
    setDraft("");
    if (equipment === NEW) { setEquipment(current); setNewEquipment(""); }
  }, `${pending.length} pregunta(s) agregada(s)`);

  return (
    <div className="st-scope st-form space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Equipo">
          <select value={equipment} onChange={(e) => setEquipment(e.target.value)}>
            {equipmentList.map((e) => <option key={e.equipment} value={e.equipment}>{e.equipment}</option>)}
            {canEdit ? <option value={NEW}>+ Nuevo equipo…</option> : null}
          </select>
        </Field>
        {equipment === NEW ? (
          <Field label="Nombre del equipo" hint="Ej. cobas c311">
            <input value={newEquipment} onChange={(e) => setNewEquipment(e.target.value)} placeholder="cobas c311" />
          </Field>
        ) : null}
      </div>

      <Segmented value={level} onChange={setLevel} options={EXAM_LEVELS.map((l) => ({ ...l, label: `${l.label} · ${counts[l.value] || 0}` }))} />

      {questions.length ? (
        <ol className="divide-y rounded-2xl border" style={{ borderColor: "var(--st-border)" }}>
          {questions.map((q, i) => (
            <li key={q.id} className="flex items-start gap-3 px-3 py-2.5 text-sm" style={{ borderColor: "var(--st-border)" }}>
              <span className="mt-0.5 w-6 shrink-0 text-right font-semibold tabular-nums" style={{ color: "var(--st-text-faint)" }}>{i + 1}.</span>
              {editing?.id === q.id ? (
                <>
                  <textarea rows={2} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} className="min-w-0 flex-1" aria-label="Editar pregunta" />
                  <button type="button" aria-label="Guardar" disabled={busy} onClick={() => run(async () => { await updateQuestionBankQuestion(q.id, editing.text); setEditing(null); }, "Pregunta actualizada")} style={{ color: "var(--st-success)" }}><FiCheck /></button>
                  <button type="button" aria-label="Cancelar" onClick={() => setEditing(null)} style={{ color: "var(--st-text-faint)" }}><FiX /></button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1" style={{ color: "var(--st-text)" }}>{q.question}</span>
                  {canEdit ? (
                    <span className="flex shrink-0 gap-2">
                      <button type="button" aria-label="Editar" onClick={() => setEditing({ id: q.id, text: q.question })} style={{ color: "var(--st-text-muted)" }}><FiEdit2 size={14} /></button>
                      <button type="button" aria-label="Eliminar" disabled={busy} onClick={() => window.confirm("¿Quitar esta pregunta del banco?") && run(() => deleteQuestionBankQuestion(q.id), "Pregunta eliminada")} style={{ color: "var(--st-danger)" }}><FiTrash2 size={14} /></button>
                    </span>
                  ) : null}
                </>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="rounded-2xl border border-dashed px-3 py-4 text-center text-sm" style={{ borderColor: "var(--st-border)", color: "var(--st-text-faint)" }}>
          {current ? "Este nivel aún no tiene preguntas." : "Elige o crea un equipo."}
        </p>
      )}

      {canEdit ? (
        <Field label="Agregar preguntas" hint="Una por línea. Puedes pegar una lista completa; los números al inicio se quitan solos.">
          <textarea rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={"¿Cuántas pruebas por hora procesa el equipo?\nIndique las soluciones externas que utiliza el equipo"} />
          <div className="mt-2 flex justify-end">
            <Button size="sm" leftIcon={FiPlus} onClick={add} loading={busy} disabled={!current || !pending.length}>
              {pending.length ? `Agregar ${pending.length} a ${EXAM_LEVELS.find((l) => l.value === level).label}` : "Agregar"}
            </Button>
          </div>
        </Field>
      ) : null}
    </div>
  );
};

export default QuestionBankManager;
