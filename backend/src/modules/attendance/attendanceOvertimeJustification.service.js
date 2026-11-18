const PDFDocument = require("pdfkit");
const db = require("../../config/db");
const logger = require("../../config/logger");
const { pdfHelpers } = require("./attendanceMonthlyReport.service");
const { describeAction } = require("./attendanceOvertimeActivities");

const { drawBrandHeader, pdfEnsureSpace, pdfResetX, pdfTable, streamPdfToBuffer } = pdfHelpers;

const NAVY = "#0F172A";
const SLATE = "#334155";
const MUTED = "#94A3B8";

const TIMEZONE = "America/Guayaquil";
// ponytail: Ecuador es UTC-5 fijo (sin horario de verano); si cambia, usar Intl con TIMEZONE.
const EC_OFFSET_MS = -5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const OPERATIONAL_TYPES = ["operacion_campo", "operacion_de_campo", "salida_oficina", "viaje", "campo"];
const MIN_EXCEPTION_SECONDS = 60; // registros abiertos y cerrados en segundos = pruebas del flujo
const MAX_EXIT_SECONDS = 16 * 60 * 60;
const LATE_TOLERANCE_MINUTES = 6; // misma tolerancia que attendance.controller.js
const WEEKDAYS = ["Dom", "Lun", "Mar", "Mie", "Jue", "Vie", "Sab"];
// No describen trabajo tecnico: la marcacion misma, ruido del sistema, inicios de sesion y carga automatica del dashboard.
const NON_WORK_MODULES = ["attendance", "notifications", "auth", "dashboard"];
const HEADER_BAR = "#1E293B";
const LIGHT = "#F8FAFC";

function parseClockMinutes(value, fallback) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || "").trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : fallback;
}

const WORKDAY_START_MIN = parseClockMinutes(process.env.ATTENDANCE_WORKING_DAY_START, 9 * 60);
const WORKDAY_END_MIN = parseClockMinutes(process.env.ATTENDANCE_WORKING_DAY_END, 18 * 60);

// Devuelve un Date cuyos getters UTC dan el "reloj de pared" de Ecuador.
const toEc = (value) => new Date(new Date(value).getTime() + EC_OFFSET_MS);
const dayKeyOf = (value) => toEc(value).toISOString().slice(0, 10);
const hhmm = (value) => (value ? toEc(value).toISOString().slice(11, 16) : "-");
const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

