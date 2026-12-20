/**
 * src/modules/servicio/desinfeccion.service.js
 * F.ST-02 · Desinfección de instrumentos y partes (V05).
 *
 * El registro se completa solo con el documento firmado: la firma del responsable es
 * obligatoria y queda insertada sobre la línea de firma del documento. El documento sale
 * de la plantilla de Google Docs; si Google no responde se usa un PDF de respaldo con los
 * mismos datos, firma y fotos, para que el registro nunca quede sin documento firmado.
 */
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const logger = require("../../config/logger");
const { ensureFolder, uploadBase64File } = require("../../utils/drive");
const { renderFst02FromTemplate, CHECK_KEYS, STEP_COLUMNS, toBuffer } = require("./fst02Template.service");

const TEMPLATE_VERSION = "V05";
const MAX_IMAGES = 6;

const STEP_TEXT = {
  1: "Colóquese una bata de laboratorio, gafas de seguridad y guantes",
  2: "Separe los componentes ópticos, electrónicos o sensibles (sin cloro)",
  3: "Elimine el polvo, salpicaduras o residuos secos",
  4: "Enjuague los ductos hidráulicos antes de desensamblar",
  5: "Remueva los componentes cortopunzantes",
  6: "Limpie con paño humedecido en hipoclorito al 5%",
  7: "Elimine el cloro con paño húmedo y seque",
  8: "Verifique que las piezas estén completamente secas",
  9: "Traslade el instrumento al área de revisión y reparación",
  10: "Verifique conexiones y tarjetas eléctricas y electrónicas",
  11: "Diligencie el formato de desinfección",
  12: "Adjunte el certificado a los documentos del instrumento",
};
const COLUMN_LABEL = { general: "General", electricas: "Eléctricas/ópticas", otras: "Otras partes" };

/** Normaliza el cuerpo de la petición (nombres nuevos; acepta los del formulario V04 para la firma/evidencia). */
function normalizeInput(body = {}) {
  const checks = {};
  CHECK_KEYS.forEach((key) => { checks[key] = Boolean(body.checks?.[key]); });
  const evidence = Array.isArray(body.evidencias) ? body.evidencias : Array.isArray(body.adjunto_evidencia) ? body.adjunto_evidencia : [];
  return {
    fecha: body.fecha || new Date().toISOString().slice(0, 10),
    equipo: String(body.equipo || "").trim(),
    parte: String(body.parte ?? body.parte_repuesto ?? "").trim(),
    serie: String(body.serie || "").trim(),
    responsable: String(body.responsable || "").trim(),
    cargo_responsable: String(body.cargo_responsable || "").trim(),
    empresa: String(body.empresa || "").trim(),
    checks,
    signature: toBuffer(body.firma || body.firma_ing_SC),
    images: evidence.slice(0, MAX_IMAGES).map((img, i) => ({
      buffer: toBuffer(img?.data),
      mimeType: img?.type || "image/jpeg",
      name: img?.name || `evidencia_${i + 1}.jpg`,
      description: String(img?.description || img?.descripcion || "").trim(),
    })).filter((img) => img.buffer),
  };
}

/** Errores de validación en español; vacío si el registro está completo. */
function validate(data) {
  const errors = [];
  if (!data.equipo) errors.push("el equipo");
  if (!data.serie) errors.push("la serie");
  if (!data.responsable) errors.push("el responsable");
  if (!data.cargo_responsable) errors.push("el cargo del responsable");
  if (!data.empresa) errors.push("la empresa");
  // Cada paso necesita al menos una columna marcada (no todas aplican a cada equipo).
  const missingSteps = Object.keys(STEP_COLUMNS).filter((step) =>
    !CHECK_KEYS.some((key) => (key === `paso_${step}` || key.startsWith(`paso_${step}_`)) && data.checks[key]));
  if (missingSteps.length) errors.push(`marcar los pasos ${missingSteps.join(", ")}`);
  if (!data.images.length) errors.push("al menos una foto de evidencia");
  if (!data.signature || data.signature.length < 200) errors.push("la firma del responsable");
  return errors;
}

