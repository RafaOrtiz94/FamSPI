const db = require("../../config/db");
const logger = require("../../config/logger");
const { computeOvertimeTotalsByUser, splitByDay, dayTypeOf, MAX_EXIT_SECONDS } = require("./attendanceOvertimeJustification.service");
const { PASSIVE_EMPLOYMENT_STATUSES } = require("../../utils/employmentStatus");
const { getHolidaysForYear } = require("../security/security.holidays.ec");
const {
  buildAttendanceRangeQuery,
} = require("./attendanceReports.service");
const {
  normalizeAttendanceRangeFilters,
} = require("./attendanceRangeFilters");

const {
  PUNCTUALITY_BASE_MINUTES: LATE_BASE_MINUTES,
  PUNCTUALITY_TOLERANCE_MINUTES: LATE_TOLERANCE_MINUTES,
} = require("./attendancePunctuality.service");

const ATTENDANCE_TIMEZONE = "America/Guayaquil";
// Misma regla que Puntualidad: atraso = entrada despues de 09:00 + tolerancia.

// Atraso solo en dia habil: lunes a viernes que no es feriado (config/holidays.ec.json).
const isBusinessDay = (dateKey) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return true;
  const dow = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return dow >= 1 && dow <= 5 && !getHolidaysForYear(Number(dateKey.slice(0, 4))).includes(dateKey);
};

const todayKeyInTimezone = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: ATTENDANCE_TIMEZONE }).format(now);
const OPERATIONAL_EXCEPTION_TYPES = new Set([
  "operacion_campo",
  "operacion_de_campo",
  "salida_oficina",
  "viaje",
  "campo",
]);

const normalizeToken = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

// pg devuelve las columnas date como Date a medianoche local: String(Date) daria "Sat Dec 05".
const normalizeDateKey = (value) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value || "").slice(0, 10);
};

const formatClockInTimezone = (value) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // hourCycle explicito: hour12:false por si solo no garantiza 0-23 en todas
  // las versiones de ICU (puede devolver "24" para la medianoche).
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: ATTENDANCE_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    hourCycle: "h23",
  }).formatToParts(date);

  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  return { hour, minute };
};

const computeLateMinutes = (entryTime) => {
  const clock = formatClockInTimezone(entryTime);
  if (!clock) return null;
  return (clock.hour * 60 + clock.minute) - LATE_BASE_MINUTES;
};

const computeLunchMinutes = (row = {}) => {
  const start = row?.lunch_start_time ? new Date(row.lunch_start_time) : null;
  const end = row?.lunch_end_time ? new Date(row.lunch_end_time) : null;
  if (!(start instanceof Date) || !(end instanceof Date)) return null;
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null;
  return Math.round((end.getTime() - start.getTime()) / 60000);
};

const isOperationalExceptionType = (value) => OPERATIONAL_EXCEPTION_TYPES.has(normalizeToken(value));
const isUnexpectedExitType = (value) => normalizeToken(value) === "imprevisto";

const buildCollaboratorWhereClause = ({
  search,
  departmentId,
  includeInactive,
}) => {
  const where = [
    // Allow users without a collaborator_profiles row (LEFT JOIN); only exclude google-forms applicants when a profile exists
    "(cp.user_id IS NULL OR (COALESCE(cp.profile->'extra'->>'applicant_source','') <> 'google_forms' AND COALESCE((cp.profile->'extra' ? 'preguntas_adicionales'), false) = false))",
  ];
  const params = [];

  if (!includeInactive) {
    // Antes solo miraba users.active -- un colaborador desvinculado con
    // estatus_empleado = "desvinculado" pero active aun en true (dato sin
    // actualizar) seguia apareciendo en asistencia. "pasante" no esta en
    // PASSIVE_EMPLOYMENT_STATUSES, asi que sigue contando como activo.
    params.push(PASSIVE_EMPLOYMENT_STATUSES);
    where.push(`u.active = true AND LOWER(TRIM(COALESCE(cp.profile->'laboral'->>'estatus_empleado', 'activo'))) <> ALL($${params.length}::text[])`);
  }

  if (search) {
    params.push(`%${String(search).trim().toLowerCase()}%`);
    const placeholder = `$${params.length}`;
    where.push(`(
      LOWER(COALESCE(u.fullname, u.name, u.email)) LIKE ${placeholder}
      OR LOWER(COALESCE(u.email, '')) LIKE ${placeholder}
      OR LOWER(COALESCE(cp.profile->'personal'->>'cedula', '')) LIKE ${placeholder}
      OR LOWER(COALESCE(cp.profile->'laboral'->>'cargo', '')) LIKE ${placeholder}
    )`);
  }

  if (departmentId) {
    params.push(departmentId);
    where.push(`u.department_id = $${params.length}`);
  }

  return {
    whereClause: `WHERE ${where.join(" AND ")}`,
    params,
  };
};