function hoursLabel(seconds) {
  const minutes = Math.round(Number(seconds || 0) / 60);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

const decimalHours = (seconds) => (Number(seconds || 0) / 3600).toFixed(2).replace(".", ",");

function dayLabel(dayKey) {
  const d = new Date(`${dayKey}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]} ${dayKey.slice(8, 10)}/${dayKey.slice(5, 7)}`;
}

// Segundos del intervalo [start, end) que caen fuera de la jornada de lunes a viernes.
// Sabados y domingos cuentan completos.
function offHoursSeconds(start, end) {
  if (!start || !end) return 0;
  const s = toEc(start).getTime();
  const e = toEc(end).getTime();
  if (!(e > s)) return 0;
  let insideMs = 0;
  for (let t = Math.floor(s / DAY_MS) * DAY_MS; t < e; t += DAY_MS) {
    const dow = new Date(t).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const workStart = t + WORKDAY_START_MIN * 60000;
    const workEnd = t + WORKDAY_END_MIN * 60000;
    insideMs += Math.max(0, Math.min(e, workEnd) - Math.max(s, workStart));
  }
  return Math.round((e - s - insideMs) / 1000);
}

const isOffHours = (value) => offHoursSeconds(value, new Date(new Date(value).getTime() + 1000)) > 0;

function resolvePeriod({ year, month }) {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || y < 2020 || y > 2100 || !Number.isInteger(m) || m < 1 || m > 12) {
    const err = new Error("Periodo invalido: year (2020-2100) y month (1-12) son requeridos");
    err.status = 400;
    throw err;
  }
  const pad = (n) => String(n).padStart(2, "0");
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  const label = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("es-EC", { month: "long", year: "numeric", timeZone: "UTC" });
  // from/to cubren el mes calendario completo: 00:00 del dia 1 hasta 00:00 del dia 1 siguiente (hora Ecuador).
  return { year: y, month: m, from: `${y}-${pad(m)}-01`, to: `${next.y}-${pad(next.m)}-01`, label, key: `${y}-${pad(m)}` };
}

async function fetchReportData({ email, period }) {
  const userResult = await db.query("SELECT id, fullname, email FROM users WHERE LOWER(email) = LOWER($1)", [email]);
  if (userResult.rows.length !== 1) {
    const err = new Error(`No se encontro un unico usuario con correo ${email}`);
    err.status = 404;
    throw err;
  }
  const user = userResult.rows[0];
  const params = [user.id, period.from, period.to];

  const tsRange = (col) =>
    `${col} >= ($2::timestamp AT TIME ZONE '${TIMEZONE}') AND ${col} < ($3::timestamp AT TIME ZONE '${TIMEZONE}')`;

  // Las visitas distinguen "salida por prospecto/cliente" de otros motivos; si la tabla falla no se rompe el informe.
  const visitsParams = [period.from, period.to, user.email];
  const visitsRange = (col) =>
    `${col} >= ($1::timestamp AT TIME ZONE '${TIMEZONE}') AND ${col} < ($2::timestamp AT TIME ZONE '${TIMEZONE}')`;
  const optional = (promise) => promise.catch((error) => {
    logger.warn({ err: error }, "[OVERTIME REPORT] No se pudieron leer las visitas; se omite la clasificacion por visita");
    return { rows: [] };
  });

  const [attendance, exceptions, closures, lateJustified, actions, prospectVisits, clientVisits] = await Promise.all([
    db.query(
      `SELECT to_char(date, 'YYYY-MM-DD') AS day, entry_time, lunch_start_time, lunch_end_time, exit_time, overtime_hours
         FROM user_attendance_records
        WHERE user_id = $1 AND date >= $2::date AND date < $3::date
        ORDER BY date`,
      params
    ),
    db.query(
      `SELECT to_char(date, 'YYYY-MM-DD') AS day, start_time, return_time, operational_category,
              operational_destination_label, operational_destination_city
         FROM attendance_exceptions
        WHERE user_id = $1 AND date >= $2::date AND date < $3::date
          AND LOWER(COALESCE(type, '')) = ANY($4::text[])
        ORDER BY start_time`,
      [...params, OPERATIONAL_TYPES]
    ),
    db.query(
      `SELECT e.created_at, t.code, t.title
         FROM support_ticket_events e
         JOIN support_tickets t ON t.id = e.ticket_id
        WHERE e.actor_user_id = $1 AND e.new_status IN ('resuelto', 'cerrado') AND ${tsRange("e.created_at")}
        ORDER BY e.created_at`,
      params
    ),
    db.query(
      `SELECT to_char(attendance_date, 'YYYY-MM-DD') AS day
         FROM attendance_late_justifications
        WHERE user_id = $1 AND attendance_date >= $2::date AND attendance_date < $3::date
          AND LOWER(COALESCE(status, 'approved')) IN ('approved', 'aprobado')`,
      params
    ),
    // auditoria.logs.fecha es timestamp sin zona guardado en UTC
    db.query(
      `SELECT (fecha AT TIME ZONE 'UTC') AS ts, modulo, accion, descripcion, datos_nuevos
         FROM auditoria.logs
        WHERE usuario_id = $1 AND ${tsRange("(fecha AT TIME ZONE 'UTC')")}
          AND NOT (modulo = ANY($4::text[]))
        ORDER BY fecha`,
      [...params, NON_WORK_MODULES]
    ),
    optional(db.query(
      `SELECT check_in_time, check_out_time, prospect_name
         FROM prospect_visits
        WHERE LOWER(user_email) = LOWER($3) AND ${visitsRange("check_in_time")}
        ORDER BY check_in_time`,
      visitsParams
    )),
    optional(db.query(
      `SELECT hora_entrada, hora_salida, client_request_id
         FROM client_visit_logs
        WHERE LOWER(user_email) = LOWER($3) AND ${visitsRange("hora_entrada")}
        ORDER BY hora_entrada`,
      visitsParams
    )),
  ]);

  return {
    user,
    prospectVisits: prospectVisits.rows,
    clientVisits: clientVisits.rows,
    attendance: attendance.rows,
    exceptions: exceptions.rows,
    closures: closures.rows,
    actions: actions.rows,
    lateJustifiedDays: lateJustified.rows.map((row) => row.day),
  };
}

// Contabiliza las horas extras dia por dia en dos grupos y descuenta atrasos no justificados:
//  - "sistema": dias de jornada normal; la hora extra sale de las marcaciones de asistencia.
//  - "declarada": dias con salida operacional o teletrabajo registrada por el colaborador; se
//    contabiliza por el registro mismo, aunque no haya otra evidencia en el sistema.
// La justificacion tecnica de cada dia sale de lo que el sistema registra: tickets resueltos o
// cerrados y modulos con actividad fuera de jornada.
const OTHER_REASON_LABELS = {
  reunion: "reunion",
  banco: "banco",
  ministerio: "ministerio",
  proveedor: "proveedor",
  gestion_oficina: "gestion operativa",
  otro: "sin especificar",
};
const KIND_TELEWORK = "Teletrabajo";
const KIND_PROSPECT = "Visita a prospecto";
const KIND_CLIENT = "Visita a cliente";
const KIND_NO_VISIT = "Salida operacional sin visita registrada";

// Tipo de la salida: teletrabajo, visita a prospecto/cliente (segun las visitas registradas durante la
// salida) u otro motivo (categoria elegida por el colaborador).
function classifyExit(exit, { prospectVisits = [], clientVisits = [] } = {}) {
  const category = String(exit.operational_category || "").trim().toLowerCase();
  const start = Date.parse(exit.start_time) - 5 * 60000;
  const end = (exit.return_time ? Date.parse(exit.return_time) : start) + 5 * 60000;
  const inside = (value) => { const t = Date.parse(value); return t >= start && t <= end; };
  const prospects = prospectVisits.filter((v) => inside(v.check_in_time));
  const clients = clientVisits.filter((v) => inside(v.hora_entrada));

  if (category === "teletrabajo") return { kind: KIND_TELEWORK, visits: [] };
  if (category === "cliente" || clients.length) return { kind: KIND_CLIENT, visits: clients.map((v) => `cliente #${v.client_request_id}`) };
  if (prospects.length) return { kind: KIND_PROSPECT, visits: prospects.map((v) => v.prospect_name).filter(Boolean) };
  if (OTHER_REASON_LABELS[category]) return { kind: `Otro motivo: ${OTHER_REASON_LABELS[category]}`, visits: [] };
  return { kind: KIND_NO_VISIT, visits: [] };
}

function buildReportModel({ attendance = [], exceptions = [], closures = [], actions = [], lateJustifiedDays = [], prospectVisits = [], clientVisits = [] }) {
  const lateJustified = new Set(lateJustifiedDays);
  const visits = { prospectVisits, clientVisits };
  const days = new Map();
  const dayOf = (key) => {
    if (!days.has(key)) days.set(key, { key, att: {}, exits: [], openExits: [], hadExit: false, tickets: [], activities: new Map() });
    return days.get(key);
  };
  const notes = [];
  const note = (key, text) => notes.push({ key, text: `${dayLabel(key)}: ${text}` });

  attendance.forEach((row) => { dayOf(row.day).att = row; });

  exceptions.forEach((row) => {
    const seconds = row.start_time && row.return_time
      ? (new Date(row.return_time).getTime() - new Date(row.start_time).getTime()) / 1000
      : 0;
    if (seconds < MIN_EXCEPTION_SECONDS) return;
    const day = dayOf(row.day);
    day.hadExit = true;
    // Una salida de mas de 16 h se olvido abierta: su duracion no es determinable y no se suma.
    if (seconds > MAX_EXIT_SECONDS) {
      note(row.day, `salida operacional abierta hasta ${dayLabel(dayKeyOf(row.return_time))} ${hhmm(row.return_time)}; no se suma.`);
      // Cada dia que cubre la salida abierta muestra su tipo, aunque no se sume.
      for (let t = Date.parse(row.start_time); t <= Date.parse(row.return_time); t += DAY_MS) {
        dayOf(dayKeyOf(new Date(t))).openExits.push({ ...row, ...classifyExit(row, visits) });
      }
      return;
    }
    if (dayKeyOf(row.start_time) !== dayKeyOf(row.return_time)) {
      note(row.day, `la salida operacional se cerro el ${dayLabel(dayKeyOf(row.return_time))} a las ${hhmm(row.return_time)}.`);
    }
    day.exits.push({ ...row, ...classifyExit(row, visits), offSeconds: offHoursSeconds(row.start_time, row.return_time) });
  });

  closures.forEach((row) => {
    const day = days.get(dayKeyOf(row.created_at));
    if (day) day.tickets.push({ ...row, off: isOffHours(row.created_at) });
  });
  actions.filter((row) => isOffHours(row.ts)).forEach((row) => {
    const day = days.get(dayKeyOf(row.ts));
    if (!day) return;
    const activity = describeAction(row);
    if (!activity) return;
    const item = day.activities.get(activity.label) || { label: activity.label, first: row.ts, last: row.ts, phrases: new Map() };
    item.last = row.ts;
    item.phrases.set(activity.text, (item.phrases.get(activity.text) || 0) + 1);
    day.activities.set(activity.label, item);
  });

  const rows = [];
  const totals = { systemSeconds: 0, systemDays: 0, declaredSeconds: 0, declaredDays: 0, lateSeconds: 0, lateDays: 0, netSeconds: 0, byKind: new Map() };

  [...days.values()].sort((a, b) => a.key.localeCompare(b.key)).forEach((day) => {
    const { att } = day;
    const systemSeconds = Math.round(Number(att.overtime_hours || 0) * 3600);
    const exitOffSeconds = day.exits.reduce((sum, exit) => sum + exit.offSeconds, 0);
    // Si asistencia ya calculo hora extra ese dia, la salida operacional no se suma otra vez.
    const extraSeconds = systemSeconds > 0 ? systemSeconds : exitOffSeconds;
    const declared = day.exits.length > 0;

    // Atraso: misma regla del sistema (L-V, tolerancia, sin justificacion aprobada, sin salida operacional ese dia).
    let lateSeconds = 0;
    const weekday = new Date(`${day.key}T00:00:00Z`).getUTCDay();
    if (att.entry_time && weekday >= 1 && weekday <= 5 && !day.hadExit && !lateJustified.has(day.key) && dayKeyOf(att.entry_time) === day.key) {
      const entry = toEc(att.entry_time);
      const lateMinutes = entry.getUTCHours() * 60 + entry.getUTCMinutes() - WORKDAY_START_MIN;
      if (lateMinutes > LATE_TOLERANCE_MINUTES) lateSeconds = lateMinutes * 60;
    }

    if (!extraSeconds && !lateSeconds) return;

    if (extraSeconds > 0 && declared) {
      totals.declaredSeconds += extraSeconds;
      totals.declaredDays += 1;
      // El extra del dia se reparte entre los tipos de salida segun lo que cada una pasa fuera de jornada.
      const kinds = [...new Set(day.exits.map((e) => e.kind))];
      const weights = kinds.map((k) => day.exits.filter((e) => e.kind === k).reduce((s, e) => s + e.offSeconds, 0));
      const weightSum = weights.reduce((a, b) => a + b, 0);
      let left = extraSeconds;
      kinds.forEach((kind, i) => {
        const part = i === kinds.length - 1 ? left : Math.round(extraSeconds * (weightSum ? weights[i] / weightSum : 1 / kinds.length));
        left -= part;
        const entry = totals.byKind.get(kind) || { seconds: 0, days: 0 };
        entry.seconds += part;
        entry.days += 1;
        totals.byKind.set(kind, entry);
      });
    }
    if (extraSeconds > 0 && !declared) { totals.systemSeconds += extraSeconds; totals.systemDays += 1; }
    if (lateSeconds > 0) { totals.lateSeconds += lateSeconds; totals.lateDays += 1; }

    if (extraSeconds > 0 && !declared && att.lunch_start_time && att.lunch_end_time && hhmm(att.lunch_start_time) === hhmm(att.lunch_end_time)) {
      note(day.key, "almuerzo sin tiempo marcado; la hora extra no descuenta almuerzo.");
    }

    // En dias declarados sin calculo de asistencia, el horario util es el de la salida operacional.
    const useExitTimes = declared && !systemSeconds;
    const first = day.exits[0] || {};
    const last = day.exits[day.exits.length - 1] || {};
    const closesOtherDay = useExitTimes && dayKeyOf(last.return_time) !== day.key;
    let basis = "Marcacion de asistencia";
    if (declared) {
      basis = [...new Set(day.exits.map((e) => [e.operational_destination_label, e.operational_destination_city].filter(Boolean).join(", ") || e.kind))].join("; ");
    }
    // Tipo de salida del dia; las salidas abiertas (cierre sin registrar) se muestran pero no se suman.
    const kindOf = (exit, open) => (open ? `${exit.kind} (cierre sin registrar, no se suma)` : exit.kind);
    const kind = [...new Set([...day.exits.map((e) => kindOf(e, false)), ...day.openExits.map((e) => kindOf(e, true))])].join(" + ") || "-";

    rows.push({
      key: day.key,
      date: dayLabel(day.key),
      type: extraSeconds ? (declared ? "Declarada" : "Sistema") : "-",
      entry: hhmm(useExitTimes ? first.start_time : att.entry_time),
      exit: `${hhmm(useExitTimes ? last.return_time : att.exit_time)}${closesOtherDay ? " (+1)" : ""}`,
      extra: extraSeconds ? hoursLabel(extraSeconds) : "-",
      late: lateSeconds ? `-${lateSeconds / 60} min` : "-",
      kind,
      basis: extraSeconds ? basis : "Atraso no justificado",
      technical: extraSeconds ? technicalJustification(day) : "-",
      extraSeconds,
      lateSeconds,
      declared,
    });
  });

  totals.netSeconds = Math.max(0, totals.systemSeconds + totals.declaredSeconds - totals.lateSeconds);
  return { rows, totals, notes: notes.sort((a, b) => a.key.localeCompare(b.key)).map((n) => n.text) };
}

function technicalJustification(day) {
  // Hasta 3 tickets con su titulo; el resto se resume.
  const ticketList = (items) => {
    const shown = items.slice(0, 3).map((t) => `${t.code} (${String(t.title || "").replace(/\s+/g, " ").trim()})`).join("; ");
    return items.length > 3 ? `${shown} y ${items.length - 3} mas` : shown;
  };
  const parts = [];
  const offTickets = day.tickets.filter((t) => t.off);
  const dayTickets = day.tickets.filter((t) => !t.off);
  if (offTickets.length) parts.push(`Tickets de soporte cerrados fuera de horario: ${ticketList(offTickets)}.`);
  if (day.activities.size) {
    // Por modulo: "CRM Fam (cambio la etapa de una oportunidad; actualizo una ficha de oportunidad) 08:00-08:43"
    const sentence = (a) => {
      const phrases = [...a.phrases.keys()];
      const text = phrases.slice(0, 2).join("; ") + (phrases.length > 2 ? `; y ${phrases.length - 2} ${phrases.length - 2 === 1 ? "accion mas" : "acciones mas"}` : "");
      const when = hhmm(a.first) === hhmm(a.last) ? hhmm(a.first) : `${hhmm(a.first)}-${hhmm(a.last)}`;
      return `${a.label} (${text}) ${when}`;
    };
    parts.push(`Actividad en el sistema fuera de horario: ${[...day.activities.values()].map(sentence).join("; ")}.`);
  }
  if (dayTickets.length) parts.push(`Tickets de soporte resueltos ese dia: ${ticketList(dayTickets)}.`);
  return parts.join(" ") || "Sin detalle tecnico registrado en el sistema.";
}

// Tabla con filas de alto variable: pdfTable recorta cada celda a una linea y aqui la justificacion necesita varias.
function wrappedTable(pdf, { columns, rows, emptyLabel }) {
  const startX = pdf.page.margins.left;
  const tableWidth = columns.reduce((sum, col) => sum + col.width, 0);
  const cell = (col) => ({ width: col.width - 6, align: col.align || "left" });
  const drawHeader = () => {
    const y = pdf.y;
    pdf.rect(startX, y, tableWidth, 18).fill(HEADER_BAR);
    pdf.fontSize(8).font("Helvetica-Bold").fillColor("#FFFFFF");
    let x = startX;
    columns.forEach((col) => { pdf.text(col.label, x + 3, y + 5, { ...cell(col), lineBreak: false }); x += col.width; });
    pdf.y = y + 18;
  };

  const rowHeight = (row) => {
    pdf.fontSize(8).font("Helvetica");
    return Math.max(...columns.map((col) => pdf.heightOfString(String(row[col.key] ?? "-"), cell(col)))) + 8;
  };
  const bottom = () => pdf.page.height - pdf.page.margins.bottom;

  if (!rows.length) { writeLine(pdf, emptyLabel, { color: MUTED }); return; }
  // El encabezado solo se dibuja si cabe junto con la primera fila; si no, PDFKit abre una pagina por cada etiqueta que no cabe.
  if (pdf.y + 18 + rowHeight(rows[0]) > bottom()) pdf.addPage();
  drawHeader();
  rows.forEach((row, idx) => {
    const height = rowHeight(row);
    if (pdf.y + height > bottom()) { pdf.addPage(); drawHeader(); pdf.fontSize(8).font("Helvetica"); }
    const y = pdf.y;
    if (idx % 2 === 1) pdf.rect(startX, y, tableWidth, height).fill(LIGHT);
    let x = startX;
    columns.forEach((col) => { pdf.fillColor(SLATE).text(String(row[col.key] ?? "-"), x + 3, y + 4, cell(col)); x += col.width; });
    pdf.y = y + height;
  });
  pdfResetX(pdf);
}

function writeLine(pdf, text, { bold = false, color = SLATE, size = 9 } = {}) {
  pdfEnsureSpace(pdf, 16);
  pdfResetX(pdf);
  pdf.fontSize(size).font(bold ? "Helvetica-Bold" : "Helvetica").fillColor(color).text(text);
}

function buildPdfBuffer({ user, period, model }) {
  const pdf = new PDFDocument({ margin: 40, size: "A4", layout: "landscape" });
  const generatedAt = new Date().toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short", timeZone: TIMEZONE });
  const { totals } = model;
  const summaryRow = (concept, seconds, days, sign = "") => ({
    concept,
    hours: seconds ? `${sign}${hoursLabel(seconds)}` : "0h 00m",
    decimal: seconds ? `${sign}${decimalHours(seconds)}` : "0,00",
    days,
  });

  drawBrandHeader(pdf, `Horas extras - ${period.label} - generado ${generatedAt}`);
  writeLine(pdf, user.fullname || user.email, { bold: true, color: NAVY, size: 13 });
  writeLine(pdf, `Mes calendario completo. Jornada: lunes a viernes de ${clock(WORKDAY_START_MIN)} a ${clock(WORKDAY_END_MIN)}.`, { color: MUTED, size: 8 });
  writeLine(pdf, "Sustento: actividad registrada en el sistema con fecha y hora, tickets de soporte, marcaciones de asistencia y cambios del equipo de desarrollo.", { color: MUTED, size: 8 });
  pdf.moveDown(0.6);

  pdfTable(pdf, {
    columns: [
      { key: "concept", label: "Concepto", width: 285 },
      { key: "hours", label: "Horas", width: 80, align: "right" },
      { key: "decimal", label: "Decimal", width: 70, align: "right" },
      { key: "days", label: "Dias", width: 50, align: "right" },
    ],
    rows: [
      summaryRow("Horas extras por sistema (marcacion en jornada normal)", totals.systemSeconds, totals.systemDays),
      summaryRow("Horas extras declaradas (salida operacional o teletrabajo)", totals.declaredSeconds, totals.declaredDays),
      ...[...totals.byKind.entries()]
        .sort((a, b) => b[1].seconds - a[1].seconds)
        .map(([kind, value]) => summaryRow(`     de las cuales: ${kind}`, value.seconds, value.days)),
      summaryRow("Atrasos no justificados", totals.lateSeconds, totals.lateDays, "-"),
      summaryRow("TOTAL NETO", totals.netSeconds, totals.systemDays + totals.declaredDays),
    ],
    emptyLabel: "-",
  });
  pdf.moveDown(0.6);

  pdfEnsureSpace(pdf, 80);
  writeLine(pdf, `Marcaciones normales - ${hoursLabel(totals.systemSeconds)}`, { bold: true, color: NAVY, size: 10 });
  pdf.moveDown(0.2);
  wrappedTable(pdf, {
    columns: [
      { key: "date", label: "Fecha", width: 55 },
      { key: "entry", label: "Entrada", width: 45 },
      { key: "exit", label: "Salida", width: 45 },
      { key: "extra", label: "Extra", width: 50, align: "right" },
      { key: "late", label: "Atraso", width: 50, align: "right" },
      { key: "kind", label: "Salida operacional", width: 110 },
      { key: "technical", label: "Justificacion tecnica", width: 407 },
    ],
    rows: model.rows.filter((row) => !row.declared),
    emptyLabel: "Sin horas extras ni atrasos no justificados en marcaciones normales.",
  });
  pdf.moveDown(0.8);

  pdfEnsureSpace(pdf, 80);
  writeLine(pdf, `Salidas operacionales - ${hoursLabel(totals.declaredSeconds)}`, { bold: true, color: NAVY, size: 10 });
  pdf.moveDown(0.2);
  wrappedTable(pdf, {
    columns: [
      { key: "date", label: "Fecha", width: 55 },
      { key: "entry", label: "Inicio", width: 45 },
      { key: "exit", label: "Cierre", width: 60 },
      { key: "extra", label: "Extra", width: 50, align: "right" },
      { key: "kind", label: "Tipo de salida", width: 100 },
      { key: "basis", label: "Destino / motivo", width: 130 },
      { key: "technical", label: "Justificacion tecnica", width: 322 },
    ],
    rows: model.rows.filter((row) => row.declared),
    emptyLabel: "Sin salidas operacionales con horas extras en el periodo.",
  });

  if (model.notes.length) {
    pdf.moveDown(0.4);
    writeLine(pdf, "Observaciones", { bold: true, color: NAVY, size: 10 });
    model.notes.forEach((text) => writeLine(pdf, `- ${text}`, { size: 8 }));
  }

  if (model.development?.length) {
    pdf.moveDown(0.6);
    writeLine(pdf, "Observacion: horas de desarrollo", { bold: true, color: NAVY, size: 10 });
    model.development.forEach((text) => writeLine(pdf, `- ${text}`, { size: 8 }));
  }

  return streamPdfToBuffer(pdf);
}

const NO_TECHNICAL_DETAIL = "Sin detalle tecnico registrado en el sistema.";

// manualJustifications: { "YYYY-MM-DD": "texto" } declarado por el colaborador; reemplaza el
// "Sin detalle" de ese dia o, si el sistema ya tenia sustento, se agrega a continuacion.
// Antepone: lo ultimo que se agrega queda primero (commits, luego lo declarado, luego lo que registra el sistema).
const withEvidence = (row, text) => {
  row.technical = row.technical === NO_TECHNICAL_DETAIL ? text : `${text} ${row.technical}`;
};

// Cambios de codigo (commits del repositorio) por dia en hora Ecuador, redactados para Talento Humano y Finanzas:
// modulo actualizado y lineas de codigo nuevas, sin terminos tecnicos.
// commits: { "YYYY-MM-DD": [{ time (ISO), changes: [{ path, insertions }], undated?, windowFrom?, editStart?, editEnd? }] }
// Cloud Run no tiene el repositorio: los entrega quien genera el informe (ver scripts/overtime_report_local.js).

// Archivos que no representan trabajo del colaborador: generados, respaldos y copias de despliegue.
const GENERATED_FILE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$|\.map$|(^|\/)(build|dist|node_modules|backups?)\/|^\.codex-deploy|(^|\/)\.claude\//;
// Solo estos archivos cuentan como lineas de codigo; datos (json), documentos y similares no se cuentan.
const CODE_FILE = /\.(js|jsx|ts|tsx|mjs|cjs|css|scss|html|sql|py|ps1|sh|ya?ml)$/i;

const MODULE_NAMES = {
  "business-case": "Business Case",
  "crm-fam": "CRM Fam",
  attendance: "Asistencia",
  permisos: "Permisos",
  vacaciones: "Vacaciones",
  talento: "Talento Humano",
  applicants: "Postulantes",
  "personnel-requests": "Solicitudes de personal",
  "hiring-pipeline": "Proceso de contratacion",
  "ti-assets": "Activos de TI",
  opportunities: "FamSheets",
  comercial: "Comercial",
  clients: "Clientes",
  requests: "Solicitudes",
  finanzas: "Finanzas",
  viaticos: "Viaticos",
  "equipment-purchases": "Compras de equipos",
  "private-purchases": "Compras privadas",
  "signature-workflows": "Firmas de documentos",
  notifications: "Notificaciones",
  "support-tickets": "Tickets de soporte",
  collaborators: "Colaboradores",
  "collab-deliveries": "Entregas a colaboradores",
  servicio: "Servicio tecnico",
  calidad: "Calidad",
  shared: "Funciones compartidas",
  ti: "Activos de TI",
  talento_humano: "Talento Humano",
  gmail: "Correo",
  "gmail-context": "Correo",
  "process-notes": "Notas de proceso",
  "work-management": "Gestion de trabajo",
  backoffice: "Back Office",
  gerencia: "Gerencia",
  operaciones: "Operaciones",
  logistica: "Logistica",
  collab: "Colaboradores",
  capacitaciones: "Capacitaciones",
  trainings: "Capacitaciones",
  "equipment-management": "Gestion de equipos",
  equipment: "Equipos",
  mantenimientos: "Mantenimientos",
  "delivery-ceilings": "Techos de entrega",
  "delivery-requests": "Solicitudes de entrega",
  famdays: "FamDays",
  kickoff: "Kick Off",
  offboarding: "Salida de personal",
  schedules: "Cronogramas",
  tecnico: "Servicio tecnico",
  "technical-applications": "Aplicaciones tecnicas",
  signature: "Firmas de documentos",
  "audit-prep": "Preparacion de auditorias",
  auditoria: "Auditoria",
  inventario: "Inventario",
  dashboard: "Panel principal",
  users: "Usuarios",
  "user-profile": "Perfil de usuario",
  profile: "Perfil de usuario",
  "module-access": "Accesos por modulo",
  "rbac-admin": "Roles y permisos",
  "suggestion-box": "Buzon de sugerencias",
  pasantes: "Pasantes",
};
const titleCase = (text) => String(text).replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());

