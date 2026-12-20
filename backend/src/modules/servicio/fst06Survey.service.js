/**
 * F.ST-06 en línea: el especialista genera un enlace público por entrenamiento; cada participante
 * (lista del F.ST-05) responde la encuesta una vez y se genera su propio F.ST-06 en Drive.
 * El enlace (token) se guarda en training_events.metadata.fst06_survey.
 */
const crypto = require("crypto");
const db = require("../../config/db");
const logger = require("../../config/logger");
const {
  ensureTrainingWorkflowTables,
  getTrainingWorkflowDetail,
  registerFst06TrainingDocument,
} = require("./trainingWorkflow.service");
const { FST06_SECTIONS, SCALE, TEMPLATE_VERSION, scoreSurvey, renderFst06FromTemplate } = require("./fst06Template.service");
const {
  buildTrainingDriveFolder,
  generateNarrativePdfBuffer,
  uploadTrainingPdf,
  sanitizeFileToken,
  formatTimestampPart,
} = require("./trainingDocumentUtils.service");

const PUBLIC_PATH = "/encuesta-entrenamiento";

const httpError = (message, status, code) => Object.assign(new Error(message), { status, code });
const surveyOf = (participant) => participant?.evaluation_payload?.survey || null;
const objectOf = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

/** Crea (o devuelve) el enlace público de la encuesta del entrenamiento. */
async function createSurveyLink({ source_type, source_id, user }) {
  const detail = await getTrainingWorkflowDetail({ source_type, source_id });
  if (!detail?.event) throw httpError("Registra primero la coordinación del entrenamiento (F.ST-04)", 404, "TRAINING_NOT_FOUND");
  if (!detail.participants?.length) {
    throw httpError("Registra primero la asistencia (F.ST-05): la encuesta usa esa lista de participantes", 409, "TRAINING_PARTICIPANTS_REQUIRED");
  }
  const current = objectOf(detail.event.metadata).fst06_survey;
  if (current?.token) return { token: current.token, path: `${PUBLIC_PATH}/${current.token}` };

  const survey = {
    token: crypto.randomBytes(24).toString("base64url"),
    created_at: new Date().toISOString(),
    created_by_email: user?.email || null,
  };
  await db.query(
    `UPDATE servicio.training_events
        SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('fst06_survey', $1::jsonb),
            updated_at = now()
      WHERE id = $2`,
    [JSON.stringify(survey), detail.event.id],
  );
  return { token: survey.token, path: `${PUBLIC_PATH}/${survey.token}` };
}

async function detailByToken(token) {
  await ensureTrainingWorkflowTables();
  const value = String(token || "").trim();
  if (value.length < 20) throw httpError("Enlace de encuesta inválido", 404, "SURVEY_NOT_FOUND");
  const { rows } = await db.query(
    `SELECT source_type, source_id FROM servicio.training_events WHERE metadata->'fst06_survey'->>'token' = $1 LIMIT 1`,
    [value],
  );
  if (!rows[0]) throw httpError("Enlace de encuesta inválido o vencido", 404, "SURVEY_NOT_FOUND");
  return getTrainingWorkflowDetail(rows[0]);
}

const headerOf = (event) => {
  const coordination = objectOf(event.coordination_data);
  return {
    client_name: event.client_name || coordination.client_name || "",
    equipment_name: event.equipment_name || coordination.equipment_name || "",
    equipment_serial: event.equipment_serial || coordination.equipment_serial || "",
    responsible_name: coordination.responsible_name || "",
  };
};

/** Datos de la página pública: solo lo necesario (sin correos ni puntajes). */
async function getPublicSurvey(token) {
  const { event, participants } = await detailByToken(token);
  return {
    ...headerOf(event),
    closed: event.stage === "completed",
    sections: FST06_SECTIONS.map((section) => ({
      title: section.title,
      questions: section.questions.map(([key, label]) => ({ key, label })),
    })),
    scale: SCALE,
    participants: participants.map((p) => ({ id: p.id, full_name: p.full_name, responded: Boolean(surveyOf(p)) })),
  };
}

