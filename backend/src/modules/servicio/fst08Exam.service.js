/**
 * F.ST-08 en línea · evaluación de los asistentes al entrenamiento.
 *  - Banco de preguntas por equipo y nivel (básico/medio/avanzado), lo carga jefe_servicio.
 *  - El evaluador elige equipo + nivel y genera un enlace público (metadata.fst08_exam del evento,
 *    con las preguntas congeladas para que editar el banco no cambie un examen en curso).
 *  - Cada asistente responde y se genera su F.ST-08 (pendiente de calificación).
 *  - El evaluador califica cada respuesta; se regenera el F.ST-08 con la nota y esa nota (%) es la
 *    que usa la regla de aprobación del 80 % (specialist_evaluation_score).
 *  - El asistente ve su calificación con su enlace personal (result_key).
 */
const crypto = require("crypto");
const db = require("../../config/db");
const logger = require("../../config/logger");
const {
  ensureTrainingWorkflowTables,
  getTrainingWorkflowDetail,
  registerFst08TrainingDocument,
} = require("./trainingWorkflow.service");
const { LEVELS, GRADES, PASS_PERCENT, TEMPLATE_VERSION, scoreGrades, questionnaireText, renderFst08FromTemplate } = require("./fst08Template.service");
const {
  buildTrainingDriveFolder,
  generateNarrativePdfBuffer,
  uploadTrainingPdf,
  sanitizeFileToken,
  formatTimestampPart,
  formatDateLabel,
} = require("./trainingDocumentUtils.service");

const PUBLIC_PATH = "/evaluacion-entrenamiento";
const httpError = (message, status, code) => Object.assign(new Error(message), { status, code });
const objectOf = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const examOf = (participant) => objectOf(participant?.specialist_evaluation_payload).exam || null;
const clean = (value, max = 500) => String(value ?? "").trim().slice(0, max);
const levelOf = (value) => {
  const level = clean(value, 20).toLowerCase();
  if (!LEVELS[level]) throw httpError("Nivel inválido: usa básico, medio o avanzado", 400, "EXAM_LEVEL_INVALID");
  return level;
};

// ─── Banco de preguntas ───────────────────────────────────────────────
let bankReady = false;
async function ensureQuestionBankTable() {
  if (bankReady) return;
  await db.query(`
    CREATE SCHEMA IF NOT EXISTS servicio;
    CREATE TABLE IF NOT EXISTS servicio.training_question_bank (
      id SERIAL PRIMARY KEY,
      equipment TEXT NOT NULL,
      level TEXT NOT NULL CHECK (level IN ('basico', 'medio', 'avanzado')),
      question TEXT NOT NULL,
      active BOOLEAN NOT NULL DEFAULT true,
      created_by_email TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_training_question_bank_equipment_level
      ON servicio.training_question_bank (lower(equipment), level) WHERE active;`);
  bankReady = true;
}

/** Equipos del banco con cuántas preguntas tiene cada nivel. */
async function listBankEquipment() {
  await ensureQuestionBankTable();
  const { rows } = await db.query(
    `SELECT min(equipment) AS equipment, level, count(*)::int AS total
       FROM servicio.training_question_bank WHERE active
      GROUP BY lower(equipment), level ORDER BY 1`,
  );
  const map = new Map();
  for (const row of rows) {
    const item = map.get(row.equipment.toLowerCase()) || { equipment: row.equipment, levels: { basico: 0, medio: 0, avanzado: 0 } };
    item.levels[row.level] = row.total;
    map.set(row.equipment.toLowerCase(), item);
  }
  return [...map.values()];
}

async function listBankQuestions({ equipment, level }) {
  await ensureQuestionBankTable();
  const { rows } = await db.query(
    `SELECT id, equipment, level, question FROM servicio.training_question_bank
      WHERE active AND lower(equipment) = lower($1) AND ($2::text IS NULL OR level = $2)
      ORDER BY level, id`,
    [clean(equipment, 120), level ? levelOf(level) : null],
  );
  return rows;
}

