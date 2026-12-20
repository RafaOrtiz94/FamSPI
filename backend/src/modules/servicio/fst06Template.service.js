/**
 * F.ST-06 · Encuesta de satisfacción de la capacitación (V04) desde la plantilla de Google Docs.
 * La responde cada participante en línea (enlace público) y se genera un documento por participante.
 * La plantilla no tiene etiquetas: se llena por posición (encabezado y una X en la columna 4..1).
 */
const { docs, drive } = require("../../config/google");
const { copyTemplate, exportPdfBuffer } = require("../../utils/drive");
const logger = require("../../config/logger");

const DEFAULT_TEMPLATE_ID = "1gdJmS3WGMO1-v-v2ECS5ULokzIsxo4H8qdnyG7oRVnw";
const TEMPLATE_ID = () => process.env.DOC_TEMPLATE_FST06 || DEFAULT_TEMPLATE_ID;
const TEMPLATE_VERSION = "V04";

// Mismo orden que la tabla de la plantilla (cada sección ocupa una fila de título).
const FST06_SECTIONS = [
  {
    title: "Sobre el curso",
    questions: [
      ["course_objectives", "¿Se cumplieron los objetivos planeados al iniciar el curso?"],
      ["course_time", "¿El contenido del curso fue distribuido adecuadamente en el tiempo?"],
      ["course_expectations", "¿El curso cumplió con las expectativas planeadas por usted?"],
    ],
  },
  {
    title: "Sobre el instructor",
    questions: [
      ["instructor_focus", "¿El instructor se concentró en los puntos importantes del tema?"],
      ["instructor_knowledge", "¿El instructor demostró conocimiento sobre el contenido del curso?"],
      ["instructor_motivation", "¿El instructor logró mantener al grupo motivado durante el entrenamiento?"],
      ["instructor_punctuality", "¿El instructor mantuvo la puntualidad?"],
    ],
  },
  {
    title: "Sobre los conocimientos y destrezas adquiridas por usted",
    questions: [
      ["skills_operation", "¿Cree usted haber adquirido los conocimientos necesarios para el manejo del equipo?"],
      ["skills_maintenance", "¿Se siente capaz de realizar los mantenimientos/procedimientos sugeridos para el arranque y operatividad del equipo?"],
      ["skills_quality_control", "¿Considera que está en la capacidad de realizar las actualizaciones de los valores de calibradores y/o controles cada cambio de lote; realizar la corrida diaria del control de calidad evaluar su comportamiento y realizar acciones correctivas?"],
      ["skills_samples", "¿Considera que está en la capacidad de procesar muestras de rutina y emergencias en el equipo instalado?"],
      ["skills_troubleshooting", "¿Se siente capaz de resolver problemas básicos frente al equipo instalado?"],
      ["skills_support", "¿Cree usted que está capacitado para identificar, reportar un problema y solicitar soporte de primera línea (Call Center)?"],
    ],
  },
];

const SCALE = { 4: "Excelente", 3: "Bueno", 2: "Regular", 1: "Deficiente" };

// Fila de la tabla de criterios para cada pregunta (fila 0 = título; cada sección suma su fila de encabezado).
const QUESTION_ROWS = (() => {
  const rows = {};
  let row = 0;
  for (const section of FST06_SECTIONS) {
    row += 1; // fila "Sobre el ..." con 4 3 2 1
    for (const [key] of section.questions) {
      row += 1;
      rows[key] = row;
    }
  }
  return rows;
})();
const QUESTION_KEYS = FST06_SECTIONS.flatMap((s) => s.questions.map(([key]) => key));

/** Valida las respuestas (todas de 1 a 4) y calcula la satisfacción en %. */
function scoreSurvey(answers = {}) {
  const normalized = {};
  for (const key of QUESTION_KEYS) {
    const value = Number(answers?.[key]);
    if (!Number.isInteger(value) || value < 1 || value > 4) return { ok: false, missing: key };
    normalized[key] = value;
  }
  const total = QUESTION_KEYS.reduce((sum, key) => sum + normalized[key], 0);
  const max = QUESTION_KEYS.length * 4;
  return {
    ok: true,
    answers: normalized,
    total,
    max,
    average: Math.round((total / QUESTION_KEYS.length) * 100) / 100,
    percent: Math.round((total / max) * 10000) / 100,
  };
}

const cellText = (cell) =>
  (cell?.content || []).flatMap((b) => b.paragraph?.elements || []).map((e) => e.textRun?.content || "").join("");
const cellIndex = (cell) => cell?.content?.[0]?.paragraph?.elements?.[0]?.startIndex ?? cell?.content?.[0]?.startIndex;

function locate(document) {
  const tables = (document.body?.content || []).filter((el) => el.table).map((el) => el.table);
  const first = (t) => cellText(t.tableRows?.[0]?.tableCells?.[0]).trim();
  const header = tables.find((t) => first(t) === "Cliente");
  const criteria = tables.find((t) => first(t).startsWith("CRITERIOS DE EVALUACI"));
  const blank = (document.body?.content || []).find((el) => /^_{10,}\s*$/.test(cellText({ content: [el] })));
  if (!header || !criteria) throw new Error("La plantilla F.ST-06 no tiene la estructura esperada");
  return { header, criteria, blank };
}

function buildEdits({ header, criteria, blank }, data) {
  const edits = [];
  const insert = (cell, text) => {
    if (text) edits.push({ start: cellIndex(cell), end: cellIndex(cell), text });
  };
  [data.clientName, data.participantName, data.equipmentName, data.serial, data.responsibleName].forEach((value, row) =>
    insert(header.tableRows[row]?.tableCells?.[1], String(value || "").trim()));
  for (const key of QUESTION_KEYS) {
    const column = 5 - data.answers[key]; // 4→col 1, 1→col 4
    insert(criteria.tableRows[QUESTION_ROWS[key]]?.tableCells?.[column], "X");
  }
  const observations = String(data.observations || "").trim();
  if (blank && observations) {
    const el = blank.paragraph.elements[0];
    const text = cellText({ content: [blank] }).replace(/\n$/, "");
    edits.push({ start: el.startIndex, end: el.startIndex + text.length, text: observations });
  }
  return edits;
}

const toRequests = (edits) =>
  edits
    .sort((a, b) => b.start - a.start)
    .flatMap(({ start, end, text }) => [
      ...(end > start ? [{ deleteContentRange: { range: { startIndex: start, endIndex: end } } }] : []),
      { insertText: { location: { index: start }, text } },
    ]);

/** Genera el PDF del F.ST-06 de un participante desde la plantilla oficial. */
async function renderFst06FromTemplate(data) {
  const doc = await copyTemplate(TEMPLATE_ID(), `F.ST-06 temporal - ${data.participantName || "Participante"}`, null);
  try {
    const { data: document } = await docs.documents.get({ documentId: doc.id });
    const requests = toRequests(buildEdits(locate(document), data));
    if (requests.length) await docs.documents.batchUpdate({ documentId: doc.id, requestBody: { requests } });
    return await exportPdfBuffer(doc.id);
  } finally {
    await drive.files.delete({ fileId: doc.id, supportsAllDrives: true }).catch((err) =>
      logger.warn({ err: err.message, docId: doc.id }, "[F.ST-06] No se pudo borrar el Google Doc temporal"));
  }
}

module.exports = {
  FST06_SECTIONS,
  QUESTION_KEYS,
  QUESTION_ROWS,
  SCALE,
  TEMPLATE_VERSION,
  scoreSurvey,
  buildEdits,
  locate,
  renderFst06FromTemplate,
};