const listScopedCollaborators = async ({
  search,
  departmentId,
  includeInactive = false,
}) => {
  const { whereClause, params } = buildCollaboratorWhereClause({
    search,
    departmentId,
    includeInactive,
  });

  const query = `
    SELECT
      u.id AS user_id,
      COALESCE(NULLIF(u.fullname, ''), NULLIF(u.name, ''), u.email) AS fullname,
      u.email,
      u.role,
      u.active,
      u.department_id,
      d.name AS department_name,
      cp.profile->'laboral'->>'cargo' AS cargo,
      cp.profile->'personal'->>'cedula' AS cedula
    FROM users u
    LEFT JOIN collaborator_profiles cp ON cp.user_id = u.id
    LEFT JOIN departments d ON d.id = u.department_id
    ${whereClause}
    ORDER BY COALESCE(NULLIF(u.fullname, ''), NULLIF(u.name, ''), u.email) ASC
  `;

  const result = await db.query(query, params);
  return result.rows || [];
};

const getApprovedJustificationsMap = async ({ userIds, start, end }) => {
  const normalizedUserIds = [...new Set((Array.isArray(userIds) ? userIds : []).map(Number).filter((value) => Number.isInteger(value) && value > 0))];
  if (!normalizedUserIds.length || !start || !end) return new Map();

  const result = await db.query(
    `
      SELECT
        user_id,
        attendance_date,
        COUNT(*)::int AS total
      FROM attendance_late_justifications
      WHERE user_id = ANY($1::int[])
        AND attendance_date BETWEEN $2::date AND $3::date
        AND LOWER(COALESCE(status, 'approved')) IN ('approved', 'aprobado')
      GROUP BY user_id, attendance_date
    `,
    [normalizedUserIds, start, end],
  );

  return (result.rows || []).reduce((map, row) => {
    map.set(`${row.user_id}:${normalizeDateKey(row.attendance_date)}`, Number(row.total || 0));
    return map;
  }, new Map());
};

// Dias en que un permiso aprobado cubre el inicio de la jornada: permiso por dias, o por horas
// que empieza a mas tardar a la hora limite de entrada. Map `${userId}:${fecha}` -> minuto del dia
// hasta el que la entrada no cuenta como atraso (fin del permiso + tolerancia; Infinity = todo el dia).
const getPermissionLateExemptions = async ({ collaborators = [], start, end }) => {
  const users = (Array.isArray(collaborators) ? collaborators : [])
    .map((c) => ({ id: Number(c.user_id), email: String(c.email || "").trim().toLowerCase() }))
    .filter((c) => Number.isInteger(c.id) && c.id > 0);
  if (!users.length || !start || !end) return new Map();

  const result = await db.query(
    `
      WITH u AS (
        SELECT * FROM UNNEST($1::int[], $2::text[]) AS t(user_id, email)
      ),
      p AS (
        SELECT u.user_id, pv.fecha_inicio, pv.fecha_fin, pv.fecha_inicio_hora, pv.fecha_fin_hora
        FROM permisos_vacaciones pv
        JOIN u ON pv.user_id = u.user_id
          OR (pv.user_id IS NULL AND u.email <> '' AND LOWER(COALESCE(pv.user_email, '')) = u.email)
        WHERE LOWER(COALESCE(pv.tipo_solicitud, '')) = 'permiso'
          AND (
            LOWER(COALESCE(pv.status, '')) IN ('approved', 'aprobado')
            OR (LOWER(COALESCE(pv.status, '')) = 'partially_approved' AND pv.aprobacion_final_at IS NOT NULL)
          )
      )
      SELECT user_id, to_char((fecha_inicio_hora AT TIME ZONE '${ATTENDANCE_TIMEZONE}')::date, 'YYYY-MM-DD') AS day,
        CASE
          WHEN (fecha_fin_hora AT TIME ZONE '${ATTENDANCE_TIMEZONE}')::date > (fecha_inicio_hora AT TIME ZONE '${ATTENDANCE_TIMEZONE}')::date THEN NULL
          ELSE (EXTRACT(HOUR FROM fecha_fin_hora AT TIME ZONE '${ATTENDANCE_TIMEZONE}') * 60
            + EXTRACT(MINUTE FROM fecha_fin_hora AT TIME ZONE '${ATTENDANCE_TIMEZONE}'))::int
        END AS end_minutes
      FROM p
      WHERE fecha_inicio_hora IS NOT NULL AND fecha_fin_hora IS NOT NULL
        AND (fecha_inicio_hora AT TIME ZONE '${ATTENDANCE_TIMEZONE}')::date BETWEEN $3::date AND $4::date
        AND EXTRACT(HOUR FROM fecha_inicio_hora AT TIME ZONE '${ATTENDANCE_TIMEZONE}') * 60
          + EXTRACT(MINUTE FROM fecha_inicio_hora AT TIME ZONE '${ATTENDANCE_TIMEZONE}') <= $5::int
      UNION
      SELECT p.user_id, to_char(gs::date, 'YYYY-MM-DD') AS day, NULL::int AS end_minutes
      FROM p
      CROSS JOIN LATERAL generate_series(
        GREATEST(p.fecha_inicio, $3::date),
        LEAST(COALESCE(p.fecha_fin, p.fecha_inicio), $4::date),
        INTERVAL '1 day'
      ) AS gs
      WHERE (p.fecha_inicio_hora IS NULL OR p.fecha_fin_hora IS NULL)
        AND p.fecha_inicio IS NOT NULL
    `,
    [users.map((u) => u.id), users.map((u) => u.email), start, end, LATE_BASE_MINUTES + LATE_TOLERANCE_MINUTES],
  );

  return (result.rows || []).reduce((map, row) => {
    const key = `${row.user_id}:${normalizeDateKey(row.day)}`;
    const limit = row.end_minutes == null ? Infinity : Number(row.end_minutes) + LATE_TOLERANCE_MINUTES;
    map.set(key, Math.max(map.get(key) ?? -Infinity, limit));
    return map;
  }, new Map());
};

