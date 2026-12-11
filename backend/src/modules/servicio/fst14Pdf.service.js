const PDFDocument = require("pdfkit");
const logger = require("../../config/logger");
const { copyTemplate, replaceTags, exportPdfBuffer, deleteFile, uploadBase64File } = require("../../utils/drive");
const { publishFile, insertImagesAtTags } = require("../../utils/docsInlineImages");

const DEFAULT_TEMPLATE_ID = "1NBZifQaflHWPOSGvdp5wlZSWaG-FKkvwhMK80XVRXF0";
const FST14_TEMPLATE_TAGS = [
  "Cliente", "NumeroOrden", "Equipo", "Serie", "FechaInstalacion", "Responsable", "Antecedentes",
  "Equipo_1", "Serie_1", "Equipo_2", "Serie_2", "Equipo_3", "Serie_3", "Equipo_4", "Serie_4", "Equipo_5", "Serie_5",
  "EsNuevo", "EsCU",
  "Indicador_Cumple", "Indicador_NoCumple", "Indicador_NoAplica",
  "Embalaje_Cumple", "Embalaje_NoCumple", "Embalaje_NoAplica",
  "AccionesRealizadas", "Imagen_RecepcionEquipos", "Imagen_EquipoCondiciones", "Imagen_EquiposInstalados",
  "Item_Doc_1", "Nombre_Doc_1", "Obs_Doc_1", "Conclusiones", "Anexos", "NombreTecnico", "FechaElaboracion",
];

const toDateLabel = (value) => {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${date.getUTCFullYear()}`;
};

const text = (value) => String(value ?? "").trim();

const evidenceLink = (value) => {
  if (typeof value === "string") return text(value);
  if (!value || typeof value !== "object") return "";
  const fileId = text(value.file_id || value.id);
  return text(value.link || value.url) || (fileId ? `https://drive.google.com/open?id=${fileId}` : "");
};

// Fotos de la fase 2: etiqueta de la plantilla ↔ campos de installation_completion.
const PHOTO_SLOTS = [
  { tag: "<<Imagen_RecepcionEquipos>>", key: "reception_photo" },
  { tag: "<<Imagen_EquipoCondiciones>>", key: "equipment_condition_photo" },
  { tag: "<<Imagen_EquiposInstalados>>", key: "installed_equipment_photo" },
];

/** Fotos con archivo en Drive: se insertan como imagen (no como texto ni "X"). */
const photosToInsert = (completion = {}) =>
  PHOTO_SLOTS
    .map((slot) => ({ ...slot, fileId: text(completion[`${slot.key}_file_id`]), link: evidenceLink(completion[`${slot.key}_link`]) }))
    .filter((slot) => slot.fileId);

/**
 * Sube las fotos que llegan del formulario ({ data, name, type } en base64) a la carpeta
 * del F.ST-14 y devuelve los campos *_file_id / *_link para installation_completion.
 */
const uploadFst14Photos = async (payload = {}, folderId = null) => {
  const fields = {};
  for (const { key } of PHOTO_SLOTS) {
    const photo = payload?.[key];
    if (!photo?.data) continue;
    const base64 = String(photo.data).includes(",") ? String(photo.data).split(",")[1] : String(photo.data);
    const stored = await uploadBase64File(photo.name || `${key}.jpg`, base64, photo.type || "image/jpeg", folderId);
    fields[`${key}_file_id`] = stored?.id || null;
    fields[`${key}_link`] = stored?.webViewLink || (stored?.id ? `https://drive.google.com/file/d/${stored.id}/view` : null);
  }
  return fields;
};

const normalizeEquipment = (equipment = []) => (Array.isArray(equipment) ? equipment : [])
  .map((item) => ({
    name: text(item?.equipment_name || item?.name || item?.label || item?.sku),
    serial: text(item?.serial || item?.serial_number),
  }))
  .filter((item) => item.name || item.serial);

const checkboxValues = (status) => {
  const normalized = text(status).toUpperCase();
  return {
    cumple: normalized === "OK" ? "X" : "",
    noCumple: normalized === "ISSUE" ? "X" : "",
    noAplica: normalized === "NA" ? "X" : "",
  };
};

const combinedIndicatorStatus = (checklist = {}) => {
  const values = [checklist?.tilt_indicator, checklist?.handling_indicator]
    .map((value) => text(value).toUpperCase())
    .filter(Boolean);
  if (values.includes("ISSUE")) return "ISSUE";
  if (values.every((value) => value === "NA")) return "NA";
  return values.includes("OK") ? "OK" : "";
};

