/**
 * F.ST-04 · Coordinación de la fecha de entrenamiento (V04) desde la plantilla de Google Docs.
 * Copia la plantilla, reemplaza las etiquetas <<...>>, inserta la firma de Famproject en la
 * celda vacía sobre "Firma Famproject", exporta a PDF y borra la copia temporal.
 * El cliente firma a mano en su celda (Nombre: <<NombreCliente>>  Firma: ____).
 */
const { docs, drive } = require("../../config/google");
const { copyTemplate, exportPdfBuffer } = require("../../utils/drive");
const { publishImage, walkParagraphs } = require("../../utils/docsInlineImages");
const logger = require("../../config/logger");

const DEFAULT_TEMPLATE_ID = "1loExkwGDlLoylMlXZlMGqCOo5TiEDcBhpG9msBOm8GA";
const TEMPLATE_ID = () => process.env.DOC_TEMPLATE_FST04 || DEFAULT_TEMPLATE_ID;
const TEMPLATE_VERSION = "V04";

const formatDate = (value) => {
  const raw = String(value || "").slice(0, 10);
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : raw;
};
const text = (value) => String(value ?? "").trim();

/** La plantilla ya escribe "ORD-" delante del número: se quita si el usuario lo incluyó. */
const orderNumber = (value) => text(value).replace(/^ORD-?\s*/i, "");

/** Observaciones del formulario (Obs_1..Obs_4) o un texto único, una por línea. */
const observations = (data) => {
  const list = [data.Obs_1, data.Obs_2, data.Obs_3, data.Obs_4].map(text).filter(Boolean);
  return list.length ? list.join("\n") : text(data.Observaciones);
};

function buildFst04Replacements(data = {}) {
  return {
    "<<NumeroOrden>>": orderNumber(data.ORDNumero),
    "<<Cliente>>": text(data.ORDCliente),
    "<<Equipo>>": text(data.ORDEquipo),
    "<<Serie>>": text(data.ORDSerie),
    "<<Responsable>>": text(data.ORDResponsable),
    "<<FechaInicioEntrenamiento>>": formatDate(data.Fecha_Inicio),
    "<<FechaFinalizacionEntrenamiento>>": formatDate(data.Fecha_final),
    "<<DiasCapacitacion>>": text(data.Dias),
    "<<HorasDiariasCapacitacion>>": text(data.Horas),
    "<<ProfesionalesAEntrenar>>": text(data.Num_P),
    "<<Observaciones>>": observations(data),
    "<<NombreCliente>>": text(data.NombreCliente),
  };
}

const cellText = (cell) =>
  (cell?.content || []).flatMap((b) => b.paragraph?.elements || []).map((e) => e.textRun?.content || "").join("");

/** Celda donde va la firma de Famproject: la que está encima de "Firma Famproject". */
function findFamprojectSignatureCell(document) {
  for (const el of document.body?.content || []) {
    const rows = el.table?.tableRows || [];
    for (let r = 1; r < rows.length; r += 1) {
      const col = (rows[r].tableCells || []).findIndex((cell) => /Firma\s+Famproject/i.test(cellText(cell)));
      if (col >= 0) {
        const target = rows[r - 1].tableCells?.[col];
        const firstParagraph = [...walkParagraphs(target?.content)][0];
        return firstParagraph?.startIndex ?? null;
      }
    }
  }
  return null;
}

/**
 * @param {object} data       campos del formulario (ORDNumero, ORDCliente, ..., NombreCliente)
 * @param {Buffer} signature  firma de Famproject (PNG)
 * @param {string|null} folderId carpeta del registro (ahí queda la imagen de la firma)
 */
async function renderFst04FromTemplate({ data, signature = null, folderId = null }) {
  const doc = await copyTemplate(TEMPLATE_ID(), `F.ST-04 temporal - ${text(data.ORDCliente) || "Cliente"}`, null);
  let published = null;
  try {
    const requests = Object.entries(buildFst04Replacements(data)).map(([tag, value]) => ({
      replaceAllText: { containsText: { text: tag, matchCase: true }, replaceText: value },
    }));
    await docs.documents.batchUpdate({ documentId: doc.id, requestBody: { requests } });

    if (signature) {
      const { data: document } = await docs.documents.get({ documentId: doc.id });
      const index = findFamprojectSignatureCell(document);
      if (index == null) throw new Error("La plantilla F.ST-04 no tiene la celda de firma de Famproject");
      published = await publishImage(`firma_famproject_${orderNumber(data.ORDNumero) || "orden"}.png`, signature, "image/png", folderId);
      await docs.documents.batchUpdate({
        documentId: doc.id,
        requestBody: {
          requests: [{ insertInlineImage: { location: { index }, uri: published.uri, objectSize: { height: { magnitude: 55, unit: "PT" } } } }],
        },
      });
    }
    return await exportPdfBuffer(doc.id);
  } finally {
    if (published) await published.revoke();
    await drive.files.delete({ fileId: doc.id, supportsAllDrives: true }).catch((err) =>
      logger.warn({ err: err.message, docId: doc.id }, "[F.ST-04] No se pudo borrar el Google Doc temporal"));
  }
}

module.exports = { renderFst04FromTemplate, buildFst04Replacements, findFamprojectSignatureCell, TEMPLATE_VERSION, DEFAULT_TEMPLATE_ID };