/** Agrega preguntas (una por línea si llegan como texto). */
async function addBankQuestions({ equipment, level, questions, user }) {
  await ensureQuestionBankTable();
  const name = clean(equipment, 120);
  if (!name) throw httpError("Indica el equipo (ej. cobas c311)", 400, "BANK_EQUIPMENT_REQUIRED");
  const lvl = levelOf(level);
  const list = (Array.isArray(questions) ? questions : String(questions || "").split(/\r?\n/))
    .map((q) => clean(String(q).replace(/^\s*\d+\s*[.)-]+\s*/, ""), 1000))
    .filter(Boolean);
  if (!list.length) throw httpError("Escribe al menos una pregunta", 400, "BANK_QUESTIONS_REQUIRED");
  const { rows } = await db.query(
    `INSERT INTO servicio.training_question_bank (equipment, level, question, created_by_email)
     SELECT $1, $2, q, $4 FROM unnest($3::text[]) AS q RETURNING id, equipment, level, question`,
    [name, lvl, list, user?.email || null],
  );
  return rows;
}

async function updateBankQuestion({ id, question }) {
  await ensureQuestionBankTable();
  const text = clean(question, 1000);
  if (!text) throw httpError("La pregunta no puede quedar vacía", 400, "BANK_QUESTION_REQUIRED");
  const { rows } = await db.query(
    `UPDATE servicio.training_question_bank SET question = $2, updated_at = now() WHERE id = $1 AND active RETURNING id, equipment, level, question`,
    [Number(id), text],
  );
  if (!rows[0]) throw httpError("Pregunta no encontrada", 404, "BANK_QUESTION_NOT_FOUND");
  return rows[0];
}

async function deleteBankQuestion({ id }) {
  await ensureQuestionBankTable();
  await db.query(`UPDATE servicio.training_question_bank SET active = false, updated_at = now() WHERE id = $1`, [Number(id)]);
  return { id: Number(id) };
}

// ─── Examen del entrenamiento ─────────────────────────────────────────
const headerOf = (event) => {
  const coordination = objectOf(event.coordination_data);
  return {
    client_name: event.client_name || coordination.client_name || "",
    equipment_name: event.equipment_name || coordination.equipment_name || "",
    equipment_serial: event.equipment_serial || coordination.equipment_serial || "",
    responsible_name: coordination.responsible_name || "",
  };
};

/** Crea el enlace (o cambia equipo/nivel mientras nadie haya respondido). */
async function createExamLink({ source_type, source_id, equipment, level, user }) {
  const detail = await getTrainingWorkflowDetail({ source_type, source_id });
  if (!detail?.event) throw httpError("Registra primero la coordinación del entrenamiento (F.ST-04)", 404, "TRAINING_NOT_FOUND");
  if (!detail.participants?.length) {
    throw httpError("Registra primero la asistencia (F.ST-05): la evaluación usa esa lista de participantes", 409, "TRAINING_PARTICIPANTS_REQUIRED");
  }
  const lvl = levelOf(level);
  const questions = await listBankQuestions({ equipment, level: lvl });
  if (!questions.length) throw httpError("El banco no tiene preguntas para ese equipo y nivel", 409, "EXAM_NO_QUESTIONS");
  const current = objectOf(detail.event.metadata).fst08_exam;
  if (current?.token && detail.participants.some(examOf)) {
    throw httpError("Ya hay respuestas: no se puede cambiar el equipo ni el nivel de esta evaluación", 409, "EXAM_ALREADY_ANSWERED");
  }
  const exam = {
    token: current?.token || crypto.randomBytes(24).toString("base64url"),
    equipment: questions[0].equipment,
    level: lvl,
    questions: questions.map((q) => ({ id: String(q.id), text: q.question })),
    created_at: new Date().toISOString(),
    created_by_email: user?.email || null,
  };
  await db.query(
    `UPDATE servicio.training_events
        SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('fst08_exam', $1::jsonb), updated_at = now()
      WHERE id = $2`,
    [JSON.stringify(exam), detail.event.id],
  );
  return { ...exam, path: `${PUBLIC_PATH}/${exam.token}` };
}

