// Reportes Excel del inventario de producto: existencias, planificacion y alertas.
// Reutiliza los mismos servicios que las pestanas de la UI (mismos datos, mismos filtros).
const XLSX = require("xlsx");
const service = require("./productInventory.service");
const { getPlanning } = require("./productInventoryPlanning.service");

const STATUS_LABEL = {
  quiebre: "Quiebre", critico: "Critico (< 30 dias)", bajo: "Bajo (< 60 dias)",
  cuadra: "Cuadra", erp_no_desconto: "ERP no desconto", erp_bajo_mas: "ERP bajo mas",
};
const day = (value) => (value ? String(value instanceof Date ? value.toISOString() : value).slice(0, 10) : "");
const stamp = (value) => (value ? new Date(value).toLocaleString("es-EC", { timeZone: "America/Guayaquil" }) : "");

function addSheet(book, name, rows, emptyHeaders) {
  const sheet = rows.length ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([emptyHeaders, ["Sin registros"]]);
  const headers = rows.length ? Object.keys(rows[0]) : emptyHeaders;
  sheet["!cols"] = headers.map((h) => ({ wch: Math.min(60, Math.max(10, h.length + 2, ...rows.slice(0, 200).map((r) => String(r[h] ?? "").length + 1))) }));
  if (rows.length) sheet["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: headers.length - 1 } }) };
  XLSX.utils.book_append_sheet(book, sheet, name);
}

async function stockBook(book, { search, group }) {
  const products = await service.listCurrent({ search, group });
  const lotRows = products.flatMap((p) => (p.lots || []).map((lot) => ({
    Codigo: p.code, Producto: p.name, Grupo: p.group_name || "", Unidad: p.unit || "",
    "Existencia producto": p.stock, Lote: lot.lot || "", "Existencia lote": lot.stock, Vence: day(lot.expires_at),
    Bodega: lot.warehouse || "", Seccion: lot.section || "", Percha: lot.stand || "",
  })));
  addSheet(book, "Existencias", products.map((p) => ({
    Codigo: p.code, Producto: p.name, Grupo: p.group_name || "", Unidad: p.unit || "", Existencia: p.stock,
    "Proximo vencimiento": day(p.next_expiry), "Stock minimo": p.min_stock ?? "",
    "Item catalogo SPI": p.catalog_name || "", Enlace: p.link_source === "manual" ? "Manual" : p.link_source === "auto" ? "Automatico" : "Sin enlace",
    "Ignora alertas": p.ignore_alerts ? "Si" : "No",
  })), ["Codigo", "Producto", "Existencia"]);
  addSheet(book, "Por lote", lotRows, ["Codigo", "Producto", "Lote", "Existencia lote", "Vence"]);
}

const PLANNING_METHOD = [
  ["Como se calcula la planificacion"],
  [""],
  ["Unidad", "Todo en EMPAQUES del ERP. Lo de los expedientes (unidades) se divide por las unidades por caja de la linea."],
  ["Existencia", "Ultima carga del CSV del ERP, solo productos enlazados al catalogo SPI; sin grupos excluidos ni productos que ignoran alertas."],
  ["Pendiente de despacho", "Pedidos aprobados o en despacho parcial: pendiente previo + nuevo + extra aprobado - enviado."],
  ["Demanda historica", "Empaques despachados en SPI los ultimos 90 dias / 90 = empaques por dia."],
  ["Demanda planificada", "Maximo contratado de expedientes registrados / meses del contrato (12 si el expediente no tiene plazo cargado) / 30,44 dias = empaques por dia."],
  ["Demanda diaria", "La MAYOR de las dos (para no subestimar items nuevos sin historial)."],
  ["Demanda mensual", "Demanda diaria x 30,44."],
  ["Dias de cobertura", "(Existencia - pendiente de despacho) / demanda diaria, redondeado hacia abajo (minimo 0)."],
  ["Estado", "Quiebre: 0 dias · Critico: menos de 30 · Bajo: menos de 60 · sobre 60 no aparece."],
  ["Lotes en riesgo", "Orden FEFO (vence primero, sale primero). Lo que se consumira antes del vencimiento = pendiente + demanda diaria x dias hasta vencer, menos los lotes anteriores. El sobrante es 'en riesgo' (horizonte 365 dias, minimo 1 empaque)."],
  ["Versiones de producto", "Las versiones de un mismo producto (otro codigo / DET-KIT) se suman como uno solo, convertidas a cajas de la version vigente mas reciente."],
  ["Conciliacion", "Entre las dos ultimas cargas: empaques despachados en SPI frente a cuanto bajo la existencia en el ERP. Tolerancia 0,5. Un ingreso de compra en el ERP tambien explica diferencias: es informativo."],
];

async function planningBook(book) {
  const plan = await getPlanning();
  addSheet(book, "Cobertura", (plan.coverage || []).map((r) => ({
    Codigos: r.codes, Producto: r.name, "Item catalogo SPI": r.catalog_name || "", Existencia: r.stock,
    "Pendiente despacho": r.pending_packages, "Demanda mensual": r.monthly_demand,
    "Dias de cobertura": r.coverage_days, Estado: STATUS_LABEL[r.status] || r.status,
  })), ["Codigos", "Producto", "Existencia", "Dias de cobertura", "Estado"]);
  addSheet(book, "Lotes en riesgo", (plan.expiry_risk || []).map((r) => ({
    Codigos: r.codes, Producto: r.name, Lote: r.lot, Vence: day(r.expires_at), "Dias para vencer": r.days_left,
    "Existencia lote": r.stock, "Demanda mensual": r.monthly_demand, "En riesgo (empaques)": r.at_risk,
  })), ["Codigos", "Producto", "Lote", "Vence", "En riesgo (empaques)"]);
  const rec = plan.reconciliation;
  addSheet(book, "Conciliacion", (rec?.items || []).map((r) => ({
    Codigos: r.codes || "", Producto: r.name, "Egresos SPI": r.egresos || "", "ERP antes": r.erp_before, "ERP despues": r.erp_after,
    "Bajo en ERP": r.erp_drop, "Despachado SPI": r.spi_packages, Diferencia: r.difference, Estado: STATUS_LABEL[r.status] || r.status,
  })), ["Producto", "Bajo en ERP", "Despachado SPI", "Diferencia", "Estado"]);
  const method = XLSX.utils.aoa_to_sheet([...PLANNING_METHOD, [""], ["Fecha de calculo", plan.today || ""],
    ["Conciliacion entre cargas", rec ? `${stamp(rec.from)} -> ${stamp(rec.to)}` : "Se necesita al menos dos cargas"]]);
  method["!cols"] = [{ wch: 26 }, { wch: 120 }];
  XLSX.utils.book_append_sheet(book, method, "Como se calcula");
}

async function alertsBook(book, { days }) {
  const alerts = await service.getAlerts({ days });
  addSheet(book, `Por vencer (${alerts.expiry_days} d)`, alerts.expiring.map((r) => ({
    Codigo: r.code, Producto: r.name, Lote: r.lot, Existencia: r.stock, Vence: day(r.expires_at), "Dias para vencer": r.days_left,
  })), ["Codigo", "Producto", "Lote", "Vence"]);
  addSheet(book, "Agotado o bajo minimo", alerts.stock.map((r) => ({
    Codigo: r.code, Producto: r.name, Existencia: r.stock, "Stock minimo": r.min_stock ?? "", Motivo: r.stock <= 0 ? "Agotado" : "Bajo el minimo",
  })), ["Codigo", "Producto", "Existencia", "Stock minimo"]);
  addSheet(book, "No alcanza para despachos", alerts.shortages.map((r) => ({
    Codigos: r.code || "", Producto: r.name || r.catalog_name, "Item catalogo SPI": r.catalog_name, Existencia: r.stock,
    "Pendiente (empaques)": Math.round(r.pending_packages * 100) / 100, Faltan: Math.round((r.pending_packages - r.stock) * 100) / 100, Pedidos: r.orders,
  })), ["Producto", "Existencia", "Pendiente (empaques)", "Faltan"]);
  const ch = alerts.changes;
  if (ch) {
    addSheet(book, "Cambios vs carga anterior", [
      ...ch.added.map((p) => ({ Cambio: "Nuevo", Codigo: p.code, Producto: p.name, Antes: "", Ahora: p.stock, Diferencia: p.stock })),
      ...ch.removed.map((p) => ({ Cambio: "Ya no figura", Codigo: p.code, Producto: p.name, Antes: p.stock, Ahora: "", Diferencia: -p.stock })),
      ...ch.changed.map((p) => ({ Cambio: "Cambio existencia", Codigo: p.code, Producto: p.name, Antes: p.previous_stock, Ahora: p.stock, Diferencia: p.delta })),
    ], ["Cambio", "Codigo", "Producto", "Antes", "Ahora"]);
  }
}

const BUILDERS = { stock: stockBook, planning: planningBook, alerts: alertsBook };
const NAMES = { stock: "existencias", planning: "planificacion", alerts: "alertas" };

async function exportReport({ report, search, group, days }) {
  const build = BUILDERS[report];
  if (!build) {
    const error = new Error("Reporte invalido: use stock, planning o alerts");
    error.status = 400;
    throw error;
  }
  const book = XLSX.utils.book_new();
  await build(book, { search, group, days });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });
  return { buffer: XLSX.write(book, { type: "buffer", bookType: "xlsx" }), filename: `inventario_${NAMES[report]}_${today}.xlsx` };
}

module.exports = { exportReport, PLANNING_METHOD };