const buildAntecedents = ({ guideReference, proformaReference, logisticsChainNotes }) => {
  const entries = [
    guideReference ? `Guía de remisión: ${text(guideReference)}.` : "",
    proformaReference ? `Proforma: ${text(proformaReference)}.` : "",
    text(logisticsChainNotes),
  ].filter(Boolean);
  return entries.join("\n");
};

const buildFst14Replacements = ({
  clientName,
  orderReference,
  equipmentName,
  equipment = [],
  serialNumber,
  inspectionDate,
  responsibleName,
  guideReference,
  proformaReference,
  logisticsChainNotes,
  checklist = {},
  isCu = false,
  installationCompletion = null,
  installation_completion = null,
}) => {
  const replacements = Object.fromEntries(FST14_TEMPLATE_TAGS.map((tag) => [`<<${tag}>>`, ""]));
  const items = normalizeEquipment(equipment).slice(0, 5);
  const itemNames = items.map((item) => item.name).filter(Boolean);
  const itemSerials = items.map((item) => item.serial).filter(Boolean);
  const indicator = checkboxValues(combinedIndicatorStatus(checklist));
  const packaging = checkboxValues(checklist?.packaging_integrity);
  const completion = installationCompletion || installation_completion || {};
  const hasInstallationCompletion = text(completion.status).toLowerCase() === "completed";

  replacements["<<Cliente>>"] = text(clientName);
  replacements["<<NumeroOrden>>"] = text(orderReference);
  replacements["<<Equipo>>"] = text(equipmentName) || itemNames.join(", ");
  replacements["<<Serie>>"] = text(serialNumber) || itemSerials.join(", ");
  replacements["<<FechaInstalacion>>"] = toDateLabel(inspectionDate);
  replacements["<<Responsable>>"] = text(responsibleName);
  replacements["<<Antecedentes>>"] = buildAntecedents({ guideReference, proformaReference, logisticsChainNotes });
  replacements["<<EsNuevo>>"] = isCu ? "" : "X";
  replacements["<<EsCU>>"] = isCu ? "X" : "";
  replacements["<<Indicador_Cumple>>"] = indicator.cumple;
  replacements["<<Indicador_NoCumple>>"] = indicator.noCumple;
  replacements["<<Indicador_NoAplica>>"] = indicator.noAplica;
  replacements["<<Embalaje_Cumple>>"] = packaging.cumple;
  replacements["<<Embalaje_NoCumple>>"] = packaging.noCumple;
  replacements["<<Embalaje_NoAplica>>"] = packaging.noAplica;
  if (hasInstallationCompletion) {
    replacements["<<AccionesRealizadas>>"] = text(completion.actions_performed);
    replacements["<<Imagen_RecepcionEquipos>>"] = evidenceLink(completion.reception_photo_link);
    replacements["<<Imagen_EquipoCondiciones>>"] = evidenceLink(
      completion.equipment_condition_photo_link,
    );
    replacements["<<Imagen_EquiposInstalados>>"] = evidenceLink(
      completion.installed_equipment_photo_link,
    );
    // Las fotos con archivo conservan su etiqueta: generateFst14PdfBuffer las inserta como imagen.
    photosToInsert(completion).forEach(({ tag }) => { delete replacements[tag]; });
    replacements["<<Item_Doc_1>>"] = text(completion.verification_document_item);
    replacements["<<Nombre_Doc_1>>"] = text(completion.verification_document_name);
    replacements["<<Obs_Doc_1>>"] = text(completion.verification_document_observations);
    replacements["<<Conclusiones>>"] = text(completion.conclusions);
    replacements["<<Anexos>>"] = text(completion.annexes);
    replacements["<<NombreTecnico>>"] = text(completion.completed_by_name) || text(responsibleName);
    replacements["<<FechaElaboracion>>"] = toDateLabel(completion.completed_at || new Date());
  }

  items.forEach((item, index) => {
    replacements[`<<Equipo_${index + 1}>>`] = item.name;
    replacements[`<<Serie_${index + 1}>>`] = item.serial;
  });
  return replacements;
};