/** Registra la encuesta de un participante y genera su F.ST-06. */
async function submitPublicSurvey({ token, participantId, answers, observations, ip }) {
  const { event, participants } = await detailByToken(token);
  if (event.stage === "completed") throw httpError("El entrenamiento ya fue cerrado", 409, "SURVEY_CLOSED");
  const participant = participants.find((p) => String(p.id) === String(participantId));
  if (!participant) throw httpError("Elige tu nombre de la lista de participantes", 400, "SURVEY_PARTICIPANT_REQUIRED");
  if (surveyOf(participant)) throw httpError("Ya registraste tu encuesta. Gracias.", 409, "SURVEY_ALREADY_SUBMITTED");
  const score = scoreSurvey(answers);
  if (!score.ok) throw httpError("Responde todas las preguntas de la encuesta", 400, "SURVEY_INCOMPLETE");

  const header = headerOf(event);
  const observationText = String(observations || "").trim().slice(0, 1500);
  const data = {
    clientName: header.client_name,
    participantName: participant.full_name,
    equipmentName: header.equipment_name,
    serial: header.equipment_serial,
    responsibleName: header.responsible_name,
    answers: score.answers,
    observations: observationText,
  };

  let buffer;
  let templateMode = "google_docs";
  try {
    buffer = await renderFst06FromTemplate(data);
  } catch (err) {
    logger.warn({ err: err.message }, "[F.ST-06] Plantilla no disponible, se usa el PDF de respaldo");
    templateMode = "fallback_pdf";
    buffer = await generateNarrativePdfBuffer({
      title: "F.ST-06 - ENCUESTA DE SATISFACCIÓN DE LA CAPACITACIÓN",
      headerLines: [
        `Cliente: ${data.clientName}`,
        `Participante: ${data.participantName}`,
        `Equipo: ${data.equipmentName}`,
        `Serie: ${data.serial}`,
        `Responsable: ${data.responsibleName}`,
      ],
      sections: [
        ...FST06_SECTIONS.map((section) => ({
          title: section.title,
          lines: section.questions.map(([key, label]) => `${label} ${score.answers[key]} (${SCALE[score.answers[key]]})`),
        })),
        { title: "Observaciones", lines: [observationText || "Sin observaciones"] },
      ],
    });
  }

  const folders = await buildTrainingDriveFolder({
    sourceType: event.source_type,
    sourceId: event.source_id,
    clientName: header.client_name,
  });
  const uploaded = await uploadTrainingPdf({
    buffer,
    fileName: `F.ST-06_${sanitizeFileToken(participant.full_name)}_${formatTimestampPart()}.pdf`,
    parentFolderId: folders.clientFolderId,
  });

  const survey = {
    answers: score.answers,
    total: score.total,
    max: score.max,
    average: score.average,
    percent: score.percent,
    observations: observationText || null,
    submitted_at: new Date().toISOString(),
    ip: ip || null,
    file_id: uploaded?.id || null,
    link: uploaded?.webViewLink || null,
    template_version: TEMPLATE_VERSION,
    template_mode: templateMode,
  };
  await registerFst06TrainingDocument({
    payload: {
      source_type: event.source_type,
      source_id: event.source_id,
      client_name: header.client_name,
      equipment_name: header.equipment_name,
      participants: [{ full_name: participant.full_name, email: participant.email, evaluation_score: score.percent, survey }],
    },
    document: { file_id: uploaded?.id || null, folder_id: folders.clientFolderId, link: uploaded?.webViewLink || null },
    user: null,
  });
  return { ok: true, participant: participant.full_name, percent: score.percent };
}

module.exports = { createSurveyLink, getPublicSurvey, submitPublicSurvey, PUBLIC_PATH };