// La entrada no es atraso si ese dia hay exencion y la marca es hasta el limite (Set = todo el dia).
const isLateExempt = (exemptions, key, entryMinutes) => {
  if (!exemptions?.has?.(key)) return false;
  if (!(exemptions instanceof Map)) return true;
  return Number.isFinite(entryMinutes) ? entryMinutes <= exemptions.get(key) : true;
};

const getFollowUpMeetingsMap = async ({ userIds, start, end }) => {
  const normalizedUserIds = [...new Set((Array.isArray(userIds) ? userIds : []).map(Number).filter((value) => Number.isInteger(value) && value > 0))];
  if (!normalizedUserIds.length || !start || !end) return new Map();

  const result = await db.query(
    `
      SELECT
        m.id,
        m.collaborator_id,
        m.scheduled_by_user_id,
        m.breach_date,
        m.breach_type,
        m.meeting_date,
        m.start_time,
        m.duration_minutes,
        m.reason,
        m.calendar_event_id,
        m.calendar_event_link,
        m.calendar_event_calendar_id,
        m.created_at,
        COALESCE(NULLIF(s.fullname, ''), NULLIF(s.name, ''), s.email) AS scheduled_by_name,
        s.email AS scheduled_by_email
      FROM attendance_follow_up_meetings m
      LEFT JOIN users s ON s.id = m.scheduled_by_user_id
      WHERE m.collaborator_id = ANY($1::int[])
        AND m.breach_date BETWEEN $2::date AND $3::date
      ORDER BY m.created_at DESC
    `,
    [normalizedUserIds, start, end],
  );

  return (result.rows || []).reduce((map, row) => {
    map.set(`${row.collaborator_id}:${normalizeDateKey(row.breach_date)}:${normalizeToken(row.breach_type)}`, {
      id: row.id,
      meeting_date: normalizeDateKey(row.meeting_date),
      start_time: row.start_time ? String(row.start_time).slice(0, 5) : null,
      duration_minutes: Number(row.duration_minutes || 30),
      reason: row.reason || null,
      event_id: row.calendar_event_id || null,
      event_link: row.calendar_event_link || null,
      calendar_id: row.calendar_event_calendar_id || null,
      scheduled_by_user_id: row.scheduled_by_user_id || null,
      scheduled_by_name: row.scheduled_by_name || null,
      scheduled_by_email: row.scheduled_by_email || null,
      created_at: row.created_at || null,
    });
    return map;
  }, new Map());
};

const listCollaboratorApprovedPermissions = async ({
  userId,
  userEmail,
  start,
  end,
}) => {
  const normalizedUserId = Number(userId);
  const normalizedEmail = String(userEmail || "").trim().toLowerCase();
  if (!start || !end || (!Number.isInteger(normalizedUserId) && !normalizedEmail)) return [];

  const result = await db.query(
    `
      SELECT
        id,
        user_id,
        user_email,
        tipo_solicitud,
        tipo_permiso,
        es_emergencia,
        status,
        fecha_inicio,
        fecha_fin,
        fecha_inicio_hora,
        fecha_fin_hora,
        duracion_horas,
        duracion_dias,
        created_at
      FROM permisos_vacaciones
      WHERE (
        ($1::int IS NOT NULL AND user_id = $1)
        OR ($2::text <> '' AND LOWER(COALESCE(user_email, '')) = $2)
      )
        AND LOWER(COALESCE(tipo_solicitud, '')) = 'permiso'
        AND (
          LOWER(COALESCE(status, '')) IN ('approved', 'aprobado')
          OR (
            LOWER(COALESCE(status, '')) = 'partially_approved'
            AND aprobacion_final_at IS NOT NULL
          )
        )
        AND (
          (
            fecha_inicio_hora IS NOT NULL
            AND fecha_fin_hora IS NOT NULL
            AND fecha_fin_hora >= $3::date
            AND fecha_inicio_hora < ($4::date + INTERVAL '1 day')
          )
          OR (
            (fecha_inicio_hora IS NULL OR fecha_fin_hora IS NULL)
            AND daterange(
              COALESCE(fecha_inicio, $3::date),
              COALESCE(fecha_fin + 1, COALESCE(fecha_inicio, $4::date) + 1),
              '[)'
            ) && daterange($3::date, ($4::date + 1), '[)')
          )
        )
      ORDER BY COALESCE(fecha_inicio_hora, fecha_inicio::timestamptz) DESC, id DESC
    `,
    [Number.isInteger(normalizedUserId) ? normalizedUserId : null, normalizedEmail, start, end],
  );

  return (result.rows || []).map((row) => ({
    ...row,
    is_hourly: Boolean(row?.fecha_inicio_hora && row?.fecha_fin_hora),
  }));
};

