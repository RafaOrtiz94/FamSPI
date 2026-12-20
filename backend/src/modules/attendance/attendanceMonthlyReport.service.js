const PDFDocument = require("pdfkit");
const XLSX = require("xlsx");
const db = require("../../config/db");
const { computeSha256HexFromBuffer, HASH_ALGORITHM } = require("../../utils/documentHash");
const { buildAttendanceRangeQuery, enrichAttendanceRowsGeo } = require("./attendanceReports.service");

const NAVY = "#0F172A";
const SLATE = "#334155";
const MUTED = "#94A3B8";
const HEADER_BAR = "#1E293B";
const LIGHT = "#F8FAFC";
const AMBER = "#B45309";

function streamPdfToBuffer(pdf) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    pdf.on("data", (chunk) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
    pdf.end();
  });
}

function fmtTime(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false });
}

// pg parsea columnas DATE como objetos Date en UTC medianoche (pg-types usa
// Date.UTC internamente) - normalizamos siempre a "YYYY-MM-DD" para que el
// ordenamiento y el formato de fecha no dependan de Date.toString().
// Hora de fin que cae en otro dia: lleva la fecha para no leerla como del mismo dia ("05:26 (05/11)").
function fmtTimeOn(iso, dayKey) {
  const label = fmtTime(iso);
  if (label === "-") return label;
  const d = new Date(iso);
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return key === dayKey ? label : `${label} (${key.slice(8, 10)}/${key.slice(5, 7)})`;
}

