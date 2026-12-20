/**
 * F.ST-08 · Evaluación del entrenamiento de equipos (V04) desde la plantilla oficial (.docx en Drive).
 * La plantilla trae el encabezado (Cliente, Participante, Equipo, Serie, Responsable, Fecha) y el
 * párrafo "1.- " bajo CUESTIONARIO: ahí se escriben las preguntas, respuestas y calificación.
 */
const { Readable } = require("stream");
const AdmZip = require("adm-zip");
const { docs, drive } = require("../../config/google");
const { exportPdfBuffer } = require("../../utils/drive");
const logger = require("../../config/logger");

const DEFAULT_TEMPLATE_ID = "1_EvXxgHyUhqG-h1CszVcOVpBk4imr_eQ";
const TEMPLATE_ID = () => process.env.DOC_TEMPLATE_FST08 || DEFAULT_TEMPLATE_ID;
const TEMPLATE_VERSION = "V04";

const LEVELS = { basico: "Básico", medio: "Medio", avanzado: "Avanzado" };
const GRADES = { correct: { label: "Correcta", value: 1 }, partial: { label: "Parcial", value: 0.5 }, incorrect: { label: "Incorrecta", value: 0 } };
const PASS_PERCENT = 80;

/** Calificación: cada pregunta Correcta=1, Parcial=0,5, Incorrecta=0 → % sobre el total. */
function scoreGrades(questions = [], grades = {}) {
  const normalized = {};
  for (const q of questions) {
    const grade = grades?.[q.id];
    if (!GRADES[grade]) return { ok: false, missing: q.id };
    normalized[q.id] = grade;
  }
  const points = questions.reduce((sum, q) => sum + GRADES[normalized[q.id]].value, 0);
  const percent = questions.length ? Math.round((points / questions.length) * 10000) / 100 : 0;
  return { ok: true, grades: normalized, points, max: questions.length, percent, passed: percent >= PASS_PERCENT };
}

/** Texto del cuestionario (reemplaza el "1.- " de la plantilla). */
function questionnaireText({ level, questions, answers = {}, grading = null }) {
  const blocks = questions.map((q, i) => {
    const lines = [`${i + 1}.- ${q.text}`, `Respuesta: ${String(answers[q.id] || "").trim() || "(sin respuesta)"}`];
    if (grading) lines.push(`Calificación: ${GRADES[grading.grades[q.id]]?.label || "—"}`);
    return lines.join("\n");
  });
  const footer = [`Nivel de la evaluación: ${LEVELS[level] || level}`];
  if (grading) {
    footer.push(`Calificación final: ${grading.percent} % (${grading.points}/${grading.max}) · ${grading.passed ? "APROBADO" : "NO APROBADO"} (mínimo ${PASS_PERCENT} %)`);
    if (grading.evaluator_name) footer.push(`Calificado por: ${grading.evaluator_name}`);
    if (grading.comments) footer.push(`Comentarios del evaluador: ${grading.comments}`);
  } else {
    footer.push("Calificación: pendiente de revisión del evaluador");
  }
  return `${blocks.join("\n\n")}\n\n${footer.join("\n")}`;
}

const elementsText = (el) => (el?.paragraph?.elements || []).map((e) => e.textRun?.content || "").join("");
const cellIndex = (cell) => cell?.content?.[0]?.paragraph?.elements?.[0]?.startIndex ?? cell?.content?.[0]?.startIndex;

function locate(document) {
  const content = document.body?.content || [];
  const header = content.find((el) => el.table && elementsText(el.table.tableRows?.[0]?.tableCells?.[0]?.content?.[0]).trim() === "Cliente")?.table;
  const first = content.find((el) => el.paragraph && /^1\.-\s*$/.test(elementsText(el).replace(/\n$/, "")));
  if (!header || !first) throw new Error("La plantilla F.ST-08 no tiene la estructura esperada");
  return { header, first };
}

function buildEdits({ header, first }, data) {
  const edits = [];
  [data.clientName, data.participantName, data.equipmentName, data.serial, data.responsibleName, data.dateLabel].forEach((value, row) => {
    const text = String(value || "").trim();
    const cell = header.tableRows[row]?.tableCells?.[1];
    if (text && cell) edits.push({ start: cellIndex(cell), end: cellIndex(cell), text });
  });
  const el = first.paragraph.elements[0];
  const length = elementsText(first).replace(/\n$/, "").length;
  edits.push({ start: el.startIndex, end: el.startIndex + length, text: questionnaireText(data) });
  return edits;
}

const toRequests = (edits) =>
  edits
    .sort((a, b) => b.start - a.start)
    .flatMap(({ start, end, text }) => [
      ...(end > start ? [{ deleteContentRange: { range: { startIndex: start, endIndex: end } } }] : []),
      { insertText: { location: { index: start }, text } },
    ]);

const escapeXml = (value) => String(value).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);

/** Párrafos que van dentro del recuadro "Calificación" (cuadro de texto: la API de Docs no lo edita). */
function gradeBoxXml(grading) {
  const lines = grading ? [[`${grading.percent} %`, 40], [grading.passed ? "APROBADO" : "NO APROBADO", 20]] : [["Pendiente", 24]];
  return lines.map(([text, size]) =>
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:cstheme="minorHAnsi"/><w:b/><w:sz w:val="${size}"/></w:rPr><w:t>${escapeXml(text)}</w:t></w:r></w:p>`).join("");
}

/** Copia la plantilla .docx con la nota escrita en el recuadro y la convierte a Google Doc. */
async function copyTemplateWithGrade(name, grading) {
  const { data } = await drive.files.get({ fileId: TEMPLATE_ID(), alt: "media", supportsAllDrives: true }, { responseType: "arraybuffer" });
  const zip = new AdmZip(Buffer.from(data));
  const xml = zip.readAsText("word/document.xml");
  zip.updateFile("word/document.xml", Buffer.from(xml.replace(/(Calificaci.n<\/w:t><\/w:r><\/w:p>)/g, `$1${gradeBoxXml(grading)}`), "utf8"));
  const { data: file } = await drive.files.create({
    requestBody: { name, mimeType: "application/vnd.google-apps.document" },
    media: { mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", body: Readable.from(zip.toBuffer()) },
    fields: "id",
    supportsAllDrives: true,
  });
  return file;
}

async function renderFst08FromTemplate(data) {
  const doc = await copyTemplateWithGrade(`F.ST-08 temporal - ${data.participantName || "Participante"}`, data.grading);
  try {
    const { data: document } = await docs.documents.get({ documentId: doc.id });
    await docs.documents.batchUpdate({ documentId: doc.id, requestBody: { requests: toRequests(buildEdits(locate(document), data)) } });
    return await exportPdfBuffer(doc.id);
  } finally {
    await drive.files.delete({ fileId: doc.id, supportsAllDrives: true }).catch((err) =>
      logger.warn({ err: err.message, docId: doc.id }, "[F.ST-08] No se pudo borrar el Google Doc temporal"));
  }
}

module.exports = { LEVELS, GRADES, PASS_PERCENT, TEMPLATE_VERSION, scoreGrades, questionnaireText, buildEdits, locate, renderFst08FromTemplate };