// Nombre del modulo del sistema (el mismo para backend y pantallas) al que pertenece un archivo.
function moduleOfFile(file) {
  const parts = String(file).split("/");
  const area = parts[0] === "backend" ? "backend" : parts[0] === "spi_front" ? "front" : null;
  if (area && parts[1] === "src" && parts[2] === "modules" && parts[3]) return MODULE_NAMES[parts[3]] || titleCase(parts[3]);
  if (area === "backend" && parts[1] === "migrations") return "Base de datos";
  return "Base general del sistema";
}

const thousands = (n) => Number(n).toLocaleString("es-EC");

function countCodeLines(changes = []) {
  return changes
    .filter((c) => !GENERATED_FILE.test(c.path) && CODE_FILE.test(c.path))
    .reduce((acc, c) => ({ files: acc.files + 1, insertions: acc.insertions + c.insertions, deletions: acc.deletions + c.deletions }), { files: 0, insertions: 0, deletions: 0 });
}

// modulo -> lineas de codigo nuevas
function linesByModule(changes = [], into = new Map()) {
  changes
    .filter((c) => !GENERATED_FILE.test(c.path) && CODE_FILE.test(c.path))
    .forEach((c) => { const name = moduleOfFile(c.path); into.set(name, (into.get(name) || 0) + c.insertions); });
  return into;
}

