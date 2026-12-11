/**
 * Imágenes dentro de documentos de Google Docs.
 *
 * La API de Docs descarga la imagen desde una URL sin sesión, así que el archivo de Drive
 * se comparte como "cualquiera con el enlace" solo mientras se inserta y luego se retira
 * ese permiso (revoke). Las fotos y firmas nunca quedan públicas.
 */
const { docs, drive } = require("../config/google");
const logger = require("../config/logger");
const { uploadBase64File } = require("./drive");

/** Comparte un archivo existente durante la inserción. */
async function publishFile(fileId) {
  const { data: permission } = await drive.permissions.create({
    fileId,
    supportsAllDrives: true,
    requestBody: { role: "reader", type: "anyone" },
  });
  return {
    fileId,
    uri: `https://drive.google.com/uc?export=download&id=${fileId}`,
    revoke: () => drive.permissions
      .delete({ fileId, permissionId: permission.id, supportsAllDrives: true })
      .catch((err) => logger.warn({ err: err.message, fileId }, "[DOCS] No se pudo retirar el permiso público temporal")),
  };
}

/** Sube una imagen a Drive y la deja lista para insertar. */
async function publishImage(name, buffer, mimeType, folderId) {
  const file = await uploadBase64File(name, buffer.toString("base64"), mimeType, folderId);
  return { file, ...(await publishFile(file.id)) };
}

/** Recorre párrafos del cuerpo, también dentro de tablas. */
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

function findTag(document, tag) {
  for (const p of walkParagraphs(document.body?.content)) {
    for (const run of p.paragraph.elements || []) {
      const content = run.textRun?.content || "";
      const pos = content.indexOf(tag);
      if (pos >= 0) return { start: run.startIndex + pos, end: run.startIndex + pos + tag.length };
    }
  }
  return null;
}

/**
 * Reemplaza cada etiqueta por su imagen. entries: [{ tag: "<<Imagen_1>>", uri, widthPt }]
 * Devuelve las etiquetas que no se encontraron.
 */
async function insertImagesAtTags(documentId, entries = []) {
  if (!entries.length) return [];
  const { data: document } = await docs.documents.get({ documentId });
  const missing = [];
  const ops = [];
  entries.forEach(({ tag, uri, widthPt = 220 }) => {
    const range = findTag(document, tag);
    if (!range) return missing.push(tag);
    ops.push({
      index: range.start,
      requests: [
        { deleteContentRange: { range: { startIndex: range.start, endIndex: range.end } } },
        { insertInlineImage: { location: { index: range.start }, uri, objectSize: { width: { magnitude: widthPt, unit: "PT" } } } },
      ],
    });
  });
  // De atrás hacia adelante: cada cambio no mueve los índices de los anteriores.
  const requests = ops.sort((a, b) => b.index - a.index).flatMap((op) => op.requests);
  if (requests.length) await docs.documents.batchUpdate({ documentId, requestBody: { requests } });
  return missing;
}

module.exports = { publishFile, publishImage, insertImagesAtTags, walkParagraphs, findTag };