/** PDF de respaldo (sin Google): mismos datos, casillas, firma y fotos. */
async function renderFallbackPdf(data) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595, 842]);
  let y = 800;
  const line = (text, { size = 10, f = font, x = 50 } = {}) => {
    if (y < 70) { page = pdf.addPage([595, 842]); y = 800; }
    page.drawText(String(text).replace(/[^\x20-\xFF]/g, ""), { x, y, size, font: f, color: rgb(0.1, 0.1, 0.1) });
    y -= size + 6;
  };
  const embed = async (buffer) => {
    try { return await pdf.embedPng(buffer); } catch { return pdf.embedJpg(buffer); }
  };

  line("F.ST-02 Desinfección de instrumentos y partes (V05)", { size: 14, f: bold });
  y -= 6;
  [["Fecha", data.fecha], ["Equipo", data.equipo], ["Parte o repuesto", data.parte || "-"], ["Serie", data.serie], ["Responsable", data.responsable]]
    .forEach(([k, v]) => line(`${k}: ${v}`));
  y -= 6;
  Object.entries(STEP_COLUMNS).forEach(([step, cols]) => {
    const marks = cols.map((col) => {
      const key = col ? `paso_${step}_${col.toLowerCase()}` : `paso_${step}`;
      const label = step === "1" ? "General" : col ? COLUMN_LABEL[col.toLowerCase()] : "Eléctricas/ópticas";
      return `${label} [${data.checks[key] ? "X" : " "}]`;
    }).join("   ");
    line(`Paso ${step}: ${STEP_TEXT[step]}`, { f: bold });
    line(marks, { x: 70 });
  });
  y -= 8;
  line("Con la presente certifico que he completado los pasos de desinfección para el instrumento en mención.");
  line("El instrumento se encuentra libre de fluidos corporales y material contaminante.");
  y -= 10;
  const sig = await embed(data.signature);
  const sigH = 55;
  const sigW = (sig.width / sig.height) * sigH;
  page.drawImage(sig, { x: 50, y: y - sigH, width: Math.min(sigW, 220), height: sigH });
  y -= sigH + 6;
  line("_____________________________");
  line(data.responsable, { f: bold });
  line(data.cargo_responsable);
  line(data.empresa);

  if (data.images.length) {
    page = pdf.addPage([595, 842]);
    y = 800;
    line("Anexos - Evidencia fotográfica", { size: 13, f: bold });
    for (const img of data.images) {
      const image = await embed(img.buffer).catch(() => null);
      if (!image) continue;
      const w = 240;
      const h = (image.height / image.width) * w;
      if (y - h < 60) { page = pdf.addPage([595, 842]); y = 800; }
      page.drawImage(image, { x: 50, y: y - h, width: w, height: h });
      page.drawText(String(img.description || "").replace(/[^\x20-\xFF]/g, "").slice(0, 60), { x: 310, y: y - 14, size: 10, font });
      y -= h + 18;
    }
  }
  return Buffer.from(await pdf.save());
}

async function createRecordFolder(data, user) {
  const root = process.env.DRIVE_ROOT_FOLDER_ID;
  if (!root) throw Object.assign(new Error("DRIVE_ROOT_FOLDER_ID no configurado"), { status: 500 });
  const serviceFolder = await ensureFolder("Servicio Tecnico", root);
  const disinfectionFolder = await ensureFolder("Desinfeccion", serviceFolder.id);
  const date = String(data.fecha).slice(0, 10);
  const who = String(user?.fullname || user?.name || user?.email || data.responsable).replace(/[^a-zA-Z0-9\s\-_]/g, "").slice(0, 30);
  return ensureFolder(`${data.equipo}-${date}-${who}`.slice(0, 120), disinfectionFolder.id);
}

// ------------------------------------------------------------
// Controller
// ------------------------------------------------------------
const generatePDF = async (req, res) => {
  const data = normalizeInput(req.body);
  const errors = validate(data);
  if (errors.length) {
    return res.status(400).json({ ok: false, code: "FST02_INCOMPLETE", message: `Para completar el F.ST-02 falta: ${errors.join(", ")}.` });
  }

  try {
    const folder = await createRecordFolder(data, req.userInfo || req.user);
    const date = String(data.fecha).slice(0, 10);
    const fileName = `F.ST-02_Desinfeccion_${data.equipo}_${data.serie}_${date}.pdf`.replace(/[\\/:*?"<>|]/g, "-");

    let pdfBuffer;
    let templateMode = "google_docs";
    let photoCount = 0;
    try {
      const rendered = await renderFst02FromTemplate({ data, signature: data.signature, images: data.images, folderId: folder.id });
      pdfBuffer = rendered.pdf;
      photoCount = rendered.photoFiles.length;
    } catch (err) {
      logger.warn({ err: err.message }, "[F.ST-02] Plantilla de Google no disponible; se usa el PDF de respaldo");
      templateMode = "fallback_pdf";
      pdfBuffer = await renderFallbackPdf(data);
      // En el respaldo, firma y fotos se guardan aparte en la carpeta del registro.
      await uploadBase64File(`firma_${data.responsable}_${date}.png`, data.signature.toString("base64"), "image/png", folder.id).catch(() => null);
      for (const img of data.images) {
        const saved = await uploadBase64File(img.name, img.buffer.toString("base64"), img.mimeType, folder.id).catch(() => null);
        if (saved) photoCount += 1;
      }
    }

    if (!pdfBuffer?.length) throw new Error("El PDF generado está vacío");
    const pdfFile = await uploadBase64File(fileName, pdfBuffer.toString("base64"), "application/pdf", folder.id);

    return res.json({
      ok: true,
      signed: true,
      message: "F.ST-02 firmado y guardado",
      driveFolderId: folder.id,
      pdfId: pdfFile?.id || null,
      pdfLink: pdfFile?.webViewLink || null,
      imageCount: photoCount,
      template_version: TEMPLATE_VERSION,
      template_mode: templateMode,
    });
  } catch (err) {
    logger.error({ err }, "[F.ST-02] Error generando el documento de desinfección");
    return res.status(err.status || 500).json({ ok: false, message: err.message || "Error generando el F.ST-02" });
  }
};

module.exports = { generatePDF, normalizeInput, validate, renderFallbackPdf };