async function detailByToken(token) {
  await ensureTrainingWorkflowTables();
  const value = clean(token, 100);
  if (value.length < 20) throw httpError("Enlace de evaluación inválido", 404, "EXAM_NOT_FOUND");
  const { rows } = await db.query(
    `SELECT source_type, source_id FROM servicio.training_events WHERE metadata->'fst08_exam'->>'token' = $1 LIMIT 1`,
    [value],
  );
  if (!rows[0]) throw httpError("Enlace de evaluación inválido o vencido", 404, "EXAM_NOT_FOUND");
  const detail = await getTrainingWorkflowDetail(rows[0]);
  return { ...detail, exam: objectOf(detail.event.metadata).fst08_exam };
}

/** Genera y sube el F.ST-08 de un participante (con o sin calificación). */
async function buildAndUpload({ event, exam, participant, answers, grading }) {
  const header = headerOf(event);
  const data = {
    clientName: header.client_name,
    participantName: participant.full_name,
    equipmentName: header.equipment_name || exam.equipment,
    serial: header.equipment_serial,
    responsibleName: header.responsible_name,
    dateLabel: formatDateLabel(new Date()),
    level: exam.level,
    questions: exam.questions,
    answers,
    grading,
  };
  let buffer;
  let templateMode = "google_docs";
  try {
    buffer = await renderFst08FromTemplate(data);
  } catch (err) {
    logger.warn({ err: err.message }, "[F.ST-08] Plantilla no disponible, se usa el PDF de respaldo");
    templateMode = "fallback_pdf";
    buffer = await generateNarrativePdfBuffer({
      title: "F.ST-08 - EVALUACIÓN ENTRENAMIENTO DE EQUIPOS",
      headerLines: [
        `Cliente: ${data.clientName}`,
        `Nombre participante: ${data.participantName}`,
        `Equipo: ${data.equipmentName}`,
        `Serie: ${data.serial}`,
        `Responsable: ${data.responsibleName}`,
        `Fecha evaluación: ${data.dateLabel}`,
      ],
      sections: [{ title: "Cuestionario", lines: questionnaireText(data).split("\n") }],
    });
  }
  const folders = await buildTrainingDriveFolder({ sourceType: event.source_type, sourceId: event.source_id, clientName: header.client_name });
  const uploaded = await uploadTrainingPdf({
    buffer,
    fileName: `F.ST-08_${sanitizeFileToken(participant.full_name)}_${formatTimestampPart()}.pdf`,
    parentFolderId: folders.clientFolderId,
  });
  return { header, templateMode, folderId: folders.clientFolderId, fileId: uploaded?.id || null, link: uploaded?.webViewLink || null };
}

async function saveExam({ event, participant, exam, score, upload, user }) {
  await registerFst08TrainingDocument({
    payload: {
      source_type: event.source_type,
      source_id: event.source_id,
      client_name: upload.header.client_name,
      equipment_name: upload.header.equipment_name,
      participants: [{ full_name: participant.full_name, email: participant.email, specialist_score: score, exam }],
    },
    document: { file_id: upload.fileId, folder_id: upload.folderId, link: upload.link },
    user,
  });
}

/** Página pública: preguntas y lista de participantes (sin correos ni notas). */
async function getPublicExam(token) {
  const { event, participants, exam } = await detailByToken(token);
  return {
    ...headerOf(event),
    closed: event.stage === "completed",
    equipment: exam.equipment,
    level: exam.level,
    level_label: LEVELS[exam.level],
    questions: exam.questions,
    participants: participants.map((p) => ({ id: p.id, full_name: p.full_name, responded: Boolean(examOf(p)) })),
  };
}

