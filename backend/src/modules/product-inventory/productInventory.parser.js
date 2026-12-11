// Parser del reporte de existencias del ERP exportado a CSV.
// No es un CSV limpio: cada fila repite la cabecera, los nombres traen comas sin comillas
// y algunas filas arrastran totales del reporte al final. Se ancla en la bodega (BG\d+)
// seguida del registro sanitario y los dos numeros de existencia.

const NUM = String.raw`\s*-?\d{1,3}(?:,\d{3})*\.\d{2}`;
const ROW_RE = new RegExp(
  String.raw`^.*Vencimiento,(?:Art.culo,)?(.*?),(BG\d+),([^,]*),(${NUM}),(${NUM}),(.*)$`,
);
const TOTALS_RE = /,N.\s*Art.culos:.*$/;

function decode(buffer) {
  const utf8 = buffer.toString("utf8");
  return utf8.includes("�") ? buffer.toString("latin1") : utf8;
}

const clean = (value) => {
  const text = String(value ?? "").trim();
  return text && text !== "S/D" ? text : null;
};

const toNumber = (value) => Number(String(value).replace(/[\s,]/g, ""));

function toDate(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value || "").trim());
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
}

function parseRow(line) {
  const match = ROW_RE.exec(line);
  if (!match) return null;
  const head = match[1].split(",");
  if (head.length < 4) return null;
  // cola: unidad, seccion (puede traer comas), f.elaboracion, f.vencimiento, stand, lote, ""
  const tail = match[6].replace(TOTALS_RE, ",").split(",");
  const n = tail.length;
  if (n < 7) return null;
  return {
    class_code: clean(head[0]),
    group_name: clean(head[1]),
    product_code: clean(head[2]),
    product_name: head.slice(3).join(",").trim(),
    warehouse: match[2],
    sanitary_registration: clean(match[3]),
    product_stock: toNumber(match[4]),
    lot_stock: toNumber(match[5]),
    unit: clean(tail[0]),
    section: clean(tail.slice(1, n - 5).join(",")),
    manufactured_at: toDate(tail[n - 5]),
    expires_at: toDate(tail[n - 4]),
    stand: clean(tail[n - 3]),
    lot: clean(tail[n - 2]),
  };
}

function parseInventoryCsv(input) {
  const text = Buffer.isBuffer(input) ? decode(input) : String(input || "");
  const rows = [];
  const errors = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const row = parseRow(line);
    if (row && row.product_code) rows.push(row);
    else errors.push({ line: index + 1, text: line.slice(0, 200) });
  });
  return { rows, errors };
}

module.exports = { parseInventoryCsv, parseRow };
