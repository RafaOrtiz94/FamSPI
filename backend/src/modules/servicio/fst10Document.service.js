/**
 * F.ST-10 · Acta de entrega de equipos (compras privadas y públicas).
 * Copia la plantilla de Google Docs como borrador EDITABLE (no se borra: ahí firman
 * logística, técnico y cliente), llena los datos del cliente y una fila por equipo:
 * la primera fila usa las etiquetas, las siguientes usan las filas vacías de la tabla
 * y, si hay más equipos que filas, se agregan filas nuevas.
 */
const { docs } = require("../../config/google");
const { copyTemplate, replaceTags, insertDocsTableRows, isLocalStagingDrive, uploadBase64File } = require("../../utils/drive");

const DEFAULT_FST10_TEMPLATE_ID = "1eOdb7rX4eWH9FVShaWq2KNva3qd6d6aSLv6jgUq5wpM";
const driveLink = (fileId) => (fileId ? `https://drive.google.com/file/d/${fileId}/view` : null);
// Una fecha sin hora ("2026-12-10") se muestra tal cual: convertirla a hora de Ecuador la retrasaría un día.
const formatDate = (value) => {
  if (!value) return "";
  const dateOnly = typeof value === "string" && value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) return `${Number(dateOnly[3])}/${Number(dateOnly[2])}/${dateOnly[1]}`;
  return new Date(value).toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" });
};

const docsCellText = (cell = {}) =>
  (cell.content || [])
    .flatMap((block) => block.paragraph?.elements || [])
    .map((element) => element.textRun?.content || "")
    .join("")
    .trim();

const normalizeDocsLabel = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const locateDeliveryActEquipmentTable = (document = {}) => {
  const expectedHeaders = ["codigo", "equipo", "cantidad", "serie"];
  const tables = (document.body?.content || []).filter((element) => element.table);

  for (let tableIndex = 0; tableIndex < tables.length; tableIndex += 1) {
    const table = tables[tableIndex].table;
    const rows = table?.tableRows || [];
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const headers = (rows[rowIndex].tableCells || []).map((cell) =>
        normalizeDocsLabel(docsCellText(cell)),
      );
      const matches = expectedHeaders.every((header) =>
        headers.some((cellHeader) => cellHeader === header || cellHeader.startsWith(`${header} `)),
      );
      if (matches) return { tableIndex, headerRowIndex: rowIndex, table };
    }
  }

  throw new Error(
    "La plantilla F.ST-10 no contiene la tabla esperada con encabezados Codigo, Equipo, Cantidad y Serie",
  );
};

const deliveryActItemCells = (item = {}) => [
  item.product_code || item.code || item.sku || "",
  item.equipment_name || item.name || item.label || item.sku || "",
  String(item.quantity ?? 1),
  item.serial || item.serial_number || "",
];

const docsCellInsertIndex = (cell = {}) =>
  cell.content?.[0]?.paragraph?.elements?.[0]?.startIndex ?? cell.content?.[0]?.startIndex;

const fillExistingDeliveryActRows = async ({ documentId, tableIndex, headerRowIndex, items }) => {
  if (!items.length) return;
  const { data: document } = await docs.documents.get({ documentId });
  const tables = (document.body?.content || []).filter((element) => element.table);
  const table = tables[tableIndex]?.table;
  if (!table) throw new Error("La tabla de equipos F.ST-10 ya no esta disponible en el documento");

  const requests = [];
  items.forEach((item, itemIndex) => {
    const row = table.tableRows?.[headerRowIndex + 2 + itemIndex];
    if (!row) return;
    deliveryActItemCells(item).forEach((value, columnIndex) => {
      const insertIndex = docsCellInsertIndex(row.tableCells?.[columnIndex]);
      const text = String(value ?? "").trim();
      if (insertIndex != null && text) {
        requests.push({ insertText: { location: { index: insertIndex }, text } });
      }
    });
  });

  requests.sort((left, right) => right.insertText.location.index - left.insertText.location.index);
  if (requests.length) {
    await docs.documents.batchUpdate({ documentId, requestBody: { requests } });
  }
};

const observationsText = (observations) =>
  (Array.isArray(observations) ? observations : [observations])
    .map((entry) => (typeof entry === "string" ? entry : entry?.text || ""))
    .filter(Boolean)
    .join("\n");

/**
 * Solo staging local (sin Google): borrador F.ST-10 como PDF en disco con los mismos datos,
 * para poder recorrer el flujo completo en pruebas. En producción siempre se usa Google Docs.
 */
