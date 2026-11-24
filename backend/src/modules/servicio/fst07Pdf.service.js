const PDFDocument = require("pdfkit");
const {
  FST07_CHECKLIST_ITEMS,
  SITE_INSPECTION_RESULT,
  normalizeDateOnlyInput,
  normalizeChecklistAnswer,
  createSiteInspectionError,
} = require("./siteInspectionRules.service");

const formatDateEsLabel = (value) => {
  const normalized = normalizeDateOnlyInput(value);
  if (!normalized) return "N/D";
  const [yyyy, mm, dd] = normalized.split("-");
  return `${dd}/${mm}/${yyyy}`;
};

const sanitizeFileToken = (value, fallback = "Cliente") => {
  const cleaned = String(value || "")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .slice(0, 80);
  return cleaned || fallback;
};

const buildChecklistRows = (checklist = {}) =>
  FST07_CHECKLIST_ITEMS.map((item) => ({
    section_label: item.section_label,
    label: item.label,
    answer: normalizeChecklistAnswer(checklist?.[item.key]) || "N/D",
  }));

// Respaldo: PDF armado con pdfkit si la plantilla de Google Docs no esta disponible.
const generateFst07PdfkitBuffer = async ({
  clientName,
  equipmentName,
  scheduledDate,
  responsibleName,
  result,
  checklist,
  observations,
  recommendations,
  followUpDate,
  isReinspection = false,
  clientSignerName = null,
}) => {
  const now = new Date();
  const checklistRows = buildChecklistRows(checklist);
  const normalizedResult = String(result || "").trim().toLowerCase();
  const resultLabel =
    normalizedResult === SITE_INSPECTION_RESULT.COMPLIANT
      ? "AREA LISTA PARA INSTALACION: SI"
      : "AREA LISTA PARA INSTALACION: NO (REQUIERE REINSPECCION)";
  const subtitle = isReinspection
    ? "F.ST-07 - INSPECCION DE AMBIENTE (REINSPECCION)"
    : "F.ST-07 - INSPECCION DE AMBIENTE";

  const pdfBuffer = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: "A4" });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(chunks)));

    doc.fontSize(13).font("Times-Bold").text(subtitle, { align: "center" });
    doc.moveDown(0.6);
    doc.fontSize(10).font("Times-Roman");
    doc.text(`Fecha de inspección: ${formatDateEsLabel(scheduledDate)}`);
    doc.text(`Cliente: ${String(clientName || "Cliente").trim() || "Cliente"}`);
    doc.text(`Equipo: ${String(equipmentName || "Equipo no especificado").trim() || "Equipo no especificado"}`);
    doc.text(`Responsable técnico: ${String(responsibleName || "N/D").trim() || "N/D"}`);
    doc.text(`Representante cliente: ${String(clientSignerName || "N/D").trim() || "N/D"}`);
    doc.moveDown(0.6);
    doc.font("Times-Bold").text("Checklist de inspección");
    doc.moveDown(0.3);
    doc.font("Times-Roman");

    let currentSection = "";
    checklistRows.forEach((row, index) => {
      if (row.section_label !== currentSection) {
        currentSection = row.section_label;
        doc.moveDown(0.25);
        doc.font("Times-Bold").text(currentSection);
        doc.font("Times-Roman");
      }
      doc.text(`${index + 1}. ${row.label}`, { continued: true });
      doc.font("Times-Bold").text(`  [${row.answer}]`);
      doc.font("Times-Roman");
    });

    doc.moveDown(0.6);
    doc.font("Times-Bold").text("Observaciones y recomendaciones");
    doc.font("Times-Roman").text(observations || "Sin observaciones");
    doc.moveDown(0.2);
    doc.text(recommendations || "Sin recomendaciones");
    doc.moveDown(0.6);
    doc.font("Times-Bold").text("Resultado de inspección");
    doc.font("Times-Roman").text(resultLabel);

    if (normalizedResult !== SITE_INSPECTION_RESULT.COMPLIANT) {
      doc.text(`Fecha propuesta para reinspección: ${formatDateEsLabel(followUpDate)}`);
    }

    doc.moveDown(0.6);
    doc.text("Firma Famproject: ________________________________");
    doc.text("Firma Cliente: __________________________________");
    doc.text("Sello Cliente: __________________________________");
    doc.moveDown(0.2);
    doc.fontSize(8).fillColor("#475569").text(`Generado por SPI el ${now.toISOString()}`);
    doc.end();
  });

  return {
    buffer: pdfBuffer,
    generatedAt: now.toISOString(),
  };
};

const buildFst07FileName = ({ clientName, generatedAt = new Date().toISOString() } = {}) => {
  const safeClient = sanitizeFileToken(clientName, "Cliente");
  const datePart = String(generatedAt || new Date().toISOString()).slice(0, 10);
  return `F.ST-07 - ${safeClient} - ${datePart}.pdf`;
};

// F.ST-07 oficial (plantilla V04 de Google Docs); si Drive/Docs falla, cae al PDF de respaldo.
const generateFst07PdfBuffer = async (args = {}) => {
  const generatedAt = new Date().toISOString();
  try {
    const { renderFst07FromTemplate } = require("./fst07Template.service");
    const buffer = await renderFst07FromTemplate(args);
    return { buffer, generatedAt, source: "template" };
  } catch (error) {
    require("../../config/logger").warn({ error: error.message }, "[F.ST-07] Plantilla no disponible, se usa el PDF de respaldo");
    return { ...(await generateFst07PdfkitBuffer(args)), source: "fallback" };
  }
};

const SIGNED_FST07_EXT = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

// Documento F.ST-07 a guardar: el firmado que sube el usuario (signedFile de multer) o el generado por el sistema.
const resolveFst07Report = async ({ signedFile, ...pdfArgs } = {}) => {
  if (signedFile?.buffer?.length) {
    const ext = SIGNED_FST07_EXT[signedFile.mimetype];
    if (!ext) {
      throw createSiteInspectionError("El documento firmado debe ser PDF, JPG o PNG", {
        status: 400,
        code: "SITE_INSPECTION_SIGNED_FILE_INVALID",
      });
    }
    const generatedAt = new Date().toISOString();
    const fileName = buildFst07FileName({ clientName: pdfArgs.clientName, generatedAt }).replace(/\.pdf$/, ` (firmado).${ext}`);
    return { buffer: signedFile.buffer, mimeType: signedFile.mimetype, fileName, generatedAt, signed: true };
  }
  const { buffer, generatedAt } = await generateFst07PdfBuffer(pdfArgs);
  return { buffer, mimeType: "application/pdf", fileName: buildFst07FileName({ clientName: pdfArgs.clientName, generatedAt }), generatedAt, signed: false };
};

module.exports = {
  resolveFst07Report,
  generateFst07PdfBuffer,
  buildFst07FileName,
  formatDateEsLabel,
};