function normalizeDateKey(value) {
  if (value instanceof Date) {
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, "0");
    const d = String(value.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(value || "").slice(0, 10);
}

function fmtDate(dateKey) {
  if (!dateKey) return "-";
  const d = new Date(`${normalizeDateKey(dateKey)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return normalizeDateKey(dateKey);
  return d.toLocaleDateString("es-EC", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function toSecondsFromHours(hoursValue) {
  const h = Number(hoursValue || 0);
  if (!h) return 0;
  return Math.max(0, Math.round(h * 3600));
}

function toDurationLabel(secondsValue) {
  const totalSeconds = Math.max(0, Math.round(Number(secondsValue || 0)));
  if (!totalSeconds) return "-";
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
}

function toDateOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function calculateWorkedSecondsFromRealMarks(row = {}) {
  const entry = toDateOrNull(row.entry_time);
  const exit = toDateOrNull(row.exit_time || row.return_time);
  if (!entry || !exit || exit <= entry) return 0;

  let workedMs = exit.getTime() - entry.getTime();
  const lunchStart = toDateOrNull(row.lunch_start_time);
  const lunchEnd = toDateOrNull(row.lunch_end_time);
  if (lunchStart && lunchEnd && lunchEnd > lunchStart && lunchEnd > entry && lunchStart < exit) {
    const boundedStart = Math.max(lunchStart.getTime(), entry.getTime());
    const boundedEnd = Math.min(lunchEnd.getTime(), exit.getTime());
    if (boundedEnd > boundedStart) {
      const realLunchMs = boundedEnd - boundedStart;
      const minimumLunchMs = 60 * 60 * 1000;
      workedMs -= Math.max(realLunchMs, minimumLunchMs);
    }
  }

  return Math.max(0, Math.round(workedMs / 1000));
}

function timeOffDisplay(row) {
  if (row.permission_label) return row.permission_label;
  const type = String(row.time_off_type || "").toLowerCase();
  if (type.includes("vacac")) return "Vacaciones";
  return type ? type.charAt(0).toUpperCase() + type.slice(1) : "";
}

function isOperational(row) {
  if (isTelework(row)) return false;
  return ["operacion_campo", "operacion_de_campo", "salida_oficina", "viaje", "campo"].includes(
    String(row.exception_type || "").trim().toLowerCase()
  );
}

// Teletrabajo no es salida operacional. Los registros antiguos solo lo indican en el destino o la descripcion.
function isTelework(row) {
  if (String(row.operational_category || "").trim().toLowerCase() === "teletrabajo") return true;
  return /teletrabajo/i.test(`${row.operational_destination_label || ""} ${row.description || ""}`);
}

// "Doble marcacion": el acta F.RH siempre registra horarios fijos
// (09:00/14:00/15:00/18:00), incluso en jornadas normales - por eso NO se usa
// como senal de doble marcacion por si sola (marcaria "Si" casi todos los dias).
// La doble marcacion real ocurre solo en operacion de campo: el acta registra
// el horario fijo mientras el horario real de campo queda preservado aparte en
// attendance_exceptions (op_lunch_start_time/op_lunch_end_time, fix de esta
// misma sesion). Por eso el flag solo aplica a dias operativos.
function hasDoubleMarking(row) {
  if (!isOperational(row)) return false;
  const pairs = [
    [row.entry_time, row.acta_entry_time],
    [row.lunch_start_time, row.acta_lunch_start_time],
    [row.lunch_end_time, row.acta_lunch_end_time],
    [row.exit_time, row.acta_exit_time],
    [row.op_lunch_start_time, row.lunch_start_time],
    [row.op_lunch_end_time, row.lunch_end_time],
  ];
  return pairs.some(([real, acta]) => {
    if (!real || !acta) return false;
    return new Date(real).getTime() !== new Date(acta).getTime();
  });
}

// Normaliza un dia de asistencia a un registro unico con todos los campos
// pedidos: marcaciones reales, marcaciones operativas (inicio, almuerzo
// operativo, regreso) y regularizacion (acta) - lo consumen tanto el PDF
// como el Excel, para no duplicar la logica de negocio entre formatos.
function buildDayRecord(d) {
  const double = hasDoubleMarking(d);
  const telework = isTelework(d);
  const realOvertimeSeconds = Number.isFinite(Number(d.real_overtime_seconds))
    ? Math.max(0, Math.round(Number(d.real_overtime_seconds || 0)))
    : toSecondsFromHours(d.real_overtime_hours);
  const totalWorkedSeconds = calculateWorkedSecondsFromRealMarks(d);
  // La fila diaria trae la salida que empezo antes y sigue abierta ese dia: es la misma salida, no otra.
  const startKey = normalizeDateKey(d.operational_start_date);
  const continuation = Boolean(startKey && startKey !== d.date);
  const own = (value) => (continuation ? "-" : value);
  return {
    fechaKey: d.date,
    fecha: fmtDate(d.date),
    entradaReal: fmtTime(d.entry_time),
    entradaRegularizada: fmtTime(d.acta_entry_time),
    // El teletrabajo va solo en sus columnas, no tambien como salida operativa.
    inicioOperativo: own(telework ? "-" : fmtTime(d.start_time)),
    inicioTeletrabajo: own(telework ? fmtTime(d.start_time) : "-"),
    almuerzoRealEntrada: fmtTime(d.lunch_start_time),
    almuerzoRealSalida: fmtTime(d.lunch_end_time),
    almuerzoOperativoEntrada: fmtTime(d.op_lunch_start_time),
    almuerzoOperativoSalida: fmtTime(d.op_lunch_end_time),
    almuerzoTeletrabajoSalida: telework ? fmtTime(d.lunch_start_time) : "-",
    almuerzoTeletrabajoRegreso: telework ? fmtTime(d.lunch_end_time) : "-",
    almuerzoRegularizadoEntrada: fmtTime(d.acta_lunch_start_time),
    almuerzoRegularizadoSalida: fmtTime(d.acta_lunch_end_time),
    regresoOperativo: own(telework ? "-" : fmtTimeOn(d.return_time, d.date)),
    cierreTeletrabajo: own(telework ? fmtTimeOn(d.return_time || d.exit_time, d.date) : "-"),
    ciudadTeletrabajo: telework ? (d.operational_destination_city || "-") : "-",
    ciudad: d.operational_destination_city || "-",
    esTeletrabajo: telework,
    salidaReal: fmtTime(d.exit_time),
    salidaRegularizada: fmtTime(d.acta_exit_time),
    totalTrabajadoSegundos: totalWorkedSeconds,
    totalTrabajado: toDurationLabel(totalWorkedSeconds),
    tipo: continuation
      ? `Continua ${telework ? "teletrabajo" : "salida"} del ${fmtDate(startKey)}`
      : telework ? "Teletrabajo" : isOperational(d) ? "Operativa" : "Normal",
    registrosExtra: "",
    dobleMarcacion: double,
    extraSegundos: realOvertimeSeconds,
    extraDuracion: toDurationLabel(realOvertimeSeconds),
    permiso: timeOffDisplay(d) || "",
  };
}

async function fetchMonthlyReportData({ start, end, userIds, requesterId }) {
  const { query, params, filterRows } = await buildAttendanceRangeQuery({
    start,
    end,
    isAdminScope: true,
    hasExplicitTarget: false,
    targetUserId: null,
    userIds,
    departmentId: null,
    requesterId,
  });

  const result = await db.query(query, params);
  const filteredRows = filterRows(result.rows) || [];
  // Normalizar la fecha ANTES de enriquecer: buildAttendanceRegularization usa
  // record.date internamente para construir los horarios de acta, y pg entrega
  // esta columna como objeto Date (no string) - sin normalizar primero, el
  // calculo de acta_* falla en silencio y cae de vuelta al horario real.
  filteredRows.forEach((row) => { row.date = normalizeDateKey(row.date); });
  const rows = enrichAttendanceRowsGeo(filteredRows);

  const byUser = new Map();
  rows.forEach((row) => {
    const key = row.user_id;
    if (!byUser.has(key)) {
      byUser.set(key, {
        user_id: key,
        fullname: row.fullname || row.email || "Colaborador",
        department_name: row.department_name || "Sin departamento",
        rawDays: [],
      });
    }
    byUser.get(key).rawDays.push(row);
  });

  const collaborators = [...byUser.values()].sort((a, b) => a.fullname.localeCompare(b.fullname));
  collaborators.forEach((c) => {
    c.rawDays.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    c.days = c.rawDays.map(buildDayRecord);
    c.totalTrabajadoSegundos = c.days.reduce((s, d) => s + d.totalTrabajadoSegundos, 0);
    c.totalExtraSegundos = c.days.reduce((s, d) => s + d.extraSegundos, 0);
    c.doubleMarkDays = c.days.filter((d) => d.dobleMarcacion).length;
    c.timeOffDays = c.days.filter((d) => d.permiso).length;
  });

  await applyOvertimeRule({ collaborators, start, end });
  return { collaborators };
}

const SECTION_LABELS = { marcacion: "Marcacion", salida: "Salida operacional", teletrabajo: "Teletrabajo" };
const DAY_TYPE_LABELS = { habil: "Dia habil", fin_de_semana: "Fin de semana", feriado: "Feriado" };

// Horas extras con la regla unica del informe de horas extras (un registro por salida, cada minuto una vez,
// lo que pasa de medianoche cuenta en el dia siguiente). Reemplaza el "trabajado - 8 h" de la fila diaria, que veia una sola salida.
async function applyOvertimeRule({ collaborators, start, end }) {
  if (!collaborators.length) return;
  // Carga diferida: attendanceOvertimeJustification.service requiere este modulo.
  const { computeOvertimeTotalsByUser } = require("./attendanceOvertimeJustification.service");
  const to = new Date(Date.parse(`${normalizeDateKey(end)}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const byUser = await computeOvertimeTotalsByUser({ userIds: collaborators.map((c) => c.user_id), from: normalizeDateKey(start), to });
  collaborators.forEach((c) => {
    const ot = byUser.get(Number(c.user_id)) || { rows: [], openExits: [], systemSeconds: 0, operationalSeconds: 0, teleworkSeconds: 0, kpiOnlySeconds: 0, payableSeconds: 0, lateSeconds: 0, netSeconds: 0 };
    c.overtime = ot;
    c.days.forEach((d) => {
      const dayRows = ot.rows.filter((r) => r.key === d.fechaKey && r.extraSeconds > 0);
      d.extraSegundos = dayRows.reduce((sum, r) => sum + r.extraSeconds, 0);
      const sumOf = (section) => dayRows.filter((r) => r.section === section).reduce((sum, r) => sum + r.extraSeconds, 0);
      d.extraMarcacion = sumOf("marcacion");
      d.extraSalidas = sumOf("salida");
      d.extraTeletrabajo = sumOf("teletrabajo");
      d.extraDuracion = toDurationLabel(d.extraSegundos);
      d.registrosExtra = dayRows.map((r) => `${SECTION_LABELS[r.section]} ${r.entry}-${r.exit}${r.city ? ` ${r.city}` : ""}: ${r.extra}`).join("; ");
    });
    c.totalExtraSegundos = ot.netSeconds;
  });
}

// ── PDF ──────────────────────────────────────────────────────────────────

function pdfEnsureSpace(pdf, neededHeight) {
  const bottom = pdf.page.height - pdf.page.margins.bottom;
  if (pdf.y + neededHeight > bottom) pdf.addPage();
}

function pdfResetX(pdf) {
  pdf.x = pdf.page.margins.left;
}

function drawBrandHeader(pdf, subtitle) {
  pdf.fontSize(18).font("Helvetica-Bold").fillColor(NAVY).text("FamSPI", { align: "left" });
  pdf.fontSize(9).font("Helvetica").fillColor(MUTED).text(subtitle);
  pdf.moveDown(0.6);
  pdf.moveTo(pdf.page.margins.left, pdf.y)
    .lineTo(pdf.page.width - pdf.page.margins.right, pdf.y)
    .strokeColor("#E2E8F0")
    .stroke();
  pdf.moveDown(0.6);
}

function pdfTable(pdf, { columns, rows, emptyLabel, fontSize = 8 }) {
  pdfResetX(pdf);
  const startX = pdf.page.margins.left;
  const rowHeight = 18;
  const availableWidth = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const rawWidth = columns.reduce((s, c) => s + c.width, 0);
  const scale = rawWidth > availableWidth ? availableWidth / rawWidth : 1;
  const cols = columns.map((c) => ({ ...c, width: Math.floor(c.width * scale) }));
  const tableWidth = cols.reduce((s, c) => s + c.width, 0);

  const cellOptions = (col) => ({
    width: col.width - 6,
    height: rowHeight - 4,
    align: col.align || "left",
    ellipsis: true,
    lineBreak: false,
  });

  const drawHeader = () => {
    pdfEnsureSpace(pdf, rowHeight * 2);
    let x = startX;
    const headerY = pdf.y;
    pdf.rect(startX, headerY, tableWidth, rowHeight).fill(HEADER_BAR);
    pdf.fontSize(fontSize).font("Helvetica-Bold");
    cols.forEach((col) => {
      pdf.fillColor("#FFFFFF").text(col.label, x + 3, headerY + 5, cellOptions(col));
      x += col.width;
    });
    pdf.y = headerY + rowHeight;
  };

  if (!rows.length) {
    pdfEnsureSpace(pdf, rowHeight);
    pdfResetX(pdf);
    pdf.fontSize(9).font("Helvetica-Oblique").fillColor(MUTED).text(emptyLabel);
    pdf.moveDown(0.4);
    return;
  }

  drawHeader();
  rows.forEach((row, idx) => {
    pdfEnsureSpace(pdf, rowHeight);
    if (pdf.y === pdf.page.margins.top) drawHeader();
    let x = startX;
    const rowY = pdf.y;
    if (idx % 2 === 1) pdf.rect(startX, rowY, tableWidth, rowHeight).fill(LIGHT);
    if (row.__highlight) pdf.rect(startX, rowY, tableWidth, rowHeight).fill("#FEF3C7");
    pdf.fontSize(fontSize).font("Helvetica");
    cols.forEach((col) => {
      const value = String(row[col.key] ?? "-");
      pdf.fillColor(col.colorKey && row[col.colorKey] ? row[col.colorKey] : SLATE)
        .text(value, x + 3, rowY + 5, cellOptions(col));
      x += col.width;
    });
    pdf.y = rowY + rowHeight;
  });
  pdfResetX(pdf);
  pdf.moveDown(0.4);
}

const DAILY_COLUMNS = [
  { key: "fecha", label: "Fecha", width: 55 },
  { key: "entradaReal", label: "Entrada Real", width: 45 },
  { key: "entradaRegularizada", label: "Entrada Reg.", width: 45 },
  { key: "inicioOperativo", label: "Inicio Oper.", width: 48 },
  { key: "inicioTeletrabajo", label: "Inicio TT", width: 42 },
  { key: "almuerzoReal", label: "Almuerzo Real", width: 62 },
  { key: "almuerzoOperativo", label: "Almuerzo Oper.", width: 62 },
  { key: "almuerzoTeletrabajo", label: "Almuerzo TT", width: 62 },
  { key: "almuerzoRegularizado", label: "Almuerzo Reg.", width: 62 },
  { key: "regresoOperativo", label: "Regreso Oper.", width: 48 },
  { key: "cierreTeletrabajo", label: "Cierre TT", width: 42 },
  { key: "salidaReal", label: "Salida Real", width: 45 },
  { key: "salidaRegularizada", label: "Salida Reg.", width: 45 },
  { key: "totalTrabajado", label: "Total horas", width: 62, align: "right" },
  { key: "tipo", label: "Tipo", width: 42 },
  { key: "dobleMarcacion", label: "Doble Marc.", width: 42, colorKey: "__dobleColor" },
  { key: "extra", label: "Extra real", width: 58, align: "right" },
  { key: "permiso", label: "Permiso/Vac.", width: 100 },
];

function buildPdfRow(d) {
  return {
    fecha: d.fecha,
    entradaReal: d.entradaReal,
    entradaRegularizada: d.entradaRegularizada,
    inicioOperativo: d.inicioOperativo,
    inicioTeletrabajo: d.inicioTeletrabajo,
    almuerzoReal: d.almuerzoRealEntrada !== "-" || d.almuerzoRealSalida !== "-"
      ? `${d.almuerzoRealEntrada}-${d.almuerzoRealSalida}` : "-",
    almuerzoOperativo: d.almuerzoOperativoEntrada !== "-" || d.almuerzoOperativoSalida !== "-"
      ? `${d.almuerzoOperativoEntrada}-${d.almuerzoOperativoSalida}` : "-",
    almuerzoTeletrabajo: d.almuerzoTeletrabajoSalida !== "-" || d.almuerzoTeletrabajoRegreso !== "-"
      ? `${d.almuerzoTeletrabajoSalida}-${d.almuerzoTeletrabajoRegreso}` : "-",
    almuerzoRegularizado: d.almuerzoRegularizadoEntrada !== "-" || d.almuerzoRegularizadoSalida !== "-"
      ? `${d.almuerzoRegularizadoEntrada}-${d.almuerzoRegularizadoSalida}` : "-",
    regresoOperativo: d.regresoOperativo,
    cierreTeletrabajo: d.cierreTeletrabajo,
    salidaReal: d.salidaReal,
    salidaRegularizada: d.salidaRegularizada,
    totalTrabajado: d.totalTrabajado,
    tipo: d.tipo,
    dobleMarcacion: d.dobleMarcacion ? "Si" : "-",
    __dobleColor: d.dobleMarcacion ? AMBER : undefined,
    extra: d.extraDuracion,
    permiso: d.permiso || "-",
    __highlight: d.dobleMarcacion,
  };
}

function buildPdfBuffer({ collaborators, periodLabel }) {
  const pdf = new PDFDocument({ margin: 36, size: "A4", layout: "landscape" });
  const generatedAt = new Date().toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" });
  const monthlyExtraSeconds = collaborators.reduce(
    (sum, collaborator) => sum + Number(collaborator.totalExtraSegundos || 0),
    0
  );

  drawBrandHeader(pdf, `Reporte mensual de asistencia — ${periodLabel} — generado ${generatedAt}`);
  pdf.fontSize(13).font("Helvetica-Bold").fillColor(NAVY).text("Resumen general");
  pdf.moveDown(0.3);
  pdf
    .fontSize(10)
    .font("Helvetica-Bold")
    .fillColor(NAVY)
    .text(`Total mensual de extras reales: ${toDurationLabel(monthlyExtraSeconds)}`);
  pdf.moveDown(0.4);
  pdfTable(pdf, {
    columns: [
      { key: "fullname", label: "Colaborador", width: 190 },
      { key: "department_name", label: "Departamento", width: 130 },
      { key: "days", label: "Dias c/registro", width: 80, align: "right" },
      { key: "totalHours", label: "Total horas", width: 100, align: "right" },
      { key: "extra", label: "Extra real", width: 100, align: "right" },
      { key: "doble", label: "Dias doble marc.", width: 90, align: "right" },
      { key: "timeoff", label: "Permisos/Vac.", width: 80, align: "right" },
    ],
    rows: collaborators.map((c) => ({
      fullname: c.fullname,
      department_name: c.department_name,
      days: c.days.length,
      totalHours: toDurationLabel(c.totalTrabajadoSegundos),
      extra: toDurationLabel(c.totalExtraSegundos),
      doble: c.doubleMarkDays,
      timeoff: c.timeOffDays,
    })),
    emptyLabel: "No hay colaboradores con registros en el periodo.",
  });

  collaborators.forEach((c) => {
    pdf.addPage();
    drawBrandHeader(pdf, `Reporte mensual de asistencia — ${periodLabel}`);
    pdf.fontSize(13).font("Helvetica-Bold").fillColor(NAVY).text(c.fullname);
    pdf.fontSize(9).font("Helvetica").fillColor(MUTED).text(c.department_name);
    pdf.moveDown(0.2);
    pdf.fontSize(9).font("Helvetica").fillColor(SLATE).text(
      `Dias con registro: ${c.days.length}  |  Total horas: ${toDurationLabel(c.totalTrabajadoSegundos)}  |  Extra real: ${toDurationLabel(c.totalExtraSegundos)}  |  Dias con doble marcacion: ${c.doubleMarkDays}  |  Permisos/vacaciones: ${c.timeOffDays}`
    );
    pdf.moveDown(0.4);

    pdfTable(pdf, {
      columns: DAILY_COLUMNS,
      rows: c.days.map(buildPdfRow),
      emptyLabel: "Sin registros en el periodo.",
      fontSize: 7,
    });
  });

  return streamPdfToBuffer(pdf);
}

// ── Excel ────────────────────────────────────────────────────────────────

function sanitizeSheetName(name, usedNames) {
  const clean = String(name || "Colaborador").replace(/[\\/*?:[\]]/g, " ").replace(/\s+/g, " ").trim() || "Colaborador";
  // Cortar en palabra completa: "ORTIZ EUGENIO RAFAEL ALEJAND" confunde.
  let base = clean;
  if (base.length > 26) base = base.slice(0, 26).replace(/\s+\S*$/, "") || clean.slice(0, 26);
  let candidate = base;
  let i = 2;
  while (usedNames.has(candidate)) {
    candidate = `${base} (${i})`.slice(0, 31);
    i += 1;
  }
  usedNames.add(candidate);
  return candidate;
}

// ── Excel ────────────────────────────────────────────────────────────────
// Todas las horas van como numero de Excel con formato [h]:mm:ss: se ven igual en todo el libro y se pueden sumar.

const RATE_SHORT = {
  S50: "50 % (L-V hasta 24:00)",
  S100: "100 % (L-V 00:00-06:00)",
  E100: "100 % (sabado/domingo)",
  F100: "100 % (feriado)",
};
const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miercoles", "Jueves", "Viernes", "Sabado"];
const weekdayOf = (dateKey) => WEEKDAYS[new Date(`${normalizeDateKey(dateKey)}T12:00:00Z`).getUTCDay()] || "";
const rateLabel = (rate) => String(rate || "")
  .replace(/S50|S100|E100|F100/g, (code) => RATE_SHORT[code])
  .replace(" (solo KPI)", "");
const pairLabel = (a, b) => (a !== "-" || b !== "-" ? `${a} - ${b}` : "-");

// columns: [{ label, key, width, hours }] - hours = valor en segundos que se escribe como duracion.
function sheetFromRows(columns, rows) {
  const sheet = XLSX.utils.aoa_to_sheet([
    columns.map((c) => c.label),
    ...rows.map((row) => columns.map((c) => (c.hours ? "" : row[c.key] ?? ""))),
  ]);
  rows.forEach((row, r) => columns.forEach((c, col) => {
    if (!c.hours) return;
    const seconds = Number(row[c.key]);
    if (row[c.key] === "" || row[c.key] == null || !Number.isFinite(seconds)) return;
    if (!seconds && c.blankZero) return;
    sheet[XLSX.utils.encode_cell({ r: r + 1, c: col })] = { t: "n", v: seconds / 86400, z: "[h]:mm:ss" };
  }));
  sheet["!cols"] = columns.map((c) => ({ wch: c.width || 14 }));
  return sheet;
}

const SUMMARY_COLUMNS = [
  { key: "name", label: "Colaborador", width: 34 },
  { key: "dept", label: "Departamento", width: 22 },
  { key: "days", label: "Dias con registro", width: 10 },
  { key: "worked", label: "Horas trabajadas (marcacion)", width: 14, hours: true },
  { key: "system", label: "(1) Extra por marcacion", width: 14, hours: true },
  { key: "operational", label: "(2) TOTAL horas operacionales extra", width: 16, hours: true },
  { key: "telework", label: "(3) TOTAL horas teletrabajo", width: 14, hours: true },
  { key: "gross", label: "(4) Extra total = 1+2+3", width: 14, hours: true },
  { key: "kpi", label: "(5) Otras ciudades: solo KPI, no se paga", width: 18, hours: true },
  { key: "S50", label: "(6) Se paga 50 % - L-V hasta 24:00", width: 16, hours: true },
  { key: "S100", label: "(7) Se paga 100 % - L-V 00:00 a 06:00", width: 16, hours: true },
  { key: "E100", label: "(8) Se paga 100 % - sabado y domingo", width: 16, hours: true },
  { key: "F100", label: "(9) Se paga 100 % - feriado", width: 14, hours: true },
  { key: "late", label: "(10) Atrasos no justificados (se descuentan)", width: 18, hours: true },
  { key: "payable", label: "(11) TOTAL A PAGAR = 6+7+8+9-10", width: 16, hours: true },
  { key: "net", label: "(12) Extra para KPI = 4-10", width: 14, hours: true },
  { key: "timeOff", label: "Dias con permiso o vacacion", width: 12 },
];

function summaryRowOf(c) {
  const ot = c.overtime || {};
  const byRate = ot.byRate || {};
  const system = Number(ot.systemSeconds || 0);
  const operational = Number(ot.operationalSeconds || 0);
  const telework = Number(ot.teleworkSeconds || 0);
  return {
    name: c.fullname,
    dept: c.department_name,
    days: c.days.length,
    worked: c.totalTrabajadoSegundos || 0,
    system,
    operational,
    telework,
    gross: system + operational + telework,
    kpi: Number(ot.kpiOnlySeconds || 0),
    S50: Number(byRate.S50 || 0),
    S100: Number(byRate.S100 || 0),
    E100: Number(byRate.E100 || 0),
    F100: Number(byRate.F100 || 0),
    late: Number(ot.lateSeconds || 0),
    payable: Number(ot.payableSeconds || 0),
    net: Number(c.totalExtraSegundos || 0),
    timeOff: c.timeOffDays || 0,
  };
}

const RECORD_COLUMNS = [
  { key: "name", label: "Colaborador", width: 30 },
  { key: "date", label: "Fecha", width: 11 },
  { key: "weekday", label: "Dia", width: 10 },
  { key: "dayType", label: "Tipo de dia", width: 13 },
  { key: "origin", label: "Origen", width: 18 },
  { key: "entry", label: "Desde", width: 7 },
  { key: "exit", label: "Hasta", width: 7 },
  { key: "continued", label: "Viene del dia anterior", width: 22 },
  { key: "kind", label: "Tipo de salida", width: 20 },
  { key: "basis", label: "Destino o motivo", width: 30 },
  { key: "city", label: "Ciudad", width: 14 },
  { key: "extra", label: "Horas extra", width: 11, hours: true },
  { key: "rate", label: "Recargo", width: 26 },
  { key: "paid", label: "Se paga", width: 26 },
];

const OPEN_EXIT_COLUMNS = [
  { key: "name", label: "Colaborador", width: 30 },
  { key: "date", label: "Fecha", width: 11 },
  { key: "entry", label: "Salio", width: 7 },
  { key: "exit", label: "Regreso registrado", width: 20 },
  { key: "duration", label: "Duracion", width: 10 },
  { key: "kind", label: "Tipo de salida", width: 20 },
  { key: "basis", label: "Destino o motivo", width: 30 },
  { key: "reason", label: "Por que no se suma", width: 60 },
];

const DAY_COLUMNS = [
  { key: "date", label: "Fecha", width: 11 },
  { key: "weekday", label: "Dia", width: 10 },
  { key: "dayType", label: "Tipo de dia", width: 13 },
  { key: "kind", label: "Jornada", width: 30 },
  { key: "entry", label: "Entrada", width: 8 },
  { key: "lunch", label: "Almuerzo", width: 14 },
  { key: "exit", label: "Salida", width: 8 },
  { key: "worked", label: "Horas trabajadas", width: 11, hours: true, blankZero: true },
  { key: "outStart", label: "Salida op. / teletrabajo: desde", width: 14 },
  { key: "outEnd", label: "Salida op. / teletrabajo: hasta", width: 14 },
  { key: "fieldLunch", label: "Almuerzo en campo", width: 14 },
  { key: "city", label: "Ciudad", width: 14 },
  { key: "acta", label: "Horario regularizado (acta F.RH)", width: 30 },
  { key: "double", label: "Doble marcacion", width: 10 },
  { key: "extraSystem", label: "Extra por marcacion", width: 11, hours: true, blankZero: true },
  { key: "extraOperational", label: "Horas operacionales extra", width: 12, hours: true, blankZero: true },
  { key: "extraTelework", label: "Horas teletrabajo", width: 11, hours: true, blankZero: true },
  { key: "extra", label: "Horas extra del dia", width: 11, hours: true, blankZero: true },
  { key: "extraDetail", label: "De donde salen las horas extra", width: 60 },
  { key: "timeOff", label: "Permiso o vacacion", width: 22 },
];

const HOW_TO_READ = [
  ["Reporte mensual de asistencia"],
  [""],
  ["Hojas"],
  ["Resumen", "Una fila por colaborador y el TOTAL al final. Las columnas numeradas se suman en orden."],
  ["Horas extra por registro", "Cada marcacion, salida operacional o teletrabajo que genera horas extra, un renglon por dia."],
  ["Salidas por declarar", "Salidas sin regreso o de mas de 16 h: no se suman hasta que el colaborador las declare."],
  ["Una hoja por colaborador", "Su detalle dia por dia. Clic en el nombre del colaborador en el Resumen para ir a su hoja (o clic derecho en las flechas de las pestanas, abajo a la izquierda, para ver la lista de todas)."],
  [""],
  ["Reglas"],
  ["Horas", "Formato horas:minutos:segundos. Son numeros: se pueden sumar en Excel."],
  ["Medianoche", "Lo que pasa de medianoche cuenta en el dia siguiente (mie 21:00 a jue 03:00 = mie 3 h y jue 3 h)."],
  ["Cada minuto una vez", "Si una salida o teletrabajo se cruza con otra marcacion, el minuto se cuenta una sola vez."],
  ["Recargos", "50 % = lunes a viernes fuera de horario hasta las 24:00; 100 % = lunes a viernes de 00:00 a 06:00, sabado, domingo o feriado (Codigo del Trabajo, art. 55)."],
  ["Otras ciudades", `Las salidas operacionales fuera de ${process.env.OVERTIME_REPORT_BASE_CITY || "Ambato"} cuentan para el KPI pero no se pagan.`],
  ["Atrasos", "Los atrasos no justificados en dia habil se descuentan a hora ordinaria del total a pagar."],
  ["Limite de 16 h", "Una salida de mas de 16 h no se suma (pasa a 'Salidas por declarar')."],
];

function buildExcelBuffer({ collaborators, periodLabel }) {
  const workbook = XLSX.utils.book_new();
  // Carga diferida: attendanceOvertimeJustification.service requiere este modulo.
  const { dayTypeOf } = require("./attendanceOvertimeJustification.service");
  const dayTypeLabel = (key) => DAY_TYPE_LABELS[dayTypeOf(normalizeDateKey(key))] || "";

  const howTo = XLSX.utils.aoa_to_sheet([[`Reporte mensual de asistencia${periodLabel ? ` - ${periodLabel}` : ""}`], ...HOW_TO_READ.slice(1)]);
  howTo["!cols"] = [{ wch: 26 }, { wch: 120 }];
  XLSX.utils.book_append_sheet(workbook, howTo, "Como leer");

  // Nombres de hoja antes del Resumen: cada colaborador del Resumen enlaza a su hoja
  // (con muchas personas Excel solo muestra las primeras pestanas y parece que faltan hojas).
  const usedNames = new Set(["Como leer", "Resumen", "Horas extra por registro", "Salidas por declarar"]);
  const sheetNames = collaborators.map((c) => sanitizeSheetName(c.fullname, usedNames));
  const summary = collaborators.map(summaryRowOf);
  const total = { name: "TOTAL", dept: "", ...Object.fromEntries(
    SUMMARY_COLUMNS.slice(2).map((c) => [c.key, summary.reduce((sum, row) => sum + Number(row[c.key] || 0), 0)])
  ) };
  const summarySheet = summary.length
    ? sheetFromRows(SUMMARY_COLUMNS, [...summary, total])
    : XLSX.utils.aoa_to_sheet([["No hay colaboradores con registros en el periodo"]]);
  sheetNames.forEach((name, i) => {
    const cell = summarySheet[XLSX.utils.encode_cell({ r: i + 1, c: 0 })];
    if (cell) cell.l = { Target: `#'${name.replace(/'/g, "''")}'!A1`, Tooltip: "Ver el detalle por dia" };
  });
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Resumen");

  const records = [];
  const openExits = [];
  collaborators.forEach((c) => {
    (c.overtime?.rows || []).filter((r) => r.extraSeconds > 0).forEach((r) => {
      const isAttendance = r.section === "marcacion";
      records.push({
        name: c.fullname,
        date: fmtDate(r.key),
        weekday: weekdayOf(r.key),
        dayType: DAY_TYPE_LABELS[r.dayType] || dayTypeLabel(r.key),
        origin: SECTION_LABELS[r.section],
        entry: r.entry,
        exit: r.exit,
        continued: r.continued ? `Si, empezo el ${fmtDate(r.startedOn)}` : "",
        kind: isAttendance || r.section === "teletrabajo" ? "" : r.kind,
        basis: isAttendance || r.section === "teletrabajo" ? "" : r.basis,
        city: r.city || "",
        extra: r.extraSeconds,
        rate: rateLabel(r.rate),
        paid: r.kpiOnlySeconds ? "No: otra ciudad, solo KPI" : "Si",
      });
    });
    (c.overtime?.openExits || []).forEach((o) => openExits.push({
      name: c.fullname,
      date: fmtDate(o.key),
      entry: o.entry,
      exit: o.exit,
      duration: o.duration,
      kind: o.kind,
      basis: o.basis,
      reason: o.exit !== "Sin regreso" ? "Dura mas de 16 h: declarar las horas reales" : "No registro el regreso: declarar las horas reales",
    }));
  });
  XLSX.utils.book_append_sheet(
    workbook,
    records.length ? sheetFromRows(RECORD_COLUMNS, records) : XLSX.utils.aoa_to_sheet([["Sin horas extras en el periodo"]]),
    "Horas extra por registro"
  );
  XLSX.utils.book_append_sheet(
    workbook,
    openExits.length ? sheetFromRows(OPEN_EXIT_COLUMNS, openExits) : XLSX.utils.aoa_to_sheet([["No hay salidas por declarar"]]),
    "Salidas por declarar"
  );

  collaborators.forEach((c, index) => {
    const rows = c.days.map((d) => ({
      date: d.fecha,
      weekday: weekdayOf(d.fechaKey),
      dayType: dayTypeLabel(d.fechaKey),
      kind: d.tipo,
      entry: d.entradaReal,
      lunch: pairLabel(d.almuerzoRealEntrada, d.almuerzoRealSalida),
      exit: d.salidaReal,
      worked: d.totalTrabajadoSegundos,
      outStart: d.esTeletrabajo ? d.inicioTeletrabajo : d.inicioOperativo,
      outEnd: d.esTeletrabajo ? d.cierreTeletrabajo : d.regresoOperativo,
      fieldLunch: pairLabel(d.almuerzoOperativoEntrada, d.almuerzoOperativoSalida),
      city: d.ciudad,
      acta: [pairLabel(d.entradaRegularizada, d.almuerzoRegularizadoEntrada), pairLabel(d.almuerzoRegularizadoSalida, d.salidaRegularizada)]
        .filter((v) => v !== "-").join(" / ") || "-",
      double: d.dobleMarcacion ? "Si" : "No",
      extraSystem: d.extraMarcacion || 0,
      extraOperational: d.extraSalidas || 0,
      extraTelework: d.extraTeletrabajo || 0,
      extra: d.extraSegundos,
      extraDetail: d.registrosExtra,
      timeOff: d.permiso || "",
    }));
    // Fila TOTAL: los totales del mes salen de la regla unica (incluye dias sin marcacion, p. ej. teletrabajo en fin de semana).
    const ot = c.overtime || {};
    const totalRow = {
      date: "TOTAL", worked: c.totalTrabajadoSegundos || 0,
      extraSystem: Number(ot.systemSeconds || 0), extraOperational: Number(ot.operationalSeconds || 0),
      extraTelework: Number(ot.teleworkSeconds || 0),
      extra: Number(ot.systemSeconds || 0) + Number(ot.operationalSeconds || 0) + Number(ot.teleworkSeconds || 0),
    };
    XLSX.utils.book_append_sheet(
      workbook,
      rows.length ? sheetFromRows(DAY_COLUMNS, [...rows, totalRow]) : XLSX.utils.aoa_to_sheet([["Sin registros en el periodo"]]),
      sheetNames[index]
    );
  });

  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
}

// ── entrypoint ───────────────────────────────────────────────────────────

async function generateMonthlyAttendanceReportBuffer({ start, end, userIds, requesterId, periodLabel, format = "pdf" }) {
  const { collaborators } = await fetchMonthlyReportData({ start, end, userIds, requesterId });
  const normalizedFormat = String(format || "pdf").toLowerCase() === "excel" ? "excel" : "pdf";

  const buffer = normalizedFormat === "excel"
    ? await buildExcelBuffer({ collaborators, periodLabel })
    : await buildPdfBuffer({ collaborators, periodLabel });

  const hashSha256 = computeSha256HexFromBuffer(buffer);
  return {
    buffer,
    hashSha256,
    hashAlgorithm: HASH_ALGORITHM || "SHA-256",
    format: normalizedFormat,
    contentType: normalizedFormat === "excel"
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "application/pdf",
    fileExt: normalizedFormat === "excel" ? "xlsx" : "pdf",
  };
}

module.exports = {
  generateMonthlyAttendanceReportBuffer,
  // Reutilizados por attendanceOvertimeJustification.service.js
  pdfHelpers: { drawBrandHeader, pdfEnsureSpace, pdfResetX, pdfTable, streamPdfToBuffer, toDurationLabel },
  isTelework,
  __private: {
    buildDayRecord,
    fetchMonthlyReportData,
    buildExcelBuffer,
    calculateWorkedSecondsFromRealMarks,
    hasDoubleMarking,
    isOperational,
    isTelework,
    toDurationLabel,
  },
};