function modulesSentence(map, limit = 3) {
  const ranked = [...map.entries()].filter(([, lines]) => lines > 0).sort((a, b) => b[1] - a[1]);
  const shown = ranked.slice(0, limit).map(([name, lines]) => `${name}: ${thousands(lines)} lineas de codigo nuevas`);
  if (ranked.length > limit) {
    const rest = ranked.slice(limit);
    shown.push(`${rest.length === 1 ? "otro modulo" : `otros ${rest.length} modulos`}: ${thousands(rest.reduce((s, [, l]) => s + l, 0))} lineas`);
  }
  return shown.join("; ");
}

// Solo lo realizado el dia (con fecha de trabajo conocida) y, si hubo trabajo fuera de horario, se indica.
function describeCommits(list) {
  const modules = new Map();
  let startMs = Infinity;
  let endMs = -Infinity;
  list.forEach((c) => {
    linesByModule(c.changes, modules);
    startMs = Math.min(startMs, Date.parse(c.editStart || c.time));
    endMs = Math.max(endMs, Date.parse(c.editEnd || c.time));
  });
  if (![...modules.values()].some((l) => l > 0)) return "";
  const start = new Date(startMs).toISOString();
  const end = new Date(endMs).toISOString();
  const off = startMs === endMs ? isOffHours(start) : offHoursSeconds(start, end) > 0;
  return `Actualizacion de modulos del sistema${off ? " (incluye trabajo fuera de horario)" : ""}: ${modulesSentence(modules)}.`;
}

