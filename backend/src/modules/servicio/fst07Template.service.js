// F.ST-07 · Inspección de Ambiente desde la plantilla oficial de Google Docs (V04).
// La plantilla no usa marcadores únicos: <<Fecha>> y <<Responsable>> se repiten con significados distintos
// y las casillas son "[   ]" sueltas, así que se llena por posición (tabla, fila, columna).
const { docs, drive } = require("../../config/google");
const { copyTemplate, exportPdfBuffer } = require("../../utils/drive");
const logger = require("../../config/logger");
const { normalizeChecklistAnswer, normalizeDateOnlyInput } = require("./siteInspectionRules.service");

const DEFAULT_TEMPLATE_ID = "1mZLTb6HmvJlE-YbSpz2b2QJoJEOuLkSbF_i5mtNNo-s";
const MAX_ROWS = 4;
const ANSWER_COLUMN = { SI: 1, NO: 2, "N/A": 3 };

// Fila de cada pregunta: [tabla, fila]. Las de agua están dentro de la tabla eléctrica (filas 8-11).
const CHECKLIST_POSITIONS = {
  area_min_space: ["area", 1],
  area_pressure_temperature: ["area", 2],
  area_humidity: ["area", 3],
  area_free_dust: ["area", 4],
  electrical_dedicated_outlets: ["electrical", 1],
  electrical_polarized_outlets: ["electrical", 2],
  electrical_breakers: ["electrical", 3],
  electrical_power_capacity: ["electrical", 4],
  electrical_ups: ["electrical", 5],
  electrical_grounding: ["electrical", 6],
  water_intake: ["electrical", 8],
  water_pressure: ["electrical", 9],
  water_drain: ["electrical", 10],
  water_quality: ["electrical", 11],
  remote_network_points: ["remote", 1],
  remote_internet: ["remote", 2],
};

const formatDate = (value) => {
  const normalized = normalizeDateOnlyInput(value);
  if (!normalized) return "";
  const [yyyy, mm, dd] = normalized.split("-");
  return `${dd}/${mm}/${yyyy}`;
};

// Texto libre o lista -> hasta 4 filas (si sobran, se juntan en la última).
const toRows = (value) => {
  const list = (Array.isArray(value) ? value : String(value || "").split(/\r?\n/))
    .map((item) => String(item || "").trim())
    .filter(Boolean);
  if (list.length <= MAX_ROWS) return list;
  return [...list.slice(0, MAX_ROWS - 1), list.slice(MAX_ROWS - 1).join("; ")];
};

const cellText = (cell) =>
  (cell.content || [])
    .flatMap((block) => block.paragraph?.elements || [])
    .map((el) => el.textRun?.content || "")
    .join("");

// Posición absoluta de `needle` dentro de la celda (los elementos de un párrafo son contiguos).
const findInCell = (cell, needle) => {
  for (const block of cell.content || []) {
    const elements = block.paragraph?.elements || [];
    if (!elements.length) continue;
    const text = elements.map((el) => el.textRun?.content || "").join("");
    const offset = text.indexOf(needle);
    if (offset >= 0) return { start: elements[0].startIndex + offset, end: elements[0].startIndex + offset + needle.length };
  }
  return null;
};

const cellInsertIndex = (cell) => cell.content?.[0]?.paragraph?.elements?.[0]?.startIndex ?? cell.content?.[0]?.startIndex;

// Ubica las tablas de la plantilla por su contenido, no por su posición.
function locateTables(document) {
  const tables = (document.body?.content || []).filter((el) => el.table).map((el) => el.table);
  const firstCell = (t, r = 0, c = 0) => cellText(t.tableRows?.[r]?.tableCells?.[c] || {}).trim();
  const found = {};
  const signatures = [];
  for (const table of tables) {
    const header = firstCell(table);
    if (header.startsWith("Fecha") && table.rows === 4) found.header = table;
    else if (header.startsWith("Fecha") && table.rows === 2) found.reinspection = table;
    else if (firstCell(table, 1).startsWith("El área cumple los requerimientos mínimos")) found.area = table;
    else if (firstCell(table, 1).startsWith("El área posee tomas eléctricas dedicadas")) found.electrical = table;
    else if (firstCell(table, 1).startsWith("Tiene el laboratorio puntos de red")) found.remote = table;
    else if (header === "ITEM") found.additional = table;
    else if (header === "Observaciones") found.observations = table;
    else if (header.startsWith("Inspección realizada por")) found.inspection = table;
    else if (firstCell(table, 1).startsWith("AREA LISTA PARA INSTALACI")) found.ready = table;
    else if (cellText(table.tableRows?.[0]?.tableCells?.[1] || {}).includes("Nombre:")) signatures.push(table);
  }
  [found.signature, found.reinspectionSignature] = signatures;
  const missing = ["header", "area", "electrical", "remote", "additional", "observations", "inspection", "reinspection", "ready", "signature"]
    .filter((key) => !found[key]);
  if (missing.length) throw new Error(`La plantilla F.ST-07 no tiene la estructura esperada (faltan: ${missing.join(", ")})`);
  return found;
}

