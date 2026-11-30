/**
 * F.ST-02 · Desinfección de instrumentos y partes (V05) desde la plantilla de Google Docs.
 * Copia la plantilla, reemplaza las etiquetas <<...>>, inserta la firma del responsable
 * sobre la línea de firma y las fotos en <<Imagen_n>>, exporta a PDF y borra la copia.
 */
const { docs, drive } = require("../../config/google");
const { copyTemplate, exportPdfBuffer } = require("../../utils/drive");
const { publishImage } = require("../../utils/docsInlineImages");
const logger = require("../../config/logger");

const DEFAULT_TEMPLATE_ID = "1BHqjRqYjSbKWdya1-IdhYStN--DLgTQv";
const TEMPLATE_ID = () => process.env.DOC_TEMPLATE_FST02 || DEFAULT_TEMPLATE_ID;
const MAX_IMAGES = 6;
const SIGNATURE_LINE = "_____";

// Casillas de la plantilla: paso → columnas que tiene ese paso en el documento.
const STEP_COLUMNS = {
  1: ["Electricas"],
  2: ["Electricas"],
  3: ["Electricas", "Otras"],
  4: ["General", "Otras"],
  5: ["General", "Otras"],
  6: ["General", "Otras"],
  7: ["General", "Otras"],
  8: ["General", "Electricas", "Otras"],
  9: ["General", "Electricas", "Otras"],
  10: [null],
  11: ["General", "Electricas", "Otras"],
  12: ["General", "Electricas", "Otras"],
};

/** Lista de claves de casilla que espera el formulario: "paso_3_otras", "paso_10"... */
const CHECK_KEYS = Object.entries(STEP_COLUMNS).flatMap(([step, cols]) =>
  cols.map((col) => (col ? `paso_${step}_${col.toLowerCase()}` : `paso_${step}`)));

const tagForCheck = (key) => {
  const [, step, col] = key.match(/^paso_(\d+)(?:_(\w+))?$/) || [];
  return col ? `<<X_Paso_${step}_${col.charAt(0).toUpperCase()}${col.slice(1)}>>` : `<<X_Paso_${step}>>`;
};

const formatDate = (value) => {
  const raw = String(value || "").slice(0, 10);
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : raw;
};

const toBuffer = (data) => {
  if (!data) return null;
  if (Buffer.isBuffer(data)) return data;
  const base64 = String(data).replace(/^data:[^;]+;base64,/, "");
  const buffer = Buffer.from(base64, "base64");
  return buffer.length ? buffer : null;
};

/** Texto de cada etiqueta (incluye las casillas con "X" y vacía las fotos sin usar). */
function buildTextReplacements(data, images) {
  const checks = data.checks || {};
  const map = {
    "<<Fecha>>": formatDate(data.fecha),
    "<<Equipo>>": data.equipo || "",
    "<<Parte>>": data.parte || "",
    "<<Serie>>": data.serie || "",
    "<<Responsable>>": data.responsable || "",
    "<<Cargo_Responsable>>": data.cargo_responsable || "",
    "<<Empresa>>": data.empresa || "",
  };
  CHECK_KEYS.forEach((key) => { map[tagForCheck(key)] = checks[key] ? "X" : ""; });
  // Las filas de fotos sin usar se eliminan después; aquí solo se llenan las usadas.
  images.forEach((img, i) => { map[`<<Descripcion_${i + 1}>>`] = img.description || ""; });
  return map;
}

/** Recorre todos los párrafos (también dentro de tablas) con su índice de inicio. */
function* walkParagraphs(content = []) {
  for (const el of content) {
    if (el.paragraph) yield el;
    if (el.table) {
      for (const row of el.table.tableRows || []) {
        for (const cell of row.tableCells || []) yield* walkParagraphs(cell.content);
      }
    }
  }
}

function findText(document, needle) {
  for (const p of walkParagraphs(document.body?.content)) {
    for (const run of p.paragraph.elements || []) {
      const text = run.textRun?.content || "";
      const pos = text.indexOf(needle);
      if (pos >= 0) return { start: run.startIndex + pos, end: run.startIndex + pos + needle.length, paragraphStart: p.startIndex };
    }
  }
  return null;
}

/** Párrafo vacío justo encima de la línea de firma (ahí va la imagen, sin agregar líneas). */
function findSignatureSlot(document) {
  const top = document.body?.content || [];
  const lineIdx = top.findIndex((el) => (el.paragraph?.elements || []).some((r) => (r.textRun?.content || "").includes(SIGNATURE_LINE)));
  if (lineIdx < 0) return null;
  const prev = top[lineIdx - 1];
  const prevText = (prev?.paragraph?.elements || []).map((r) => r.textRun?.content || "").join("");
  if (prev?.paragraph && !prevText.trim()) return { index: prev.startIndex, newLine: false };
  return { index: top[lineIdx].startIndex, newLine: true };
}