const buildFst14FileName = ({ clientName, generatedAt = new Date() } = {}) => {
  const safeClient = text(clientName).replace(/[\\/:*?"<>|]+/g, "-").slice(0, 80) || "Cliente";
  return `F.ST-14 - ${safeClient} - ${generatedAt.toISOString().slice(0, 10)}.pdf`;
};

const generateFallbackPdfBuffer = async ({
  clientName,
  equipmentName,
  inspectionDate,
  responsibleName,
  installationCompletion = null,
  installation_completion = null,
}) => {
  const generatedAt = new Date();
  const completion = installationCompletion || installation_completion || {};
  const isFinal = text(completion.status).toLowerCase() === "completed";
  const buffer = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: "A4" });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.font("Helvetica-Bold").fontSize(13).text(
      isFinal ? "F.ST-14 - INSTALACIÓN Y CIERRE" : "F.ST-14 - RECEPCIÓN VISUAL PREINSTALACIÓN",
      { align: "center" },
    );
    doc.moveDown(0.6).font("Helvetica").fontSize(10);
    doc.text(`Fecha de registro: ${toDateLabel(inspectionDate) || "N/D"}`);
    doc.text(`Cliente: ${text(clientName) || "N/D"}`);
    doc.text(`Equipo: ${text(equipmentName) || "N/D"}`);
    if (isFinal) {
      doc.moveDown(0.6).font("Helvetica-Bold").text("Acciones realizadas");
      doc.font("Helvetica").text(text(completion.actions_performed) || "N/D");
      doc.moveDown(0.4).font("Helvetica-Bold").text("Evidencias");
      doc.font("Helvetica");
      doc.text(`Recepcion de equipos: ${evidenceLink(completion.reception_photo_link) || "N/D"}`);
      doc.text(`Condiciones del equipo: ${evidenceLink(completion.equipment_condition_photo_link) || "N/D"}`);
      doc.text(`Equipos instalados: ${evidenceLink(completion.installed_equipment_photo_link) || "N/D"}`);
      doc.moveDown(0.4).font("Helvetica-Bold").text("Verificacion documental");
      doc.font("Helvetica").text([
        text(completion.verification_document_item),
        text(completion.verification_document_name),
        text(completion.verification_document_observations),
      ].filter(Boolean).join(" - ") || "N/D");
      doc.moveDown(0.4).font("Helvetica-Bold").text("Conclusiones");
      doc.font("Helvetica").text(text(completion.conclusions) || "N/D");
      if (text(completion.annexes)) {
        doc.moveDown(0.4).font("Helvetica-Bold").text("Anexos");
        doc.font("Helvetica").text(text(completion.annexes));
      }
    }
    doc.text(`Técnico responsable: ${text(responsibleName) || "N/D"}`);
    doc.end();
  });
  return { buffer, generatedAt: generatedAt.toISOString(), templateMode: "pdfkit_fallback" };
};

/** Inserta las fotos de la fase 2; si algo falla deja el enlace como texto en su celda. */
const insertCompletionPhotos = async (documentId, completion = {}) => {
  if (text(completion.status).toLowerCase() !== "completed") return;
  const photos = photosToInsert(completion);
  if (!photos.length) return;
  const published = [];
  try {
    for (const photo of photos) published.push({ ...photo, ...(await publishFile(photo.fileId)) });
    await insertImagesAtTags(documentId, published.map((p) => ({ tag: p.tag, uri: p.uri, widthPt: 200 })));
  } catch (error) {
    logger.warn({ err: error.message }, "[F.ST-14] No se pudieron insertar las fotos; se dejan los enlaces");
    await replaceTags(documentId, Object.fromEntries(photos.map((p) => [p.tag, p.link]))).catch(() => null);
  } finally {
    await Promise.all(published.map((p) => p.revoke()));
  }
};

const generateFst14PdfBuffer = async (data = {}) => {
  const generatedAt = new Date();
  let document;
  try {
    document = await copyTemplate(
      process.env.DOC_TEMPLATE_FST14 || DEFAULT_TEMPLATE_ID,
      `F.ST-14 temporal - ${text(data.clientName) || "Cliente"}`,
      null,
    );
    await replaceTags(document.id, buildFst14Replacements(data));
    await insertCompletionPhotos(document.id, data.installationCompletion || data.installation_completion || {});
    const buffer = await exportPdfBuffer(document.id);
    return { buffer, generatedAt: generatedAt.toISOString(), templateMode: "google_docs_template" };
  } catch (error) {
    logger.warn({ err: error.message }, "[F.ST-14] No se pudo usar la plantilla oficial; se genera PDF de respaldo");
    return generateFallbackPdfBuffer(data);
  } finally {
    if (document?.id) {
      await deleteFile(document.id).catch((error) =>
        logger.warn({ err: error.message, documentId: document.id }, "[F.ST-14] No se pudo eliminar el documento temporal"),
      );
    }
  }
};

module.exports = { buildFst14FileName, buildFst14Replacements, generateFst14PdfBuffer, uploadFst14Photos, PHOTO_SLOTS };