// Observacion final: modulos y lineas del mes, mas el tiempo de trabajo medido. Solo si quien genera el informe
// indica una productividad (locPerHour) se agrega una estimacion por volumen: con codigo generado con asistencia,
// lineas/hora no representa el esfuerzo real y daria cifras irreales.
// development: { recordedSeconds, locPerHour }.
function describeDevelopment(commits, development = {}) {
  const all = Object.values(commits).flat();
  if (!all.length) return null;
  const modules = new Map();
  all.forEach((c) => { linesByModule(c.changes, modules); linesByModule(c.undated, modules); });
  const written = [...modules.values()].reduce((s, l) => s + l, 0);
  const lines = [
    `Desarrollo del mes: ${modules.size} modulos actualizados, ${thousands(written)} lineas de codigo nuevas.`,
  ];
  if (development.recordedSeconds > 0) {
    lines.push(`Tiempo de trabajo medido en el equipo de desarrollo: ${hoursLabel(development.recordedSeconds)} (${decimalHours(development.recordedSeconds)} h).`);
  }
  const loc = Number(development.locPerHour) > 0 ? Number(development.locPerHour) : 0;
  if (loc) {
    const estimated = (written / loc) * 3600;
    lines.push(`Estimacion referencial por volumen: ${hoursLabel(estimated)} (${decimalHours(estimated)} h), suponiendo ${loc} lineas de codigo por hora. Es una estimacion, no una medicion.`);
  }
  return lines;
}