/** Tabla de anexos (la que contiene <<Imagen_1>>) con el índice de cada fila. */
function findAnnexTable(document) {
  for (const el of document.body?.content || []) {
    if (!el.table) continue;
    const text = JSON.stringify(el.table);
    if (text.includes("<<Imagen_1>>")) return { start: el.startIndex, rows: el.table.tableRows };
  }
  return null;
}

/**
 * @param {object} data  fecha, equipo, parte, serie, responsable, cargo_responsable, empresa, checks{}
 * @param {Buffer} signature  firma del responsable (PNG)
 * @param {Array<{buffer, mimeType, name, description}>} images  hasta 6 fotos
 * @param {string|null} folderId  carpeta de Drive donde quedan firma y fotos
 */
async function renderFst02FromTemplate({ data, signature, images = [], folderId = null }) {
  const photos = images.filter((img) => img?.buffer).slice(0, MAX_IMAGES);
  const doc = await copyTemplate(TEMPLATE_ID(), `F.ST-02 temporal - ${data.equipo || "Equipo"}`, null);
  const published = [];
  try {
    const textRequests = Object.entries(buildTextReplacements(data, photos)).map(([tag, value]) => ({
      replaceAllText: { containsText: { text: tag, matchCase: true }, replaceText: String(value) },
    }));
    await docs.documents.batchUpdate({ documentId: doc.id, requestBody: { requests: textRequests } });

    const { data: document } = await docs.documents.get({ documentId: doc.id });
    const ops = [];

    if (signature) {
      const slot = findSignatureSlot(document);
      if (!slot) throw new Error("La plantilla F.ST-02 no tiene la línea de firma");
      const img = await publishImage(`firma_${data.responsable || "responsable"}.png`, signature, "image/png", folderId);
      published.push(img);
      ops.push({
        index: slot.index,
        requests: [
          { insertInlineImage: { location: { index: slot.index }, uri: img.uri, objectSize: { height: { magnitude: 55, unit: "PT" } } } },
          ...(slot.newLine ? [{ insertText: { location: { index: slot.index + 1 }, text: "\n" } }] : []),
        ],
        file: img.file,
        kind: "signature",
      });
    }

    for (let i = 0; i < photos.length; i += 1) {
      const tag = findText(document, `<<Imagen_${i + 1}>>`);
      if (!tag) continue;
      const photo = photos[i];
      const img = await publishImage(photo.name || `evidencia_${i + 1}.jpg`, photo.buffer, photo.mimeType || "image/jpeg", folderId);
      published.push(img);
      ops.push({
        index: tag.start,
        requests: [
          { deleteContentRange: { range: { startIndex: tag.start, endIndex: tag.end } } },
          { insertInlineImage: { location: { index: tag.start }, uri: img.uri, objectSize: { width: { magnitude: 200, unit: "PT" } } } },
        ],
        file: img.file,
        kind: "photo",
      });
    }

    const annex = findAnnexTable(document);
    if (annex) {
      for (let row = photos.length + 1; row <= MAX_IMAGES && row < annex.rows.length; row += 1) {
        ops.push({
          index: annex.rows[row].startIndex,
          requests: [{ deleteTableRow: { tableCellLocation: { tableStartLocation: { index: annex.start }, rowIndex: row } } }],
          kind: "row",
        });
      }
    }

    // Párrafos vacíos antes del salto de página de los anexos: con la firma ya no caben y dejan una hoja en blanco.
    const top = document.body?.content || [];
    const breakIdx = top.findIndex((el) => (el.paragraph?.elements || []).some((r) => r.pageBreak));
    if (breakIdx > 0) {
      let first = breakIdx;
      const isEmpty = (el) => el?.paragraph && !(el.paragraph.elements || []).some((r) => (r.textRun?.content || "").trim() || r.inlineObjectElement);
      while (first - 1 >= 0 && isEmpty(top[first - 1])) first -= 1;
      if (first < breakIdx) {
        ops.push({
          index: top[first].startIndex,
          requests: [{ deleteContentRange: { range: { startIndex: top[first].startIndex, endIndex: top[breakIdx].startIndex } } }],
          kind: "spacing",
        });
      }
    }

    // De atrás hacia adelante: cada inserción no mueve los índices de las anteriores.
    const requests = ops.sort((a, b) => b.index - a.index).flatMap((op) => op.requests);
    if (requests.length) await docs.documents.batchUpdate({ documentId: doc.id, requestBody: { requests } });

    const pdf = await exportPdfBuffer(doc.id);
    return {
      pdf,
      signatureFile: ops.find((op) => op.kind === "signature")?.file || null,
      photoFiles: ops.filter((op) => op.kind === "photo").map((op) => op.file),
    };
  } finally {
    await Promise.all(published.map((img) => img.revoke()));
    await drive.files.delete({ fileId: doc.id, supportsAllDrives: true }).catch((err) =>
      logger.warn({ err: err.message, docId: doc.id }, "[F.ST-02] No se pudo borrar el Google Doc temporal"));
  }
}

module.exports = { renderFst02FromTemplate, CHECK_KEYS, STEP_COLUMNS, toBuffer, DEFAULT_TEMPLATE_ID };