async function submitPublicExam({ token, participantId, answers, ip }) {
  const { event, participants, exam } = await detailByToken(token);
  if (event.stage === "completed") throw httpError("El entrenamiento ya fue cerrado", 409, "EXAM_CLOSED");
  const participant = participants.find((p) => String(p.id) === String(participantId));
  if (!participant) throw httpError("Elige tu nombre de la lista de participantes", 400, "EXAM_PARTICIPANT_REQUIRED");
  if (examOf(participant)) throw httpError("Ya registraste tu evaluación. Gracias.", 409, "EXAM_ALREADY_SUBMITTED");
  const normalized = {};
  for (const q of exam.questions) {
    normalized[q.id] = clean(answers?.[q.id], 3000);
    if (!normalized[q.id]) throw httpError("Responde todas las preguntas", 400, "EXAM_INCOMPLETE");
  }
  const upload = await buildAndUpload({ event, exam, participant, answers: normalized, grading: null });
  const record = {
    answers: normalized,
    submitted_at: new Date().toISOString(),
    ip: ip || null,
    result_key: crypto.randomBytes(12).toString("base64url"),
    file_id: upload.fileId,
    link: upload.link,
    template_version: TEMPLATE_VERSION,
    template_mode: upload.templateMode,
    grading: null,
  };
  await saveExam({ event, participant, exam: record, score: null, upload, user: null });
  return { participant: participant.full_name, result_path: `${PUBLIC_PATH}/${token}/resultado/${record.result_key}` };
}

/** Resultado del participante con su enlace personal. */
async function getPublicResult(token, key) {
  const { event, participants, exam } = await detailByToken(token);
  const participant = participants.find((p) => key && examOf(p)?.result_key === key);
  if (!participant) throw httpError("Enlace de resultado inválido", 404, "EXAM_RESULT_NOT_FOUND");
  const record = examOf(participant);
  const grading = record.grading;
  return {
    ...headerOf(event),
    participant: participant.full_name,
    level_label: LEVELS[exam.level],
    pass_percent: PASS_PERCENT,
    status: grading ? "graded" : "pending",
    percent: grading?.percent ?? null,
    passed: grading?.passed ?? null,
    comments: grading?.comments || null,
    questions: exam.questions.map((q) => ({
      id: q.id,
      text: q.text,
      answer: record.answers?.[q.id] || "",
      grade: grading ? GRADES[grading.grades[q.id]]?.label : null,
    })),
  };
}

/** El evaluador califica las respuestas de un participante y se regenera su F.ST-08. */
async function gradeExam({ source_type, source_id, participant_id, grades, comments, user }) {
  const detail = await getTrainingWorkflowDetail({ source_type, source_id });
  const exam = objectOf(detail?.event?.metadata).fst08_exam;
  if (!exam) throw httpError("La evaluación F.ST-08 no tiene enlace generado", 404, "EXAM_NOT_FOUND");
  const participant = detail.participants.find((p) => String(p.id) === String(participant_id));
  const record = examOf(participant);
  if (!record) throw httpError("El participante aún no responde la evaluación", 409, "EXAM_NOT_ANSWERED");
  const score = scoreGrades(exam.questions, grades);
  if (!score.ok) throw httpError("Califica todas las respuestas", 400, "EXAM_GRADES_INCOMPLETE");
  const grading = {
    ...score,
    comments: clean(comments, 1500) || null,
    evaluator_name: user?.fullname || user?.name || user?.email || null,
    evaluator_email: user?.email || null,
    graded_at: new Date().toISOString(),
  };
  const upload = await buildAndUpload({ event: detail.event, exam, participant, answers: record.answers, grading });
  const next = { ...record, grading, file_id: upload.fileId, link: upload.link, template_mode: upload.templateMode };
  await saveExam({ event: detail.event, participant, exam: next, score: score.percent, upload, user });
  return { participant: participant.full_name, percent: score.percent, passed: score.passed, link: upload.link };
}

module.exports = {
  PUBLIC_PATH,
  listBankEquipment,
  listBankQuestions,
  addBankQuestions,
  updateBankQuestion,
  deleteBankQuestion,
  createExamLink,
  getPublicExam,
  submitPublicExam,
  getPublicResult,
  gradeExam,
};