// Totales de horas extras de varios colaboradores en [from, to) con la misma regla del informe mensual (marcaciones
// + salidas operacionales/teletrabajo - atrasos). Solo lo que afecta las horas: la justificacion (tickets, auditoria)
// no se consulta. Sirve para que "Asistencia por expediente" muestre las mismas horas que el informe.
async function computeOvertimeTotalsByUser({ userIds, from, to }) {
  const ids = [...new Set((userIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  const totals = new Map();
  if (!ids.length) return totals;
  const params = [ids, from, to];
  const [attendance, exceptions, lateJustified] = await Promise.all([
    db.query(
      `SELECT user_id, to_char(date, 'YYYY-MM-DD') AS day, entry_time, lunch_start_time, lunch_end_time, exit_time, overtime_hours
         FROM user_attendance_records
        WHERE user_id = ANY($1::int[]) AND date >= $2::date AND date < $3::date`,
      params
    ),
    db.query(
      `SELECT user_id, to_char(date, 'YYYY-MM-DD') AS day, start_time, return_time, operational_category,
              operational_destination_label, operational_destination_city
         FROM attendance_exceptions
        WHERE user_id = ANY($1::int[]) AND date >= $2::date AND date < $3::date
          AND LOWER(COALESCE(type, '')) = ANY($4::text[])
        ORDER BY start_time`,
      [...params, OPERATIONAL_TYPES]
    ),
    db.query(
      `SELECT user_id, to_char(attendance_date, 'YYYY-MM-DD') AS day
         FROM attendance_late_justifications
        WHERE user_id = ANY($1::int[]) AND attendance_date >= $2::date AND attendance_date < $3::date
          AND LOWER(COALESCE(status, 'approved')) IN ('approved', 'aprobado')`,
      params
    ),
  ]);

  const byUser = (rows) => rows.reduce((map, row) => {
    if (!map.has(row.user_id)) map.set(row.user_id, []);
    map.get(row.user_id).push(row);
    return map;
  }, new Map());
  const attendanceByUser = byUser(attendance.rows);
  const exceptionsByUser = byUser(exceptions.rows);
  const lateByUser = byUser(lateJustified.rows);

  ids.forEach((id) => {
    const model = buildReportModel({
      attendance: attendanceByUser.get(id) || [],
      exceptions: exceptionsByUser.get(id) || [],
      lateJustifiedDays: (lateByUser.get(id) || []).map((row) => row.day),
    });
    const { systemSeconds, declaredSeconds, lateSeconds, netSeconds } = model.totals;
    totals.set(id, { systemSeconds, declaredSeconds, lateSeconds, netSeconds });
  });
  return totals;
}

async function generateOvertimeJustificationReport({ email, year, month, manualJustifications = {}, commits = {}, development = null }) {
  const period = resolvePeriod({ year, month });
  const { user, ...data } = await fetchReportData({ email, period });
  const model = buildReportModel(data);
  model.development = describeDevelopment(commits, development || {});
  model.rows.forEach((row) => {
    if (manualJustifications[row.key]) withEvidence(row, `Trabajo declarado: ${manualJustifications[row.key]}`);
    const development = commits[row.key]?.length ? describeCommits(commits[row.key]) : "";
    if (development) withEvidence(row, development);
  });
  const buffer = await buildPdfBuffer({ user, period, model });
  const safeName = String(user.fullname || user.email).normalize("NFD").replace(/[^\w ]/g, "").trim().replace(/\s+/g, "_");
  return {
    buffer,
    fileName: `Horas_extras_${period.key}_${safeName}.pdf`,
    period,
    user,
    totals: model.totals,
    rows: model.rows,
    development: model.development,
  };
}

module.exports = {
  generateOvertimeJustificationReport,
  countCodeLines,
  computeOvertimeTotalsByUser,
  __private: { buildReportModel, offHoursSeconds, resolvePeriod, fetchReportData, describeCommits, describeDevelopment },
};