// El rango del workspace es inclusivo; el calculo del informe usa [from, to).
const nextDayKey = (dateKey) => new Date(Date.parse(`${dateKey}T00:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

// Salidas operacionales y teletrabajo partidos por dia calendario (Ecuador): lo que pasa de medianoche
// cuenta en el dia siguiente y nada se repite. Se lee attendance_exceptions directo: la fila diaria
// muestra una sola salida por dia. Las salidas sin regreso, o de mas de 16 h (misma regla del informe de
// horas extra: regreso olvidado), se listan sin horas para que se declaren.
const isTeleworkException = (row = {}) =>
  normalizeToken(row.operational_category) === "teletrabajo"
  || /teletrabajo/i.test(`${row.operational_destination_label || ""} ${row.description || ""}`);

const loadExitSegments = async ({ userIds, start, end }) => {
  const ids = [...new Set((userIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (!ids.length || !start || !end) return [];
  const { rows } = await db.query(
    `
      SELECT id, user_id, to_char(date, 'YYYY-MM-DD') AS day, start_time, return_time,
             operational_category, operational_destination_label, operational_destination_city, description
        FROM attendance_exceptions
       WHERE user_id = ANY($1::int[])
         AND start_time IS NOT NULL
         AND LOWER(COALESCE(type, '')) = ANY($4::text[])
         AND date <= $3::date
         AND COALESCE((return_time AT TIME ZONE '${ATTENDANCE_TIMEZONE}')::date, date) >= $2::date
       ORDER BY start_time
    `,
    [ids, start, end, [...OPERATIONAL_EXCEPTION_TYPES]],
  );

  const segments = [];
  rows.forEach((exit) => {
    const base = {
      exception_id: exit.id,
      user_id: Number(exit.user_id),
      telework: isTeleworkException(exit),
      category: exit.operational_category || null,
      destination: exit.operational_destination_label || null,
      city: exit.operational_destination_city || null,
      started_on: exit.day,
    };
    const durationSeconds = exit.return_time ? (Date.parse(exit.return_time) - Date.parse(exit.start_time)) / 1000 : 0;
    const tooLong = durationSeconds > MAX_EXIT_SECONDS;
    if (!exit.return_time || durationSeconds <= 0 || tooLong) {
      if (exit.day >= start && exit.day <= end) {
        segments.push({
          ...base,
          day: exit.day,
          start: new Date(exit.start_time).toISOString(),
          end: tooLong ? new Date(exit.return_time).toISOString() : null,
          seconds: 0,
          day_type: dayTypeOf(exit.day),
          open: !tooLong,
          too_long: tooLong,
          continued: false,
        });
      }
      return;
    }
    splitByDay(exit.start_time, exit.return_time).forEach((segment, index) => {
      if (segment.day < start || segment.day > end) return;
      segments.push({
        ...base,
        day: segment.day,
        start: segment.start,
        end: segment.end,
        ends_at_midnight: segment.endsAtMidnight,
        // Por minuto de reloj, igual que las horas extra: asi ambas cifras coinciden.
        seconds: (Math.floor(Date.parse(segment.end) / 60000) - Math.floor(Date.parse(segment.start) / 60000)) * 60,
        day_type: dayTypeOf(segment.day),
        open: false,
        continued: index > 0,
      });
    });
  });
  return segments;
};

const withExitHours = (metrics, segments = []) => ({
  ...metrics,
  operational_hours: sumSegmentHours(segments, false),
  telework_hours: sumSegmentHours(segments, true),
});

const sumSegmentHours = (segments = [], telework) => Number((segments
  .filter((segment) => segment.telework === telework)
  .reduce((sum, segment) => sum + segment.seconds, 0) / 3600).toFixed(2));

// Mismas horas que el informe mensual de horas extras: marcaciones + salidas operacionales/teletrabajo - atrasos.
// Si falla no se rompe el expediente: solo faltan esas dos cifras.
const loadReportOvertime = async ({ userIds, start, end }) => {
  try {
    return await computeOvertimeTotalsByUser({ userIds, from: start, to: nextDayKey(end) });
  } catch (error) {
    logger.warn({ err: error }, "[ATTENDANCE WORKSPACE] No se pudieron calcular las horas extras del informe");
    return new Map();
  }
};

const withReportOvertime = (metrics, totals) => ({
  ...metrics,
  declared_overtime_seconds: totals ? totals.declaredSeconds : 0,
  report_overtime_seconds: totals ? totals.netSeconds : 0,
  // Desglose de la misma regla del informe: marcacion, salidas operacionales y teletrabajo nunca se mezclan.
  system_overtime_seconds: totals ? totals.systemSeconds : 0,
  operational_overtime_seconds: totals ? totals.operationalSeconds : 0,
  telework_overtime_seconds: totals ? totals.teleworkSeconds : 0,
  kpi_only_overtime_seconds: totals ? totals.kpiOnlySeconds : 0,
  payable_overtime_seconds: totals ? totals.payableSeconds : 0,
  // Horas extra por tipo de dia, para TH: feriado y fin de semana van separados.
  holiday_overtime_seconds: totals ? totals.holidaySeconds : 0,
  weekend_overtime_seconds: totals ? totals.weekendSeconds : 0,
  weekday_overtime_seconds: totals ? totals.weekdaySeconds : 0,
});

const buildBaseMetrics = () => ({
  attendance_days: 0,
  completed_days: 0,
  open_days: 0,
  discrepancy_days: 0,
  days_with_geo: 0,
  breaches_total: 0,
  late_breaches: 0,
  lunch_breaches: 0,
  unexpected_exits: 0,
  irregular_exits: 0,
  open_shift_breaches: 0,
  real_overtime_hours: 0,
  real_overtime_seconds: 0,
  declared_overtime_seconds: 0,
  report_overtime_seconds: 0,
  operational_hours: 0,
  telework_hours: 0,
});

// Unica regla de incumplimientos por dia: la usan los indicadores y la lista, asi siempre cuadran.
// `exemptions`: dias con justificacion de atraso o permiso aprobado al inicio de la jornada.
const evaluateRowBreaches = (row = {}, exemptions = new Set(), todayKey = todayKeyInTimezone()) => {
  const userId = Number(row.user_id || 0);
  const dateKey = normalizeDateKey(row.date);
  const lateMinutes = computeLateMinutes(row.entry_time);
  const lunchMinutes = computeLunchMinutes(row);
  const exceptionType = normalizeToken(row.exception_type);
  const breaches = [];

  if (Number.isFinite(lateMinutes) && lateMinutes > LATE_TOLERANCE_MINUTES && isBusinessDay(dateKey) && !isLateExempt(exemptions, `${userId}:${dateKey}`, LATE_BASE_MINUTES + lateMinutes)) {
    breaches.push({
      breach_type: "late_without_justification",
      breach_label: "Llegada tarde sin justificacion",
      detail: `Entrada registrada con ${lateMinutes} minutos de atraso.`,
    });
  }
  if (Number.isFinite(lunchMinutes) && lunchMinutes > 60) {
    breaches.push({
      breach_type: "lunch_over_60",
      breach_label: "Almuerzo mayor a 60 minutos",
      detail: `El almuerzo registrado fue de ${lunchMinutes} minutos.`,
    });
  }
  // La salida que crea la app desde un permiso aprobado (tipo permiso, o medico si es de salud) no es irregular
  // cuando ese dia hay un permiso aprobado (time_off_type viene del join con permisos_vacaciones aprobados).
  const exitCoveredByPermission = (exceptionType === "permiso" || exceptionType === "medico")
    && normalizeToken(row.time_off_type) === "permiso";
  if (exceptionType && !isOperationalExceptionType(exceptionType) && !exitCoveredByPermission) {
    const unexpected = isUnexpectedExitType(exceptionType);
    breaches.push({
      breach_type: unexpected ? "unexpected_exit" : "irregular_exit",
      breach_label: unexpected ? "Salida imprevista" : "Salida irregular",
      detail: row.exception_description || `Excepcion registrada con tipo ${exceptionType}.`,
    });
  }
  // La jornada de hoy todavia puede cerrarse: solo cuenta como abierta desde el dia siguiente.
  if (row.attendance_status && row.attendance_status !== "completed" && dateKey < todayKey) {
    breaches.push({
      breach_type: "open_shift",
      breach_label: "Jornada abierta o incompleta",
      detail: "La jornada no quedo cerrada correctamente para la fecha consultada.",
    });
  }
  return { breaches, lateMinutes, lunchMinutes };
};

const BREACH_METRIC_KEY = {
  late_without_justification: "late_breaches",
  lunch_over_60: "lunch_breaches",
  unexpected_exit: "irregular_exits",
  irregular_exit: "irregular_exits",
  open_shift: "open_shift_breaches",
};

const buildMetricsFromRows = (rows = [], exemptions = new Set()) => {
  const metrics = buildBaseMetrics();
  const todayKey = todayKeyInTimezone();

  rows.forEach((row) => {
    metrics.attendance_days += 1;
    if (row.attendance_status === "completed") metrics.completed_days += 1;
    if (row.attendance_status !== "completed") metrics.open_days += 1;
    if (row.has_discrepancy) metrics.discrepancy_days += 1;
    if (row.has_geo) metrics.days_with_geo += 1;

    const { breaches } = evaluateRowBreaches(row, exemptions, todayKey);
    breaches.forEach(({ breach_type: type }) => {
      metrics.breaches_total += 1;
      metrics[BREACH_METRIC_KEY[type]] += 1;
      if (type === "unexpected_exit") metrics.unexpected_exits += 1;
    });

    const overtimeSeconds = Number.isFinite(Number(row.real_overtime_seconds))
      ? Math.max(0, Math.round(Number(row.real_overtime_seconds || 0)))
      : Math.max(0, Math.round(Number(row.real_overtime_hours || 0) * 3600));
    metrics.real_overtime_seconds += overtimeSeconds;
    metrics.real_overtime_hours += overtimeSeconds / 3600;
  });

  metrics.real_overtime_hours = Number(metrics.real_overtime_hours.toFixed(6));

  return metrics;
};

const buildIncidentEntries = ({
  rows = [],
  exemptions = new Set(),
  collaboratorMap = new Map(),
  followUpMeetingsMap = new Map(),
}) => {
  const todayKey = todayKeyInTimezone();
  return rows.flatMap((row) => {
    const userId = Number(row.user_id || 0);
    const collaborator = collaboratorMap.get(userId) || {};
    const { breaches, lateMinutes, lunchMinutes } = evaluateRowBreaches(row, exemptions, todayKey);

    return breaches.map((breach) => ({
      user_id: userId,
      fullname: collaborator.fullname || row.fullname || null,
      email: collaborator.email || row.email || null,
      department_name: collaborator.department_name || row.department_name || null,
      cargo: collaborator.cargo || null,
      cedula: collaborator.cedula || null,
      date: row.date,
      attendance_status: row.attendance_status || null,
      entry_time: row.entry_time || null,
      lunch_start_time: row.lunch_start_time || null,
      lunch_end_time: row.lunch_end_time || null,
      exit_time: row.exit_time || null,
      exception_type: row.exception_type || null,
      exception_description: row.exception_description || null,
      operational_hours: Number(row.operational_elapsed_hours || 0),
      real_overtime_hours: Number(row.real_overtime_hours || 0),
      real_overtime_seconds: Number(row.real_overtime_seconds || 0),
      ...breach,
      late_minutes: lateMinutes,
      lunch_minutes: lunchMinutes,
      follow_up_meeting:
        followUpMeetingsMap.get(`${userId}:${normalizeDateKey(row.date)}:${breach.breach_type}`) || null,
    }));
  });
};

// Justificaciones de atraso aprobadas + permisos que cubren el inicio de la jornada.
const loadLateExemptions = async ({ collaborators, start, end }) => {
  const userIds = collaborators.map((c) => Number(c.user_id));
  const [justifications, permissionDays] = await Promise.all([
    getApprovedJustificationsMap({ userIds, start, end }),
    getPermissionLateExemptions({ collaborators, start, end }),
  ]);
  const exemptions = new Map(permissionDays);
  for (const key of justifications.keys()) exemptions.set(key, Infinity);
  return exemptions;
};

const resolveWorkspaceRows = async ({
  start,
  end,
  requesterId,
  userIds,
}) => {
  if (!Array.isArray(userIds) || !userIds.length) return [];
  const { query, params, filterRows } = await buildAttendanceRangeQuery({
    start,
    end,
    isAdminScope: true,
    hasExplicitTarget: false,
    targetUserId: null,
    userIds,
    departmentId: null,
    requesterId,
    status: null,
    onlyDiscrepancies: false,
    onlyWithGeo: false,
  });
  const result = await db.query(query, params);
  return filterRows(result.rows) || [];
};

const validateWorkspaceFilters = (filters = {}) => {
  const normalized = normalizeAttendanceRangeFilters(filters);
  if (!normalized.start || !normalized.end) {
    const error = new Error("Fechas de inicio y fin requeridas");
    error.status = 400;
    throw error;
  }
  if (normalized.dateRangeError) {
    const error = new Error("La fecha de fin no puede ser anterior a la fecha de inicio");
    error.status = 400;
    throw error;
  }
  return normalized;
};

const buildOverviewSummary = ({ collaborators = [], breaches = [], metricsByUser = new Map() }) => {
  let realOvertimeHours = 0;
  let realOvertimeSeconds = 0;
  let declaredOvertimeSeconds = 0;
  let reportOvertimeSeconds = 0;
  let operationalHours = 0;
  let teleworkHours = 0;
  let unexpectedExits = 0;
  let collaboratorsWithBreaches = 0;
  const breakdown = Object.fromEntries(["system_overtime_seconds","operational_overtime_seconds","telework_overtime_seconds","kpi_only_overtime_seconds","payable_overtime_seconds","holiday_overtime_seconds","weekend_overtime_seconds","weekday_overtime_seconds"].map((key) => [key, 0]));

  collaborators.forEach((collaborator) => {
    const metrics = metricsByUser.get(Number(collaborator.user_id)) || buildBaseMetrics();
    realOvertimeHours += Number(metrics.real_overtime_hours || 0);
    realOvertimeSeconds += Number(metrics.real_overtime_seconds || 0);
    declaredOvertimeSeconds += Number(metrics.declared_overtime_seconds || 0);
    reportOvertimeSeconds += Number(metrics.report_overtime_seconds || 0);
    Object.keys(breakdown).forEach((key) => { breakdown[key] += Number(metrics[key] || 0); });
    operationalHours += Number(metrics.operational_hours || 0);
    teleworkHours += Number(metrics.telework_hours || 0);
    unexpectedExits += Number(metrics.unexpected_exits || 0);
    if (Number(metrics.breaches_total || 0) > 0) collaboratorsWithBreaches += 1;
  });

  return {
    collaborators_total: collaborators.length,
    collaborators_with_breaches: collaboratorsWithBreaches,
    breaches_total: breaches.length,
    real_overtime_hours: Number(realOvertimeHours.toFixed(6)),
    real_overtime_seconds: realOvertimeSeconds,
    declared_overtime_seconds: declaredOvertimeSeconds,
    report_overtime_seconds: reportOvertimeSeconds,
    ...breakdown,
    operational_hours: Number(operationalHours.toFixed(2)),
    telework_hours: Number(teleworkHours.toFixed(2)),
    unexpected_exits: unexpectedExits,
  };
};

const getAttendanceWorkspaceOverview = async (filters = {}, requesterUser = {}) => {
  const normalized = validateWorkspaceFilters(filters);
  const collaborators = await listScopedCollaborators({
    search: filters.search,
    departmentId: normalized.departmentId,
    includeInactive: String(filters.includeInactive || "").toLowerCase() === "true",
  });

  const collaboratorIds = collaborators.map((row) => Number(row.user_id)).filter((value) => Number.isInteger(value) && value > 0);
  const rows = await resolveWorkspaceRows({
    start: normalized.start,
    end: normalized.end,
    requesterId: Number(requesterUser?.id || 0),
    userIds: collaboratorIds,
  });
  const exemptions = await loadLateExemptions({ collaborators, start: normalized.start, end: normalized.end });
  const followUpMeetings = await getFollowUpMeetingsMap({
    userIds: collaboratorIds,
    start: normalized.start,
    end: normalized.end,
  });

  const groupedRows = rows.reduce((map, row) => {
    const key = Number(row.user_id || 0);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
    return map;
  }, new Map());

  const reportOvertime = await loadReportOvertime({ userIds: collaboratorIds, start: normalized.start, end: normalized.end });
  const exitSegments = await loadExitSegments({ userIds: collaboratorIds, start: normalized.start, end: normalized.end });
  const segmentsByUser = exitSegments.reduce((map, segment) => {
    if (!map.has(segment.user_id)) map.set(segment.user_id, []);
    map.get(segment.user_id).push(segment);
    return map;
  }, new Map());
  const metricsByUser = new Map();
  collaborators.forEach((collaborator) => {
    const userRows = groupedRows.get(Number(collaborator.user_id)) || [];
    metricsByUser.set(
      Number(collaborator.user_id),
      withExitHours(
        withReportOvertime(buildMetricsFromRows(userRows, exemptions), reportOvertime.get(Number(collaborator.user_id))),
        segmentsByUser.get(Number(collaborator.user_id)),
      ),
    );
  });

  const collaboratorMap = new Map(
    collaborators.map((collaborator) => [Number(collaborator.user_id), collaborator]),
  );
  const breaches = buildIncidentEntries({
    rows,
    exemptions,
    collaboratorMap,
    followUpMeetingsMap: followUpMeetings,
  });

  return {
    ok: true,
    data: collaborators.map((collaborator) => ({
      ...collaborator,
      metrics: metricsByUser.get(Number(collaborator.user_id)) || buildBaseMetrics(),
    })),
    summary: buildOverviewSummary({
      collaborators,
      breaches,
      metricsByUser,
    }),
    meta: {
      start: normalized.start,
      end: normalized.end,
      rangeDays: normalized.rangeDays,
      exceedsRecommendedRange: normalized.exceedsRecommendedRange,
      warnings: normalized.exceedsRecommendedRange
        ? ["El rango seleccionado supera los 31 dias recomendados"]
        : [],
    },
  };
};

const getAttendanceWorkspaceCollaborator = async (userId, filters = {}, requesterUser = {}) => {
  const normalized = validateWorkspaceFilters(filters);
  const collaboratorRes = await db.query(
    `
      SELECT
        u.id AS user_id,
        COALESCE(NULLIF(u.fullname, ''), NULLIF(u.name, ''), u.email) AS fullname,
        u.email,
        u.role,
        u.active,
        u.department_id,
        d.name AS department_name,
        cp.profile->'laboral'->>'cargo' AS cargo,
        cp.profile->'personal'->>'cedula' AS cedula
      FROM users u
      LEFT JOIN departments d ON d.id = u.department_id
      LEFT JOIN collaborator_profiles cp ON cp.user_id = u.id
      WHERE u.id = $1
      LIMIT 1
    `,
    [userId],
  );

  const collaborator = collaboratorRes.rows?.[0];
  if (!collaborator) {
    const error = new Error("Colaborador no encontrado");
    error.status = 404;
    throw error;
  }

  const rows = await resolveWorkspaceRows({
    start: normalized.start,
    end: normalized.end,
    requesterId: Number(requesterUser?.id || 0),
    userIds: [Number(userId)],
  });
  const exemptions = await loadLateExemptions({ collaborators: [collaborator], start: normalized.start, end: normalized.end });
  const followUpMeetings = await getFollowUpMeetingsMap({
    userIds: [Number(userId)],
    start: normalized.start,
    end: normalized.end,
  });
  const reportOvertime = await loadReportOvertime({ userIds: [Number(userId)], start: normalized.start, end: normalized.end });
  const exitSegments = await loadExitSegments({ userIds: [Number(userId)], start: normalized.start, end: normalized.end });
  const collaboratorMap = new Map([[Number(userId), collaborator]]);
  const incidents = buildIncidentEntries({
    rows,
    exemptions,
    collaboratorMap,
    followUpMeetingsMap: followUpMeetings,
  });
  const permissions = await listCollaboratorApprovedPermissions({
    userId: Number(userId),
    userEmail: collaborator.email,
    start: normalized.start,
    end: normalized.end,
  });

  return {
    ok: true,
    data: {
      collaborator,
      summary: withExitHours(withReportOvertime(buildMetricsFromRows(rows, exemptions), reportOvertime.get(Number(userId))), exitSegments),
      // Salidas operacionales y teletrabajo por dia: lo que pasa de medianoche va al dia siguiente.
      exit_segments: exitSegments,
      // Un registro por salida, teletrabajo o marcacion con horas extras; y las salidas sin regreso a tiempo.
      overtime_records: reportOvertime.get(Number(userId))?.rows || [],
      overtime_open_exits: reportOvertime.get(Number(userId))?.openExits || [],
      rows,
      incidents,
      permissions,
    },
    meta: {
      start: normalized.start,
      end: normalized.end,
      rangeDays: normalized.rangeDays,
      exceedsRecommendedRange: normalized.exceedsRecommendedRange,
      warnings: normalized.exceedsRecommendedRange
        ? ["El rango seleccionado supera los 31 dias recomendados"]
        : [],
    },
  };
};

const getAttendanceWorkspaceBreaches = async (filters = {}, requesterUser = {}) => {
  const normalized = validateWorkspaceFilters(filters);
  const collaborators = await listScopedCollaborators({
    search: filters.search,
    departmentId: normalized.departmentId,
    includeInactive: String(filters.includeInactive || "").toLowerCase() === "true",
  });

  const scopedIds = collaborators.map((row) => Number(row.user_id));
  const requestedIds = Array.isArray(normalized.userIds) && normalized.userIds.length
    ? normalized.userIds.filter((value) => scopedIds.includes(value))
    : scopedIds;

  const rows = await resolveWorkspaceRows({
    start: normalized.start,
    end: normalized.end,
    requesterId: Number(requesterUser?.id || 0),
    userIds: requestedIds,
  });
  const exemptions = await loadLateExemptions({
    collaborators: collaborators.filter((c) => requestedIds.includes(Number(c.user_id))),
    start: normalized.start,
    end: normalized.end,
  });
  const followUpMeetings = await getFollowUpMeetingsMap({
    userIds: requestedIds,
    start: normalized.start,
    end: normalized.end,
  });
  const collaboratorMap = new Map(
    collaborators.map((collaborator) => [Number(collaborator.user_id), collaborator]),
  );
  const incidents = buildIncidentEntries({
    rows,
    exemptions,
    collaboratorMap,
    followUpMeetingsMap: followUpMeetings,
  });

  return {
    ok: true,
    data: incidents,
    summary: {
      breaches_total: incidents.length,
      collaborators_total: requestedIds.length,
      collaborators_with_breaches: new Set(incidents.map((incident) => incident.user_id)).size,
    },
    meta: {
      start: normalized.start,
      end: normalized.end,
      userIds: requestedIds,
    },
  };
};

// Reporte de salidas operacionales de todos los colaboradores del alcance. Lee attendance_exceptions
// directo (no las filas diarias, que muestran solo una salida por dia y exigen marcacion de jornada).
// El frontend arma una fila por marcacion (inicio, llegada, almuerzo, salida del destino, regreso).
const OPERATIONAL_EXIT_TYPES = ["operacion_campo", "operacion_de_campo", "salida_oficina", "viaje", "campo"];
const OPERATIONAL_MARK_FIELDS = ["start", "arrival", "op_lunch_start", "op_lunch_end", "departure", "return"];
const parseLatLng = (value) => {
  const [lat, lng] = String(value || "").split(",").map((part) => Number(part.trim()));
  return Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { lat, lng } : null;
};
const getAttendanceWorkspaceOperationalExits = async (filters = {}) => {
  const normalized = validateWorkspaceFilters(filters);
  const collaborators = await listScopedCollaborators({
    search: filters.search,
    departmentId: normalized.departmentId,
    includeInactive: String(filters.includeInactive || "").toLowerCase() === "true",
  });
  const names = new Map(collaborators.map((row) => [Number(row.user_id), row.fullname]));
  const userIds = [...names.keys()].filter((value) => Number.isInteger(value) && value > 0);
  if (!userIds.length) return { ok: true, data: [], meta: { start: normalized.start, end: normalized.end } };
  const { rows } = await db.query(
    `SELECT e.id, e.user_id, e.date, e.operational_category, e.operational_destination_city,
            ${OPERATIONAL_MARK_FIELDS.map((f) => `e.${f}_time, e.${f}_location`).join(", ")}
       FROM attendance_exceptions e
      WHERE e.user_id = ANY($1::int[])
        AND e.date BETWEEN $2::date AND $3::date
        AND LOWER(COALESCE(e.type, '')) = ANY($4::text[])
      ORDER BY e.date, e.start_time NULLS LAST, e.id`,
    [userIds, normalized.start, normalized.end, OPERATIONAL_EXIT_TYPES],
  );
  const data = rows.map((row) => ({
    exception_id: row.id,
    user_id: row.user_id,
    fullname: names.get(Number(row.user_id)) || null,
    date: row.date,
    operational_category: row.operational_category,
    operational_destination_city: row.operational_destination_city,
    geo_points: OPERATIONAL_MARK_FIELDS
      .filter((f) => row[`${f}_time`] || row[`${f}_location`])
      .map((f) => ({ type: f, time: row[`${f}_time`], ...(parseLatLng(row[`${f}_location`]) || {}) })),
  }));
  return { ok: true, data, meta: { start: normalized.start, end: normalized.end } };
};

module.exports = {
  getAttendanceWorkspaceOperationalExits,
  getAttendanceWorkspaceOverview,
  getAttendanceWorkspaceCollaborator,
  getAttendanceWorkspaceBreaches,
  listScopedCollaborators,
  evaluateRowBreaches,
  getPermissionLateExemptions,
  normalizeDateKey,
};