function buildEdits(tables, data) {
  const edits = [];
  const cell = (table, r, c) => table.tableRows[r].tableCells[c];
  const replaceIn = (target, needle, value) => {
    const pos = findInCell(target, needle);
    if (pos) edits.push({ ...pos, text: value });
  };
  const fillEmpty = (target, value) => {
    if (value) edits.push({ start: cellInsertIndex(target), end: cellInsertIndex(target), text: value });
  };

  // 0. Encabezado
  replaceIn(cell(tables.header, 0, 1), "<<Fecha>>", data.inspectionDate);
  replaceIn(cell(tables.header, 1, 1), "<<Cliente>>", data.clientName);
  replaceIn(cell(tables.header, 2, 1), "<<Equipo>>", data.equipmentName);
  replaceIn(cell(tables.header, 3, 1), "<<Responsable>>", data.responsibleName);

  // 1-4. Checklist: marca la casilla de la respuesta
  for (const [key, [tableKey, row]] of Object.entries(CHECKLIST_POSITIONS)) {
    const column = ANSWER_COLUMN[normalizeChecklistAnswer(data.checklist?.[key])];
    if (column) replaceIn(cell(tables[tableKey], row, column), "[   ]", "[X]");
  }

  // 5. Requerimientos adicionales · 6. Observaciones y recomendaciones
  data.additionalRequirements.forEach((text, i) => {
    fillEmpty(cell(tables.additional, i + 1, 0), String(i + 1));
    fillEmpty(cell(tables.additional, i + 1, 1), text);
  });
  data.observations.forEach((text, i) => fillEmpty(cell(tables.observations, i + 1, 0), text));
  data.recommendations.forEach((text, i) => fillEmpty(cell(tables.observations, i + 1, 1), text));

  // 7. Inspección + firma del cliente
  replaceIn(cell(tables.inspection, 0, 0), "<<Nombre>>", data.responsibleName);
  replaceIn(cell(tables.inspection, 1, 0), "<<Fecha>>", data.followUpDate || "No aplica");
  replaceIn(cell(tables.signature, 0, 1), "_________________", data.clientSignerName || "_________________");

  // 8. Re-inspección: solo cuando esta visita es una re-inspección (los puntos 1-7 son de la primera inspección)
  const re = data.reinspection;
  replaceIn(cell(tables.reinspection, 0, 1), "<<Fecha>>", re ? re.date : "");
  replaceIn(cell(tables.reinspection, 1, 1), "<<Responsable>>", re ? re.responsibleName : "");
  if (re) {
    replaceIn(cell(tables.ready, 1, re.compliant ? 1 : 2), "[   ]", "[X]");
    if (tables.reinspectionSignature && re.clientSignerName) {
      replaceIn(cell(tables.reinspectionSignature, 0, 1), "_________________", re.clientSignerName);
    }
  }
  return edits;
}

// De atrás hacia adelante para que los índices de las ediciones previas no se muevan.
const toRequests = (edits) =>
  edits
    .sort((a, b) => b.start - a.start)
    .flatMap(({ start, end, text }) => [
      ...(end > start ? [{ deleteContentRange: { range: { startIndex: start, endIndex: end } } }] : []),
      ...(text ? [{ insertText: { location: { index: start }, text } }] : []),
    ]);

async function renderFst07FromTemplate({
  clientName,
  equipmentName,
  scheduledDate,
  responsibleName,
  checklist,
  observations,
  recommendations,
  additionalRequirements,
  followUpDate,
  clientSignerName = null,
  reinspection = null,
}) {
  const doc = await copyTemplate(process.env.DOC_TEMPLATE_FST07 || DEFAULT_TEMPLATE_ID, `F.ST-07 temporal - ${clientName || "Cliente"}`, null);
  try {
    const { data: document } = await docs.documents.get({ documentId: doc.id });
    const edits = buildEdits(locateTables(document), {
      inspectionDate: formatDate(scheduledDate),
      clientName: String(clientName || "").trim(),
      equipmentName: String(equipmentName || "").trim(),
      responsibleName: String(responsibleName || "").trim(),
      checklist: checklist || {},
      additionalRequirements: toRows(additionalRequirements),
      observations: toRows(observations),
      recommendations: toRows(recommendations),
      followUpDate: formatDate(followUpDate),
      clientSignerName: String(clientSignerName || "").trim(),
      reinspection: reinspection
        ? {
            date: formatDate(reinspection.date),
            responsibleName: String(reinspection.responsibleName || "").trim(),
            clientSignerName: String(reinspection.clientSignerName || "").trim(),
            compliant: Boolean(reinspection.compliant),
          }
        : null,
    });
    const requests = toRequests(edits);
    if (requests.length) await docs.documents.batchUpdate({ documentId: doc.id, requestBody: { requests } });
    return await exportPdfBuffer(doc.id);
  } finally {
    await drive.files.delete({ fileId: doc.id, supportsAllDrives: true }).catch((err) =>
      logger.warn({ err: err.message, docId: doc.id }, "[F.ST-07] No se pudo borrar el Google Doc temporal"));
  }
}

module.exports = { renderFst07FromTemplate, toRows };
