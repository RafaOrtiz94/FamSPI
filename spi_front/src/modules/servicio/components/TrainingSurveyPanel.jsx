import React, { useState } from "react";
import { FiCheckCircle, FiClock, FiCopy, FiExternalLink, FiLink, FiMessageCircle, FiUsers } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import { createTrainingSurveyLink } from "../../../core/api/servicioApi";
import { useUI } from "../../../core/ui/UIContext";
import { FormSection, StatChip, driveLink } from "../workspace/forms/FormKit";

const surveyOf = (participant) => participant?.evaluation_payload?.survey || null;

/**
 * F.ST-06 en línea: el especialista genera un enlace público y lo comparte; cada participante
 * (lista del F.ST-05) responde su encuesta y se genera su propio F.ST-06.
 */
const TrainingSurveyPanel = ({ workflowContext, workflow, onRefresh }) => {
  const { showToast } = useUI();
  const [creating, setCreating] = useState(false);
  const participants = workflow?.participants || [];
  const token = workflow?.event?.metadata?.fst06_survey?.token || null;
  const url = token ? `${window.location.origin}/encuesta-entrenamiento/${token}` : "";
  const responded = participants.filter((p) => surveyOf(p)).length;

  const createLink = async () => {
    setCreating(true);
    try {
      await createTrainingSurveyLink(workflowContext);
      await onRefresh?.();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo generar el enlace", "error");
    } finally {
      setCreating(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      showToast("Enlace copiado", "success");
    } catch {
      showToast("No se pudo copiar; selecciona el enlace y cópialo", "warning");
    }
  };

  const shareText = encodeURIComponent(`Encuesta de satisfacción de la capacitación (F.ST-06): ${url}`);

  return (
    <div className="st-scope st-form space-y-4">
      <FormSection
        icon={FiLink}
        title="F.ST-06 · Encuesta de satisfacción (en línea)"
        description="Cada participante responde desde su celular con el enlace y se genera su F.ST-06. Es obligatoria para todos; la aprobación del 80 % se registra en el F.ST-08."
      >
        {!participants.length ? (
          <p className="text-sm" style={{ color: "var(--st-warning)" }}>
            Registra primero la asistencia (F.ST-05): la encuesta usa esa lista de participantes.
          </p>
        ) : !token ? (
          <Button leftIcon={FiLink} onClick={createLink} loading={creating}>Generar enlace de la encuesta</Button>
        ) : (
          <div className="space-y-3">
            <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Enlace de la encuesta" className="w-full" />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" leftIcon={FiCopy} onClick={copy}>Copiar enlace</Button>
              <a href={`https://wa.me/?text=${shareText}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold" style={{ borderColor: "var(--st-border)", color: "var(--st-text)" }}>
                <FiMessageCircle size={14} /> Enviar por WhatsApp
              </a>
              <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold" style={{ borderColor: "var(--st-border)", color: "var(--st-text)" }}>
                <FiExternalLink size={14} /> Abrir
              </a>
            </div>
          </div>
        )}
      </FormSection>

      {participants.length ? (
        <FormSection
          icon={FiUsers}
          tone="info"
          title="Respuestas"
          description="Se actualiza al pulsar Actualizar arriba."
          action={<StatChip icon={FiCheckCircle} label="Respondieron" value={`${responded}/${participants.length}`} tone={responded === participants.length ? "success" : "warning"} />}
        >
          <ul className="divide-y rounded-2xl border" style={{ borderColor: "var(--st-border)" }}>
            {participants.map((p) => {
              const survey = surveyOf(p);
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm" style={{ borderColor: "var(--st-border)" }}>
                  <span className="min-w-0 truncate font-medium" style={{ color: "var(--st-text)" }}>{p.full_name}</span>
                  {survey ? (
                    <span className="flex items-center gap-3">
                      <span style={{ color: "var(--st-success)" }}>Satisfacción {Math.round(survey.percent)} %</span>
                      {survey.file_id ? (
                        <a href={survey.link || driveLink(survey.file_id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold" style={{ color: "var(--st-info)" }}>
                          F.ST-06 <FiExternalLink size={12} />
                        </a>
                      ) : null}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1" style={{ color: "var(--st-text-faint)" }}><FiClock size={13} /> Pendiente</span>
                  )}
                </li>
              );
            })}
          </ul>
        </FormSection>
      ) : null}
    </div>
  );
};

export default TrainingSurveyPanel;
