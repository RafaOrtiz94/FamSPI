const PDFDocument = require("pdfkit");
const db = require("../../config/db");
const logger = require("../../config/logger");
const { pdfHelpers, isTelework } = require("./attendanceMonthlyReport.service");
const { describeAction } = require("./attendanceOvertimeActivities");
const { getHolidaysForYear } = require("../security/security.holidays.ec");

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
// Sabados, domingos y feriados cuentan completos.
function offHoursSeconds(start, end) {
  if (!start || !end) return 0;
  const s = toEc(start).getTime();
  const e = toEc(end).getTime();
  if (!(e > s)) return 0;
  let insideMs = 0;
  for (let t = Math.floor(s / DAY_MS) * DAY_MS; t < e; t += DAY_MS) {
    const key = new Date(t).toISOString().slice(0, 10);
    if (getHolidaysForYear(Number(key.slice(0, 4))).includes(key)) continue;
    const dow = new Date(t).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const workStart = t + WORKDAY_START_MIN * 60000;
    const workEnd = t + WORKDAY_END_MIN * 60000;
    insideMs += Math.max(0, Math.min(e, workEnd) - Math.max(s, workStart));
  }
  return Math.round((e - s - insideMs) / 1000);
}

const isOffHours = (value) => offHoursSeconds(value, new Date(new Date(value).getTime() + 1000)) > 0;

// Recargos del Codigo del Trabajo (art. 55). Valor hora = sueldo mensual / 240.
const RATES = {
  S50: { label: "Suplementarias L-V hasta las 24:00 (recargo 50 %)", factor: 1.5 },
  S100: { label: "Suplementarias L-V de 24:00 a 06:00 (recargo 100 %)", factor: 2 },
  E100: { label: "Extraordinarias sabado y domingo (recargo 100 %)", factor: 2 },
  F100: { label: "Extraordinarias en feriado (recargo 100 %)", factor: 2 },
};
const HOURS_PER_MONTH = 240;

// Las salidas operacionales a otra ciudad que se extienden se registran como horas extras (cuentan para el KPI)
// pero no se pagan. Ciudad base configurable.
const normalizeCity = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
const BASE_CITY_LABEL = process.env.OVERTIME_REPORT_BASE_CITY || "Ambato";
const BASE_CITY = normalizeCity(process.env.OVERTIME_REPORT_BASE_CITY || "Ambato");
const isOtherCityExit = (exit) => !isTelework(exit) && Boolean(normalizeCity(exit.operational_destination_city)) && normalizeCity(exit.operational_destination_city) !== BASE_CITY;

// Tipo de dia: feriado (calendario oficial con traslados, config/holidays.ec.json), fin de semana o entre semana.
// Tipo de dia para mostrar a TH: feriado (F100), fin de semana (E100) o dia habil (S50/S100).
const DAY_TYPE_BY_RATE = { F100: "feriado", E100: "fin_de_semana", S50: "habil" };
const dayTypeOf = (dayKey) => DAY_TYPE_BY_RATE[dayRate(dayKey)];

function dayRate(dayKey) {
  if (getHolidaysForYear(Number(dayKey.slice(0, 4))).includes(dayKey)) return "F100";
  const dow = new Date(`${dayKey}T00:00:00Z`).getUTCDay();
  return dow === 0 || dow === 6 ? "E100" : "S50";
}

// Permisos y vacaciones aprobados que cubren la entrada: dia -> minuto desde el que se espera la entrada
// (Infinity = dia completo). Un permiso por horas que empieza despues de la entrada no la cubre.
const APPROVED_PERMITS_SQL = `SELECT p.user_email, to_char(p.fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio, to_char(p.fecha_fin, 'YYYY-MM-DD') AS fecha_fin,
         p.fecha_inicio_hora, p.fecha_fin_hora
    FROM permisos_vacaciones p
   WHERE LOWER(COALESCE(p.status, '')) IN ('approved', 'aprobado')
     AND COALESCE(p.fecha_inicio, (p.fecha_inicio_hora AT TIME ZONE '${TIMEZONE}')::date) < $3::date
     AND COALESCE(p.fecha_fin, (p.fecha_fin_hora AT TIME ZONE '${TIMEZONE}')::date, p.fecha_inicio) >= $2::date`;