async function renderLocalStagingDraft({ actaNumber, folderId, client, deliveryDate, items, observations, dispatchedBy, dispatchedAt }) {
  const { PDFDocument, StandardFonts } = require("pdf-lib");
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595, 842]);
  let y = 800;
  const line = (value, size = 10) => {
    page.drawText(String(value).replace(/[^\x20-\xFF]/g, ""), { x: 50, y, size, font });
    y -= size + 6;
  };
  line(`F.ST-10 Acta de entrega - ${actaNumber} - BORRADOR (staging local)`, 13);
  line(`Cliente: ${client.name || ""}  RUC: ${client.identification || ""}`);
  line(`Dirección: ${client.address || ""}  Teléfono: ${client.phone || ""}`);
  line(`Fecha de entrega: ${formatDate(deliveryDate)}`);
  y -= 6;
  line("Código | Equipo | Cantidad | Serie");
  (items || []).forEach((item) => line(deliveryActItemCells(item).join(" | ")));
  y -= 6;
  line(`Observaciones: ${observationsText(observations).split("\n").join(" / ")}`);
  line(`Despachado por: ${dispatchedBy || ""}  Fecha: ${formatDate(dispatchedAt)}`);
  line("Entregado por: ______________   Recibido por: ______________");
  const stored = await uploadBase64File(`F.ST-10 - ${actaNumber} - BORRADOR.pdf`, Buffer.from(await pdf.save()).toString("base64"), "application/pdf", folderId);
  return { fileId: stored.id, link: stored.webViewLink || null };
}

/**
 * @returns {{fileId: string|null, link: string|null}} borrador editable en Drive
 */
async function renderFst10Draft({
  actaNumber,
  folderId,
  client = {},
  deliveryDate = null,
  items = [],
  observations = [],
  dispatchedBy = null,
  dispatchedAt = null,
  deliveredBy = null,
  deliveredAt = null,
}) {
  const list = Array.isArray(items) ? items : [];
  if (isLocalStagingDrive()) {
    return renderLocalStagingDraft({ actaNumber, folderId, client, deliveryDate, items: list, observations, dispatchedBy, dispatchedAt });
  }
  const first = list[0] || {};
  const draft = await copyTemplate(
    process.env.DOC_TEMPLATE_FST10 || DEFAULT_FST10_TEMPLATE_ID,
    `F.ST-10 - ${actaNumber} - BORRADOR`,
    folderId || null,
  );

  const { data: draftDocument } = await docs.documents.get({ documentId: draft.id });
  const equipmentTable = locateDeliveryActEquipmentTable(draftDocument);
  const dataRowCount = Math.max(0, (equipmentTable.table?.tableRows?.length || 0) - equipmentTable.headerRowIndex - 1);
  const availableRowsAfterFirst = Math.max(0, dataRowCount - 1);
  const existingRowItems = list.slice(1, 1 + availableRowsAfterFirst);
  const overflowItems = list.slice(1 + availableRowsAfterFirst);

  if (overflowItems.length) {
    await insertDocsTableRows(draft.id, equipmentTable.tableIndex, overflowItems, deliveryActItemCells, { allowEmpty: true });
  }

  const [code, equipment, quantity, serial] = deliveryActItemCells(first);
  await replaceTags(draft.id, {
    "<<Cliente>>": client.name || "Cliente",
    "<<RUC_Cedula>>": client.identification || "",
    "<<Direccion>>": client.address || "",
    "<<Telefono>>": client.phone || "",
    "<<Fecha_de_Entrega>>": formatDate(deliveryDate),
    "<<Codigo>>": code,
    "<<Equipo>>": equipment,
    "<<Cantidad>>": list.length ? quantity : "",
    "<<Serie>>": serial,
    "<<Observaciones>>": observationsText(observations),
    "<<Despachado_Nombre>>": dispatchedBy || "",
    "<<Despachado_Fecha>>": formatDate(dispatchedAt),
    "<<Entregado_Nombre>>": deliveredBy || "",
    "<<Entregado_Fecha>>": formatDate(deliveredAt),
    "<<Recibido_Nombre>>": "",
    "<<Recibido_Fecha>>": "",
  });

  await fillExistingDeliveryActRows({
    documentId: draft.id,
    tableIndex: equipmentTable.tableIndex,
    headerRowIndex: equipmentTable.headerRowIndex,
    items: existingRowItems,
  });

  return { fileId: draft.id || null, link: draft.webViewLink || driveLink(draft.id) };
}

module.exports = {
  renderFst10Draft,
  locateDeliveryActEquipmentTable,
  fillExistingDeliveryActRows,
  deliveryActItemCells,
  DEFAULT_FST10_TEMPLATE_ID,
};
