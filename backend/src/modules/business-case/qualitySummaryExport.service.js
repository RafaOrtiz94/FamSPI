// Resumen de calidad del Business Case (vista jefe_calidad): solo productos con
// cantidad, separados por equipo y en el mismo orden de filas que la plantilla
// del Sheets (reactivos, calibradores, controles, materiales).
const XLSX = require("xlsx");
const logger = require("../../config/logger");
const businessCaseService = require("./businessCase.service");

const HEADERS = ["Cliente", "Estado del BC", "Equipo", "Producto", "ID (Sheets de origen)", "ID de catálogo", "Tipo", "Cantidad anual"];
const TYPE_LABEL = { reagent: "Reactivo", reactivo: "Reactivo", calibrator: "Calibrador", calibrador: "Calibrador", control: "Control", material: "Material", consumable: "Consumible", consumible: "Consumible" };
const TYPE_RANK = { reagent: 0, reactivo: 0, calibrator: 1, calibrador: 1, control: 2, material: 3, consumable: 3, consumible: 3 };

const safeName = (value) =>
  String(value || "sin_cliente").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "bc";
const qtyOf = (item) => Number(item.annualQty ?? 0) || Number(item.plannedQty ?? 0) || 0;
const typeLabel = (type) => TYPE_LABEL[String(type || "").toLowerCase()] || type || "";

// Orden de fila de la plantilla por equipo: Map(equipmentId -> {byId, byName}).
function buildTemplateRowOrder(items) {
  const order = new Map();
  try {
    const sync = require("./businessCaseSheetSyncLocal.service");
    const template = sync.loadTemplateDefinition();
    const records = [...new Map(items.filter((i) => i.equipmentId).map((i) => [Number(i.equipmentId), { id: Number(i.equipmentId), name: i.equipmentName || null, code: null, model: null }])).values()];
    const tabs = sync.buildSheetPayloads({ template, equipmentRecords: records, payload: { fields: {}, sync_items: [], sheet_context: {} } });
    tabs.forEach((tab) => {
      const definition = template.equipmentSheets.find((sheet) => sheet.name === tab.sheet_name);
      if (!definition) return;
      (tab.equipment_ids || []).forEach((equipmentId) => {
        const entry = order.get(Number(equipmentId)) || { byId: new Map(), byName: new Map(), offset: 0 };
        definition.rows.forEach((row) => {
          const position = entry.offset + row.rowNumber;
          if (row.itemId && !entry.byId.has(row.itemId)) entry.byId.set(row.itemId, position);
          if (row.label && !entry.byName.has(row.label)) entry.byName.set(row.label, position);
        });
        entry.offset += 100000; // combos: pestañas en secuencia
        order.set(Number(equipmentId), entry);
      });
    });
  } catch (error) {
    logger.warn({ error: error.message }, "[QualitySummary] Sin plantilla de Sheets: se ordena por tipo y nombre");
  }
  return order;
}

async function getQualitySummaryGroups(businessCaseId) {
  const [bc, data] = await Promise.all([
    businessCaseService.getBusinessCaseById(businessCaseId),
    businessCaseService.getConsumptionItems(businessCaseId),
  ]);
  const items = (data?.items || []).filter((item) => qtyOf(item) > 0);
  const order = buildTemplateRowOrder(items);
  const sync = require("./businessCaseSheetSyncLocal.service");
  const position = (item) => {
    const entry = order.get(Number(item.equipmentId));
    if (!entry) return Infinity;
    const id = String(item.itemId ?? "").replace(/\.0+$/, "").replace(/[^0-9]/g, "");
    return entry.byId.get(id) ?? entry.byName.get(sync.normalizeText(item.name)) ?? Infinity;
  };

  const groups = new Map();
  items.forEach((item) => {
    const key = item.equipmentId || item.equipmentName || "sin_equipo";
    if (!groups.has(key)) groups.set(key, { equipmentName: item.equipmentName || "Sin equipo", items: [] });
    groups.get(key).items.push({ ...item, _pos: position(item) });
  });
  groups.forEach((group) => {
    group.items.sort((a, b) =>
      (a._pos - b._pos) || ((TYPE_RANK[String(a.type).toLowerCase()] ?? 9) - (TYPE_RANK[String(b.type).toLowerCase()] ?? 9)) || String(a.name).localeCompare(String(b.name), "es"));
  });
  return { bc, groups: [...groups.values()] };
}

function uniqueSheetName(name, used) {
  const base = String(name || "Equipo").replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 28) || "Equipo";
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n += 1) candidate = `${base.slice(0, 26)} ${n}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

function buildSheet(rows) {
  const sheet = XLSX.utils.aoa_to_sheet([HEADERS, ...rows]);
  // Los IDs van como texto: Excel no debe convertirlos a número ni perder ceros a la izquierda.
  rows.forEach((_, i) => {
    [4, 5].forEach((col) => {
      const cell = sheet[XLSX.utils.encode_cell({ r: i + 1, c: col })];
      if (cell && cell.v !== "") { cell.t = "s"; cell.z = "@"; }
    });
  });
  sheet["!cols"] = HEADERS.map((h, c) => ({
    wch: Math.min(60, Math.max(h.length + 2, ...rows.slice(0, 300).map((row) => String(row[c] ?? "").length + 2))),
  }));
  if (rows.length) sheet["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: HEADERS.length - 1 } }) };
  return sheet;
}

async function buildQualitySummaryWorkbook(businessCaseId) {
  const { bc, groups } = await getQualitySummaryGroups(businessCaseId);
  const client = bc?.client_name || "";
  const state = bc?.bc_stage || bc?.status || "";
  const book = XLSX.utils.book_new();
  const used = new Set();

  groups.forEach((group) => {
    const rows = group.items.map((item) => [
      client,
      state,
      group.equipmentName,
      item.name || "",
      item.itemId == null ? "" : String(item.itemId),
      item.catalogId == null ? "" : String(item.catalogId),
      typeLabel(item.type),
      qtyOf(item),
    ]);
    XLSX.utils.book_append_sheet(book, buildSheet(rows), uniqueSheetName(group.equipmentName, used));
  });
  if (!groups.length) {
    XLSX.utils.book_append_sheet(book, buildSheet([[client, state, "", "Sin productos con cantidad", "", "", "", ""]]), "Productos");
  }

  const stamp = new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });
  return {
    buffer: XLSX.write(book, { type: "buffer", bookType: "xlsx" }),
    filename: `BC_${safeName(client)}_${stamp}.xlsx`,
  };
}

module.exports = { buildQualitySummaryWorkbook, getQualitySummaryGroups, typeLabel, qtyOf };