function permitStartsFrom(rows = []) {
  const starts = {};
  const minuteOf = (value) => { const d = toEc(value); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  rows.forEach((p) => {
    if (p.fecha_inicio_hora && p.fecha_fin_hora) {
      const day = dayKeyOf(p.fecha_inicio_hora);
      if (minuteOf(p.fecha_inicio_hora) > WORKDAY_START_MIN + LATE_TOLERANCE_MINUTES) return;
      const end = dayKeyOf(p.fecha_fin_hora) === day ? minuteOf(p.fecha_fin_hora) : Infinity;
      starts[day] = Math.max(starts[day] ?? 0, end);
      return;
    }
    if (!p.fecha_inicio) return;
    for (let t = Date.parse(`${p.fecha_inicio}T00:00:00Z`); t <= Date.parse(`${p.fecha_fin || p.fecha_inicio}T00:00:00Z`); t += DAY_MS) {
      starts[new Date(t).toISOString().slice(0, 10)] = Infinity;
    }
  });
  return starts;
}

const usd = (value) => Number(value).toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Valor en USD de las horas por tipo; el atraso se descuenta a valor de hora ordinaria.
function valueOvertime(totals, monthlySalary) {
  const salary = Number(monthlySalary);
  if (!(salary > 0)) return null;
  const hourly = salary / HOURS_PER_MONTH;
  const round = (n) => Math.round(n * 100) / 100;
  const lines = Object.entries(RATES).map(([code, rate]) => {
    const hours = totals.byRate[code] / 3600;
    return { code, label: rate.label, hours, factor: rate.factor, value: round(hours * hourly * rate.factor) };
  });
  const lateValue = round((totals.lateSeconds / 3600) * hourly);
  const total = round(Math.max(0, lines.reduce((s, l) => s + l.value, 0) - lateValue));
  return { salary, hourly: round(hourly), lines, lateValue, total };
}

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

  const [attendance, exceptions, closures, lateJustified, actions, prospectVisits, clientVisits, permits] = await Promise.all([
    db.query(
      `SELECT to_char(date, 'YYYY-MM-DD') AS day, entry_time, lunch_start_time, lunch_end_time, exit_time, overtime_hours
         FROM user_attendance_records
        WHERE user_id = $1 AND date >= ($2::date - 1) AND date < $3::date
        ORDER BY date`,
      params
    ),
    db.query(
      `SELECT to_char(date, 'YYYY-MM-DD') AS day, start_time, return_time, operational_category,
              operational_destination_label, operational_destination_city, description
         FROM attendance_exceptions
        WHERE user_id = $1 AND date >= ($2::date - 1) AND date < $3::date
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
    db.query(`${APPROVED_PERMITS_SQL} AND LOWER(p.user_email) = LOWER($1)`, [user.email, period.from, period.to]),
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
    permitStarts: permitStartsFrom(permits.rows),
    range: { from: period.from, to: period.to },
  };
}

// Tipos de salida y su clasificacion (la regla de horas esta en buildReportModel).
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

  if (isTelework(exit)) return { kind: KIND_TELEWORK, visits: [] };
  if (category === "cliente" || clients.length) return { kind: KIND_CLIENT, visits: clients.map((v) => `cliente #${v.client_request_id}`) };
  if (prospects.length) return { kind: KIND_PROSPECT, visits: prospects.map((v) => v.prospect_name).filter(Boolean) };
  if (OTHER_REASON_LABELS[category]) return { kind: `Otro motivo: ${OTHER_REASON_LABELS[category]}`, visits: [] };
  return { kind: KIND_NO_VISIT, visits: [] };
}

// Regla unica de horas extras (informe PDF, Excel de Talento Humano y Asistencia por expediente):
//  - Cada salida operacional, teletrabajo o marcacion se parte a medianoche: un registro por dia calendario.
//    Teletrabajo mie 21:00 -> jue 03:00 = mie 3 h (21:00-24:00) + jue 3 h (00:00-03:00); nada se repite.
//  - Se cuenta minuto a minuto fuera de la jornada (L-V 09:00-18:00; sabado, domingo y feriado completos) y cada
//    minuto se cuenta UNA sola vez: si dos salidas se cruzan, o una salida se cruza con la marcacion, el tiempo
//    compartido va al primer registro (salidas primero, en orden de hora; luego la marcacion).
//  - El recargo sale del dia y la hora de cada minuto: 00:00-06:00 de un dia habil es S100 aunque la salida haya
//    empezado el dia anterior.
//  - Marcacion: tiempo fuera de jornada; en dia habil sin pasar de lo trabajado sobre 8 h (almuerzo descontado, minimo 1 h).
//  - Salida a otra ciudad (no teletrabajo): se registra para el KPI y no se paga.
//  - Salida de mas de 16 h o sin regreso: no se suma; se lista aparte para declarar.
const MINUTE_MS = 60000;
const STANDARD_WORK_SECONDS = 8 * 3600;
const SECTION_ATTENDANCE = "marcacion";
const SECTION_OPERATIONAL = "salida";
const SECTION_TELEWORK = "teletrabajo";

function createMinuteRater() {
  const dayRates = new Map();
  return (minute) => {
    const ec = new Date(minute * MINUTE_MS + EC_OFFSET_MS);
    const key = ec.toISOString().slice(0, 10);
    if (!dayRates.has(key)) dayRates.set(key, dayRate(key));
    const rate = dayRates.get(key);
    if (rate !== "S50") return rate;
    const clockMin = ec.getUTCHours() * 60 + ec.getUTCMinutes();
    if (clockMin >= WORKDAY_START_MIN && clockMin < WORKDAY_END_MIN) return null;
    return clockMin < 6 * 60 ? "S100" : "S50";
  };
}

const emptyRates = () => ({ S50: 0, S100: 0, E100: 0, F100: 0 });

// Reclama los minutos de [start, end) que nadie conto antes; devuelve los que caen fuera de jornada por recargo.
function claimMinutes(start, end, covered, rateOf) {
  const byRate = emptyRates();
  let seconds = 0;
  const from = Math.floor(Date.parse(start) / MINUTE_MS);
  const to = Math.floor(Date.parse(end) / MINUTE_MS);
  for (let m = from; m < to; m += 1) {
    if (covered.has(m)) continue;
    covered.add(m);
    const rate = rateOf(m);
    if (!rate) continue;
    byRate[rate] += 60;
    seconds += 60;
  }
  return { seconds, byRate };
}

// Parte [start, end) en tramos por dia calendario de Ecuador: lo que pasa de medianoche va al dia siguiente.
function splitByDay(start, end) {
  const from = Date.parse(start);
  const to = Date.parse(end);
  const segments = [];
  let cursor = from;
  while (cursor < to) {
    const day = dayKeyOf(new Date(cursor));
    const nextMidnight = Date.parse(`${day}T00:00:00Z`) - EC_OFFSET_MS + DAY_MS;
    const segEnd = Math.min(to, nextMidnight);
    segments.push({ day, start: new Date(cursor).toISOString(), end: new Date(segEnd).toISOString(), endsAtMidnight: segEnd === nextMidnight });
    cursor = segEnd;
  }
  return segments;
}

// Hora de fin del tramo: el que termina a medianoche se muestra 24:00, no 00:00.
const segmentEndLabel = (segment) => (segment.endsAtMidnight ? "24:00" : hhmm(segment.end));

// Recorta los tramos a un tope comun, quitando primero las horas de menor recargo.
function capSegments(claims, cap) {
  let excess = claims.reduce((sum, c) => sum + c.seconds, 0) - cap;
  if (excess <= 0) return claims;
  const capped = claims.map((c) => ({ seconds: c.seconds, byRate: { ...c.byRate } }));
  ["S50", "E100", "F100", "S100"].forEach((code) => {
    capped.forEach((c) => {
      const cut = Math.min(c.byRate[code], excess);
      c.byRate[code] -= cut;
      c.seconds -= cut;
      excess -= cut;
    });
  });
  return capped;
}

const rateCodes = (byRate) => Object.keys(byRate).filter((code) => byRate[code] > 0).join(" + ") || "-";

function attendanceWorkedSeconds(att) {
  const entry = Date.parse(att.entry_time);
  const exit = Date.parse(att.exit_time);
  if (!(exit > entry)) return 0;
  let worked = exit - entry;
  const lunchStart = Date.parse(att.lunch_start_time);
  const lunchEnd = Date.parse(att.lunch_end_time);
  if (lunchEnd > lunchStart) {
    const overlap = Math.min(lunchEnd, exit) - Math.max(lunchStart, entry);
    if (overlap > 0) worked -= Math.max(overlap, 3600000);
  }
  return Math.max(0, Math.round(worked / 1000));
}

// range {from, to}: se leen tambien los registros del dia anterior (lo que pasa de medianoche entra al periodo)
// y aqui se deja solo lo que cae dentro de [from, to).
function buildReportModel({ attendance = [], exceptions = [], closures = [], actions = [], lateJustifiedDays = [], prospectVisits = [], clientVisits = [], permitStarts = {}, range = null }) {
  const lateJustified = new Set(lateJustifiedDays);
  const visits = { prospectVisits, clientVisits };
  const rateOf = createMinuteRater();
  const covered = new Set();
  const exitDays = new Set();
  const exitKindsByDay = new Map();
  const rows = [];
  const openExits = [];

  // 1) Salidas y teletrabajo, en orden de hora.
  [...exceptions]
    .sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time))
    .forEach((exit) => {
      if (!exit.start_time) return;
      const seconds = exit.return_time ? (Date.parse(exit.return_time) - Date.parse(exit.start_time)) / 1000 : null;
      if (seconds !== null && seconds < MIN_EXCEPTION_SECONDS) return; // abierta y cerrada en segundos = prueba del flujo
      const info = { ...exit, ...classifyExit(exit, visits) };
      exitDays.add(exit.day);
      if (!exitKindsByDay.has(exit.day)) exitKindsByDay.set(exit.day, new Set());
      exitKindsByDay.get(exit.day).add(info.kind);
      const destination = [exit.operational_destination_label, exit.operational_destination_city].filter(Boolean).join(", ");
      if (seconds === null || seconds > MAX_EXIT_SECONDS) {
        openExits.push({
          key: exit.day,
          date: dayLabel(exit.day),
          entry: hhmm(exit.start_time),
          exit: exit.return_time ? `${dayLabel(dayKeyOf(exit.return_time))} ${hhmm(exit.return_time)}` : "Sin regreso",
          kind: info.kind,
          basis: destination || "-",
          duration: seconds === null ? "-" : hoursLabel(seconds),
        });
        return;
      }
      const telework = info.kind === KIND_TELEWORK;
      const kpiOnly = !telework && isOtherCityExit(exit);
      // Un registro por dia: lo que pasa de medianoche cuenta en el dia siguiente.
      splitByDay(exit.start_time, exit.return_time).forEach((segment, index) => {
        const claimed = claimMinutes(segment.start, segment.end, covered, rateOf);
        rows.push({
          key: segment.day,
          section: telework ? SECTION_TELEWORK : SECTION_OPERATIONAL,
          start: segment.start,
          end: segment.end,
          date: dayLabel(segment.day),
          entry: hhmm(segment.start),
          exit: segmentEndLabel(segment),
          continued: index > 0,
          startedOn: exit.day,
          extraSeconds: claimed.seconds,
          extra: claimed.seconds ? hoursLabel(claimed.seconds) : "0h 00m",
          byRate: claimed.byRate,
          kpiOnlySeconds: kpiOnly ? claimed.seconds : 0,
          rate: `${rateCodes(claimed.byRate)}${kpiOnly && claimed.seconds ? " (solo KPI)" : ""}`,
          kind: info.kind,
          city: exit.operational_destination_city || "",
          basis: destination || info.kind,
          lateSeconds: 0,
          late: "-",
          declared: true,
          telework,
        });
      });
    });

  // 2) Marcaciones de asistencia: lo que queda fuera de jornada, sin pasar de lo trabajado sobre 8 h; y atrasos.
  [...attendance].sort((a, b) => a.day.localeCompare(b.day)).forEach((att) => {
    let segments = [];
    let claims = [];
    if (att.entry_time && att.exit_time && Date.parse(att.exit_time) > Date.parse(att.entry_time)) {
      segments = splitByDay(att.entry_time, att.exit_time);
      claims = segments.map((segment) => claimMinutes(segment.start, segment.end, covered, rateOf));
      // Solo en dia habil hay jornada de 8 h; en fin de semana o feriado todo lo trabajado es extra.
      if (dayRate(att.day) === "S50") claims = capSegments(claims, Math.max(0, attendanceWorkedSeconds(att) - STANDARD_WORK_SECONDS));
    }

    // Atraso: misma regla del sistema (L-V, tolerancia, sin justificacion aprobada, sin salida operacional ese dia).
    // Un permiso aprobado que cubre la entrada la corre hasta su fin (dia completo = sin atraso).
    let lateSeconds = 0;
    const weekday = new Date(`${att.day}T00:00:00Z`).getUTCDay();
    const expectedStart = permitStarts[att.day] ?? WORKDAY_START_MIN;
    // Dia habil = L-V que no es feriado (calendario oficial, incluye decretos como el 20/11/2026).
    if (att.entry_time && weekday >= 1 && weekday <= 5 && dayRate(att.day) === "S50" && !exitDays.has(att.day) && !lateJustified.has(att.day) && dayKeyOf(att.entry_time) === att.day && expectedStart !== Infinity) {
      const entry = toEc(att.entry_time);
      const lateMinutes = entry.getUTCHours() * 60 + entry.getUTCMinutes() - expectedStart;
      if (lateMinutes > LATE_TOLERANCE_MINUTES) lateSeconds = lateMinutes * 60;
    }
    if (!segments.length) segments = [{ day: att.day, start: att.entry_time, end: att.exit_time, endsAtMidnight: false }];
    if (!claims.length) claims = [{ seconds: 0, byRate: emptyRates() }];

    segments.forEach((segment, index) => {
      const claimed = claims[index];
      const late = index === 0 ? lateSeconds : 0;
      if (!claimed.seconds && !late) return;
      rows.push({
        key: segment.day,
        section: SECTION_ATTENDANCE,
        start: segment.start,
        end: segment.end,
        date: dayLabel(segment.day),
        entry: hhmm(segment.start),
        exit: segment.end ? segmentEndLabel(segment) : "-",
        continued: index > 0,
        startedOn: att.day,
        extraSeconds: claimed.seconds,
        extra: claimed.seconds ? hoursLabel(claimed.seconds) : "-",
        byRate: claimed.byRate,
        kpiOnlySeconds: 0,
        rate: rateCodes(claimed.byRate),
        kind: [...(exitKindsByDay.get(att.day) || [])].join(" + ") || "-",
        basis: claimed.seconds ? "Marcacion de asistencia" : "Atraso no justificado",
        lateSeconds: late,
        late: late ? `-${late / 60} min` : "-",
        declared: false,
        telework: false,
      });
    });
  });

  const inRange = (key) => !range || (key >= range.from && key < range.to);
  for (let i = rows.length - 1; i >= 0; i -= 1) if (!inRange(rows[i].key)) rows.splice(i, 1);
  for (let i = openExits.length - 1; i >= 0; i -= 1) if (!inRange(openExits[i].key)) openExits.splice(i, 1);
  rows.sort((a, b) => a.key.localeCompare(b.key) || Date.parse(a.start) - Date.parse(b.start));

  // 3) Sustento: cada ticket o actividad va al registro que la contiene; si ninguno, al primero del dia.
  rows.forEach((row) => { row.tickets = []; row.activities = new Map(); });
  const rowFor = (ts) => {
    const t = Date.parse(ts);
    return rows.find((row) => row.start && row.end && t >= Date.parse(row.start) && t <= Date.parse(row.end))
      || rows.find((row) => row.key === dayKeyOf(ts));
  };
  closures.forEach((ticket) => {
    const row = rowFor(ticket.created_at);
    if (row) row.tickets.push({ ...ticket, off: isOffHours(ticket.created_at) });
  });
  actions.filter((action) => isOffHours(action.ts)).forEach((action) => {
    const row = rowFor(action.ts);
    const activity = row && describeAction(action);
    if (!activity) return;
    const item = row.activities.get(activity.label) || { label: activity.label, first: action.ts, last: action.ts, phrases: new Map() };
    item.last = action.ts;
    item.phrases.set(activity.text, (item.phrases.get(activity.text) || 0) + 1);
    row.activities.set(activity.label, item);
  });
  rows.forEach((row) => { row.technical = row.extraSeconds ? technicalJustification(row) : "-"; });

  // 4) Totales = suma directa de los registros.
  const totals = {
    systemSeconds: 0, systemDays: 0, declaredSeconds: 0, declaredDays: 0,
    operationalSeconds: 0, operationalDays: 0, teleworkSeconds: 0, teleworkDays: 0,
    lateSeconds: 0, lateDays: 0, netSeconds: 0, byKind: new Map(),
    // byRate = horas que se pagan; kpiOnly = salidas a otras ciudades (registradas, no pagadas).
    byRate: emptyRates(),
    kpiOnlySeconds: 0, kpiOnlyDays: 0, payableSeconds: 0, days: 0,
  };
  const daySets = { system: new Set(), declared: new Set(), operational: new Set(), telework: new Set(), kpi: new Set(), all: new Set() };
  rows.forEach((row) => {
    if (row.lateSeconds) { totals.lateSeconds += row.lateSeconds; totals.lateDays += 1; }
    if (!row.extraSeconds) return;
    daySets.all.add(row.key);
    if (row.section === SECTION_ATTENDANCE) { totals.systemSeconds += row.extraSeconds; daySets.system.add(row.key); }
    else {
      totals.declaredSeconds += row.extraSeconds;
      daySets.declared.add(row.key);
      if (row.telework) { totals.teleworkSeconds += row.extraSeconds; daySets.telework.add(row.key); }
      else {
        totals.operationalSeconds += row.extraSeconds;
        daySets.operational.add(row.key);
        const entry = totals.byKind.get(row.kind) || { seconds: 0, days: new Set() };
        entry.seconds += row.extraSeconds;
        entry.days.add(row.key);
        totals.byKind.set(row.kind, entry);
      }
    }
    if (row.kpiOnlySeconds) { totals.kpiOnlySeconds += row.kpiOnlySeconds; daySets.kpi.add(row.key); }
    else Object.keys(row.byRate).forEach((code) => { totals.byRate[code] += row.byRate[code]; });
  });
  totals.byKind.forEach((entry) => { entry.days = entry.days.size; });
  totals.systemDays = daySets.system.size;
  totals.declaredDays = daySets.declared.size;
  totals.operationalDays = daySets.operational.size;
  totals.teleworkDays = daySets.telework.size;
  totals.kpiOnlyDays = daySets.kpi.size;
  totals.days = daySets.all.size;
  // netSeconds = horas extras registradas (KPI); payableSeconds = las que se pagan.
  totals.netSeconds = Math.max(0, totals.systemSeconds + totals.declaredSeconds - totals.lateSeconds);
  totals.payableSeconds = Math.max(0, totals.netSeconds - totals.kpiOnlySeconds);

  return { rows, totals, openExits, notes: [] };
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

// Tramo que empezo el dia anterior: "00:00 (viene del Mie 04/11)", para no leerlo como otra salida.
const withContinuation = (row) => (row.continued && row.startedOn
  ? { ...row, entry: `${row.entry} (viene del ${dayLabel(row.startedOn)})` }
  : row);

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
  if (Date.parse(`${period.to}T05:00:00Z`) > Date.now()) writeLine(pdf, "MES EN CURSO: informe parcial, con los registros hasta la fecha de generacion.", { bold: true, color: "#B45309", size: 9 });
  writeLine(pdf, `Mes calendario completo. Jornada: lunes a viernes de ${clock(WORKDAY_START_MIN)} a ${clock(WORKDAY_END_MIN)}.`, { color: MUTED, size: 8 });
  writeLine(pdf, "Sustento: actividad registrada en el sistema con fecha y hora, tickets de soporte, marcaciones de asistencia y cambios del equipo de desarrollo.", { color: MUTED, size: 8 });
  writeLine(pdf, `Tipo de dia: S50 = lunes a viernes hasta las 24:00; S100 = lunes a viernes de 24:00 a 06:00; E100 = sabado o domingo; F100 = feriado. Solo KPI = salida operacional a otra ciudad (base ${BASE_CITY_LABEL}): se registra como hora extra para el KPI y no se paga.`, { color: MUTED, size: 8 });
  writeLine(pdf, "Calculo: cada salida y cada teletrabajo es una fila por dia: lo que pasa de medianoche cuenta en el dia siguiente (ej.: 21:00 a 03:00 = 3 h y 3 h). Cada minuto fuera de jornada se cuenta una sola vez aunque dos registros se crucen. Marcacion: tiempo fuera de jornada; en dia habil, sin pasar de lo trabajado sobre 8 h (almuerzo descontado).", { color: MUTED, size: 8 });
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
      summaryRow("Horas extras en salidas operacionales", totals.operationalSeconds, totals.operationalDays),
      ...[...totals.byKind.entries()]
        .filter(([kind]) => kind !== KIND_TELEWORK)
        .sort((a, b) => b[1].seconds - a[1].seconds)
        .map(([kind, value]) => summaryRow(`     de las cuales: ${kind}`, value.seconds, value.days)),
      summaryRow("     de las cuales: a otras ciudades (registradas para KPI, no se pagan)", totals.kpiOnlySeconds, totals.kpiOnlyDays),
      summaryRow("Horas extras en teletrabajo", totals.teleworkSeconds, totals.teleworkDays),
      summaryRow("TOTAL HORAS EXTRAS (marcacion + salidas + teletrabajo)", totals.systemSeconds + totals.declaredSeconds, totals.days),
      summaryRow("Atrasos no justificados", totals.lateSeconds, totals.lateDays, "-"),
      summaryRow("TOTAL NETO REGISTRADO (KPI) = total - atrasos", totals.netSeconds, totals.days),
      summaryRow("TOTAL A PAGAR = neto - salidas a otras ciudades", totals.payableSeconds, ""),
    ],
    emptyLabel: "-",
  });
  pdf.moveDown(0.6);

  // Valor segun el tipo de dia (Codigo del Trabajo, art. 55).
  const valuation = model.valuation;
  pdfEnsureSpace(pdf, 120);
  writeLine(pdf, "Horas por tipo de dia y valor", { bold: true, color: NAVY, size: 10 });
  writeLine(pdf, valuation
    ? `Sueldo mensual USD ${usd(valuation.salary)} (bruto, antes del aporte al IESS) / 240 = valor hora USD ${usd(valuation.hourly)}. El atraso se descuenta a valor de hora ordinaria.`
    : "Sin sueldo configurado: se muestran solo las horas. Indicar el sueldo mensual para calcular el valor.", { color: MUTED, size: 8 });
  pdf.moveDown(0.2);
  pdfTable(pdf, {
    columns: [
      { key: "concept", label: "Tipo", width: 285 },
      { key: "decimal", label: "Horas", width: 70, align: "right" },
      { key: "factor", label: "Factor", width: 60, align: "right" },
      { key: "value", label: "Valor USD", width: 90, align: "right" },
    ],
    rows: [
      ...Object.entries(RATES).map(([code, rate], i) => ({
        concept: `${code} - ${rate.label}`,
        decimal: decimalHours(totals.byRate[code]),
        factor: String(rate.factor).replace(".", ","),
        value: valuation ? usd(valuation.lines[i].value) : "-",
      })),
      { concept: "Salidas operacionales a otras ciudades (solo KPI, no se pagan)", decimal: decimalHours(totals.kpiOnlySeconds), factor: "0", value: valuation ? "0,00" : "-" },
      { concept: "Atrasos no justificados (hora ordinaria)", decimal: totals.lateSeconds ? `-${decimalHours(totals.lateSeconds)}` : "0,00", factor: "1", value: valuation ? `-${usd(valuation.lateValue)}` : "-" },
      { concept: "TOTAL A PAGAR", decimal: decimalHours(totals.payableSeconds), factor: "", value: valuation ? usd(valuation.total) : "-" },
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
      { key: "rate", label: "Recargo", width: 55 },
      { key: "kind", label: "Salidas ese dia", width: 110 },
      { key: "technical", label: "Justificacion tecnica", width: 352 },
    ],
    rows: model.rows.filter((row) => row.section === "marcacion"),
    emptyLabel: "Sin horas extras ni atrasos no justificados en marcaciones normales.",
  });
  pdf.moveDown(0.8);

  pdfEnsureSpace(pdf, 80);
  writeLine(pdf, `Salidas operacionales - ${hoursLabel(totals.operationalSeconds)}`, { bold: true, color: NAVY, size: 10 });
  pdf.moveDown(0.2);
  wrappedTable(pdf, {
    columns: [
      { key: "date", label: "Fecha", width: 55 },
      { key: "entry", label: "Inicio", width: 70 },
      { key: "exit", label: "Cierre", width: 60 },
      { key: "extra", label: "Extra", width: 50, align: "right" },
      { key: "rate", label: "Recargo", width: 55 },
      { key: "kind", label: "Tipo de salida", width: 100 },
      { key: "basis", label: "Destino / motivo", width: 130 },
      { key: "technical", label: "Justificacion tecnica", width: 242 },
    ],
    rows: model.rows.filter((row) => row.section === "salida" && row.extraSeconds > 0).map(withContinuation),
    emptyLabel: "Sin salidas operacionales con horas extras en el periodo.",
  });
  pdf.moveDown(0.8);

  pdfEnsureSpace(pdf, 80);
  writeLine(pdf, `Teletrabajo - ${hoursLabel(totals.teleworkSeconds)}`, { bold: true, color: NAVY, size: 10 });
  pdf.moveDown(0.2);
  wrappedTable(pdf, {
    columns: [
      { key: "date", label: "Fecha", width: 55 },
      { key: "entry", label: "Inicio", width: 70 },
      { key: "exit", label: "Cierre", width: 60 },
      { key: "extra", label: "Extra", width: 50, align: "right" },
      { key: "rate", label: "Recargo", width: 55 },
      { key: "technical", label: "Justificacion tecnica", width: 472 },
    ],
    rows: model.rows.filter((row) => row.section === "teletrabajo" && row.extraSeconds > 0).map(withContinuation),
    emptyLabel: "Sin teletrabajo con horas extras en el periodo.",
  });

  if (model.openExits?.length) {
    pdf.moveDown(0.8);
    pdfEnsureSpace(pdf, 80);
    writeLine(pdf, "Salidas sin regreso registrado a tiempo (no se suman: declarar las horas reales)", { bold: true, color: NAVY, size: 10 });
    pdf.moveDown(0.2);
    wrappedTable(pdf, {
      columns: [
        { key: "date", label: "Fecha", width: 60 },
        { key: "entry", label: "Inicio", width: 50 },
        { key: "exit", label: "Regreso registrado", width: 110 },
        { key: "duration", label: "Duracion", width: 70, align: "right" },
        { key: "kind", label: "Tipo de salida", width: 150 },
        { key: "basis", label: "Destino / motivo", width: 322 },
      ],
      rows: model.openExits,
      emptyLabel: "-",
    });
  }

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
  const [attendance, exceptions, lateJustified, permits] = await Promise.all([
    db.query(
      `SELECT user_id, to_char(date, 'YYYY-MM-DD') AS day, entry_time, lunch_start_time, lunch_end_time, exit_time, overtime_hours
         FROM user_attendance_records
        WHERE user_id = ANY($1::int[]) AND date >= ($2::date - 1) AND date < $3::date`,
      params
    ),
    db.query(
      `SELECT user_id, to_char(date, 'YYYY-MM-DD') AS day, start_time, return_time, operational_category,
              operational_destination_label, operational_destination_city, description
         FROM attendance_exceptions
        WHERE user_id = ANY($1::int[]) AND date >= ($2::date - 1) AND date < $3::date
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
    db.query(
      `SELECT u.id AS user_id, x.* FROM (${APPROVED_PERMITS_SQL}) x
         JOIN users u ON LOWER(u.email) = LOWER(x.user_email)
        WHERE u.id = ANY($1::int[])`,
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
  const permitsByUser = byUser(permits.rows);

  ids.forEach((id) => {
    const model = buildReportModel({
      attendance: attendanceByUser.get(id) || [],
      exceptions: exceptionsByUser.get(id) || [],
      lateJustifiedDays: (lateByUser.get(id) || []).map((row) => row.day),
      permitStarts: permitStartsFrom(permitsByUser.get(id) || []),
      range: { from, to },
    });
    const { systemSeconds, declaredSeconds, operationalSeconds, teleworkSeconds, kpiOnlySeconds, payableSeconds, lateSeconds, netSeconds } = model.totals;
    // Cada registro es de un solo dia (se parte a medianoche), asi que su tipo de dia es uno solo.
    const byDayType = { feriado: 0, fin_de_semana: 0, habil: 0 };
    model.rows.forEach((row) => { byDayType[dayTypeOf(row.key)] += row.extraSeconds; });
    totals.set(id, {
      systemSeconds, declaredSeconds, operationalSeconds, teleworkSeconds, kpiOnlySeconds, payableSeconds, lateSeconds, netSeconds,
      byRate: { ...model.totals.byRate },
      holidaySeconds: byDayType.feriado,
      weekendSeconds: byDayType.fin_de_semana,
      weekdaySeconds: byDayType.habil,
      rows: model.rows.map(({ key, section, date, entry, exit, extraSeconds, extra, rate, kind, city, basis, kpiOnlySeconds: kpi, lateSeconds: late, continued, startedOn }) => ({
        key, section, date, entry, exit, extraSeconds, extra, rate, kind, city, basis, kpiOnlySeconds: kpi, lateSeconds: late, continued, startedOn,
        dayType: dayTypeOf(key),
      })),
      openExits: model.openExits,
    });
  });
  return totals;
}

// monthlySalary: sueldo mensual bruto (antes del IESS); sin el, el informe muestra horas sin valor en USD.
async function generateOvertimeJustificationReport({ email, year, month, manualJustifications = {}, commits = {}, development = null, monthlySalary = null }) {
  const period = resolvePeriod({ year, month });
  const { user, ...data } = await fetchReportData({ email, period });
  const model = buildReportModel(data);
  model.valuation = valueOvertime(model.totals, monthlySalary);
  model.development = describeDevelopment(commits, development || {});
  // Lo declarado y los commits son del dia: van solo a su primer registro, para no repetirlos en cada fila.
  const seenDays = new Set();
  model.rows.forEach((row) => {
    if (!row.extraSeconds || seenDays.has(row.key)) return;
    seenDays.add(row.key);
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
    valuation: model.valuation,
    rows: model.rows,
    openExits: model.openExits,
    development: model.development,
  };
}

module.exports = {
  generateOvertimeJustificationReport,
  countCodeLines,
  computeOvertimeTotalsByUser,
  splitByDay,
  dayTypeOf,
  MAX_EXIT_SECONDS,
  __private: { buildReportModel, permitStartsFrom, offHoursSeconds, resolvePeriod, valueOvertime, dayRate, fetchReportData, describeCommits, describeDevelopment },
};
