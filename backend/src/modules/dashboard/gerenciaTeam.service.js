// Control gerencial › Equipo: qué hizo cada colaborador en un período (mes, año o todo el
// historial), con datos que ya registra SPI. Solo lectura.
// Fase 1: asistencia (todos) + comercial (visitas, cronograma, CRM, Business Case).
// - Visitas: prospect_visits / client_visit_logs con status 'visited' (in_visit = aún en curso).
// - Cronograma: misma regla que el módulo de cronogramas (scheduleCoverage.sql.js), un cliente
//   cuenta una vez en el mes aunque esté planificado en varias semanas; en un año se suman los meses.
// - CRM: las actividades "visita" ligadas a una visita registrada (visit_log_id) no se cuentan
//   aquí: ya están en visitas a clientes y se contarían dos veces.
// - Factibilidades: no tienen tabla propia; viven en equipment_purchase_requests.modern_bc_metadata
//   (feasibility.decision.decided_by_id / decided_by_email / decided_at).
// Fase 2: acciones de las demás áreas (ACTION_SOURCES). Cada fuente se consulta aparte: si una
// tabla no existe en un entorno, esa fuente se omite y el resto de la vista sigue.
const db = require("../../config/db");
const logger = require("../../config/logger");
const { SCHEDULE_COVERAGE_LATERAL } = require("../schedules/scheduleCoverage.sql");

const TZ = "America/Guayaquil";
const COMMERCIAL_ROLES = ["comercial", "acp_comercial", "jefe_comercial", "backoffice_comercial", "marketing"];
const LIST_LIMIT = 300;
const pad = (n) => String(n).padStart(2, "0");

function badPeriod() {
  const err = new Error("Período inválido: usa AAAA-MM, AAAA o all");
  err.status = 400;
  return err;
}

// Período: "AAAA-MM" (mes), "AAAA" (año) o "all" (todo el historial). Por defecto, el mes en curso
// en Ecuador. Devuelve el rango [start, next) en fechas.
function periodRange(period) {
  const raw = String(period || "").trim().toLowerCase();
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: TZ }));
  if (raw === "all") {
    return { period: "all", kind: "all", start: "2000-01-01", next: `${now.getFullYear() + 1}-01-01` };
  }
  const y = /^(\d{4})$/.exec(raw);
  if (y) {
    const year = Number(y[1]);
    if (year < 2000 || year > 2100) throw badPeriod();
    return { period: raw, kind: "year", year, start: `${year}-01-01`, next: `${year + 1}-01-01` };
  }
  const m = /^(\d{4})-(\d{2})$/.exec(raw);
  if (raw && !m) throw badPeriod();
  const year = m ? Number(m[1]) : now.getFullYear();
  const mon = m ? Number(m[2]) : now.getMonth() + 1;
  if (mon < 1 || mon > 12 || year < 2000 || year > 2100) throw badPeriod();
  const next = mon === 12 ? `${year + 1}-01-01` : `${year}-${pad(mon + 1)}-01`;
  return { period: `${year}-${pad(mon)}`, kind: "month", year, mon, start: `${year}-${pad(mon)}-01`, next };
}

// Límites del período como timestamptz en hora de Ecuador ($1 = inicio, $2 = fin exclusivo).
const TS_FROM = `($1::date::timestamp AT TIME ZONE '${TZ}')`;
const TS_TO = `($2::date::timestamp AT TIME ZONE '${TZ}')`;
const MONTH_OF = (ts) => `to_char((${ts}) AT TIME ZONE '${TZ}', 'YYYY-MM')`;
// Horas de jornada: entrada → salida menos el almuerzo marcado. total_hours casi nunca se llena
// (copia de prod, sep-2026: 279 de 460 marcaciones), así que no sirve. Sin salida no suma horas.
// Las horas extra no se muestran aquí: tienen su propia regla en el informe oficial de TH.
const WORKED_HOURS = `CASE WHEN r.entry_time IS NOT NULL AND r.exit_time > r.entry_time THEN
    GREATEST(0, EXTRACT(EPOCH FROM (r.exit_time - r.entry_time))
      - COALESCE(CASE WHEN r.lunch_end_time > r.lunch_start_time
                      THEN EXTRACT(EPOCH FROM (r.lunch_end_time - r.lunch_start_time)) END, 0)) / 3600
  END`;
const DECISION = "e.modern_bc_metadata->'feasibility'->'decision'";
const DECIDED_AT = `NULLIF(${DECISION}->>'decided_at', '')::timestamptz`;
const DECIDED_BY_PERSON = `((${DECISION}->>'decided_by_id') = p.id::text OR LOWER(${DECISION}->>'decided_by_email') = p.email)`;
// Cronogramas del período: el último por mes (puede haber reenvíos), con su cobertura.
const SCHEDULES_IN_RANGE = (emailSql) => `
  (SELECT DISTINCT ON (s.year, s.month) s.*
     FROM public.visit_schedules s
    WHERE LOWER(s.user_email) = ${emailSql}
      AND make_date(s.year::int, s.month::int, 1) >= $1::date
      AND make_date(s.year::int, s.month::int, 1) < $2::date
    ORDER BY s.year, s.month, s.id DESC) vs
  ${SCHEDULE_COVERAGE_LATERAL}`;
const NAME_MATCH = (col) => `(LOWER(TRIM(COALESCE(u.fullname, u.name, ''))) = LOWER(TRIM(${col})) OR LOWER(u.email) = LOWER(TRIM(${col})))`;

// Fase 2: cada fuente devuelve (user_id, at, title). Verificadas contra la copia de prod
// (staging local, 2026-12-08): solo entran tablas con datos y un actor identificable.
const ACTION_SOURCES = [
  { key: "st_documents", area: "Servicio", label: "Formularios técnicos generados", sql: `
      SELECT d.created_by AS user_id, d.created_at AS at,
             d.document_code || COALESCE(' · ' || w.client_name, '') AS title
        FROM servicio.workflow_documents d
        LEFT JOIN LATERAL (
          SELECT w0.client_name FROM servicio.workflows w0
           WHERE w0.source_type = d.source_type AND w0.source_id = d.source_id
           ORDER BY w0.id DESC LIMIT 1) w ON TRUE
       WHERE d.created_by IS NOT NULL` },
  { key: "st_activities", area: "Servicio", label: "Actividades técnicas realizadas", sql: `
      SELECT a.user_id, COALESCE(a.execution_recorded_at, a.activity_date::timestamp AT TIME ZONE '${TZ}') AS at,
             a.title
        FROM servicio.cronograma_actividades_tecnicas a
       WHERE a.execution_status = 'realizada' OR a.status = 'completado'` },
  { key: "consumable_dispatches", area: "Logística", label: "Despachos de consumibles", sql: `
      SELECT l.dispatched_by AS user_id, MIN(l.dispatched_at) AS at,
             'Pedido ' || MIN(l.consumable_order_id)::text || COALESCE(' · egreso ' || MAX(l.egreso_number), '') AS title
        FROM public.consumable_dispatch_lines l
       WHERE l.dispatched_by IS NOT NULL AND l.dispatched_at IS NOT NULL
       GROUP BY l.dispatched_by, COALESCE(l.dispatch_batch_id::text, l.egreso_number, l.consumable_order_id::text || '-' || l.dispatch_date::text)` },
  // Las actas de despacho guardan el NOMBRE de quien despacha (no el id): se cruza por nombre o correo.
  { key: "equipment_dispatch_acts", area: "Logística", label: "Actas de despacho de equipos", sql: `
      SELECT u.id AS user_id, e.delivery_act_dispatched_at AS at, COALESCE(e.client_name, 'Equipo') AS title
        FROM public.equipment_purchase_requests e
        JOIN public.users u ON ${NAME_MATCH("e.delivery_act_dispatched_by")}
       WHERE e.delivery_act_dispatched_at IS NOT NULL
      UNION ALL
      SELECT u.id, p.delivery_act_dispatched_at, 'Compra privada'
        FROM public.private_purchase_requests p
        JOIN public.users u ON ${NAME_MATCH("p.delivery_act_dispatched_by")}
       WHERE p.delivery_act_dispatched_at IS NOT NULL` },
  { key: "consumable_orders_approved", area: "Operaciones", label: "Pedidos de consumibles aprobados", sql: `
      SELECT o.approved_by AS user_id, o.approved_at AS at, 'Pedido ' || o.id::text AS title
        FROM public.consumable_orders o
       WHERE o.approved_by IS NOT NULL AND o.approved_at IS NOT NULL` },
  { key: "availability_closed", area: "Operaciones", label: "Disponibilidades resueltas", sql: `
      SELECT a.closed_by AS user_id, a.closed_at AS at, COALESCE(a.equipment_name, 'Disponibilidad') AS title
        FROM public.bc_availability_requests a
       WHERE a.closed_by IS NOT NULL AND a.closed_at IS NOT NULL` },
  { key: "swaps_reviewed", area: "Operaciones", label: "Canjes revisados", sql: `
      SELECT s.reviewed_by AS user_id, s.reviewed_at AS at, 'Canje ' || s.id::text AS title
        FROM public.consumable_swaps s
       WHERE s.reviewed_by IS NOT NULL AND s.reviewed_at IS NOT NULL` },
  { key: "quality_records", area: "Calidad", label: "Registros de calidad", sql: `
      SELECT c.created_by AS user_id, c.created_at AS at, 'Registro ' || c.module_code AS title
        FROM public.calidad_registros c
       WHERE c.created_by IS NOT NULL AND c.deleted_at IS NULL` },
  { key: "applicant_stages", area: "Talento Humano", label: "Etapas de selección evaluadas", sql: `
      SELECT s.completed_by AS user_id, s.completed_at AS at, 'Postulación · ' || COALESCE(s.stage, 'etapa') AS title
        FROM public.applicant_stage_results s
       WHERE s.completed_by IS NOT NULL AND s.completed_at IS NOT NULL` },
  { key: "collab_deliveries", area: "Talento Humano", label: "Entregas a colaboradores", sql: `
      SELECT d.delivered_by AS user_id,
             COALESCE(d.delivery_date::timestamp AT TIME ZONE '${TZ}', d.created_at) AS at,
             'Entrega a ' || COALESCE(r.fullname, r.name, r.email, 'colaborador') AS title
        FROM public.collab_deliveries d
        LEFT JOIN public.users r ON r.id = d.user_id
       WHERE d.delivered_by IS NOT NULL` },
  { key: "personnel_hr", area: "Talento Humano", label: "Requisiciones aprobadas (TH)", sql: `
      SELECT r.approved_by_hr AS user_id, r.hr_approval_date AT TIME ZONE '${TZ}' AS at, COALESCE(r.position_title, 'Requisición') AS title
        FROM public.personnel_requests r
       WHERE r.approved_by_hr IS NOT NULL AND r.hr_approval_date IS NOT NULL` },
  { key: "travel_th", area: "Talento Humano", label: "Viáticos aprobados (TH)", sql: `
      SELECT t.talento_approved_by_user_id AS user_id, t.talento_approved_at AS at, 'Viático ' || t.id::text AS title
        FROM public.travel_allowances t
       WHERE t.talento_approved_by_user_id IS NOT NULL AND t.talento_approved_at IS NOT NULL` },
  { key: "personnel_finance", area: "Finanzas", label: "Requisiciones aprobadas (Finanzas)", sql: `
      SELECT r.approved_by_finance AS user_id, r.finance_approval_date AT TIME ZONE '${TZ}' AS at, COALESCE(r.position_title, 'Requisición') AS title
        FROM public.personnel_requests r
       WHERE r.approved_by_finance IS NOT NULL AND r.finance_approval_date IS NOT NULL` },
  { key: "travel_finance", area: "Finanzas", label: "Viáticos aprobados (Finanzas)", sql: `
      SELECT t.finance_approved_by_user_id AS user_id, t.finance_approved_at AS at, 'Viático ' || t.id::text AS title
        FROM public.travel_allowances t
       WHERE t.finance_approved_by_user_id IS NOT NULL AND t.finance_approved_at IS NOT NULL` },
  { key: "tickets_resolved", area: "TI", label: "Tickets de soporte resueltos", sql: `
      SELECT t.assigned_ti_user_id AS user_id, t.resolved_at AS at, COALESCE(t.code || ' · ', '') || COALESCE(t.title, 'Ticket') AS title
        FROM public.support_tickets t
       WHERE t.assigned_ti_user_id IS NOT NULL AND t.resolved_at IS NOT NULL` },
  { key: "ti_actas", area: "TI", label: "Actas de equipos de TI", sql: `
      SELECT a.generated_by AS user_id, a.generated_at AS at, COALESCE(a.acta_code, 'Acta') || COALESCE(' · ' || a.recipient_nombre, '') AS title
        FROM public.ti_asset_actas a
       WHERE a.generated_by IS NOT NULL AND a.generated_at IS NOT NULL AND a.annulled_at IS NULL` },
  { key: "permits_reviewed", area: "Jefaturas", label: "Permisos revisados como jefe", sql: `
      SELECT p.approver_user_id AS user_id, COALESCE(p.aprobacion_parcial_at, p.aprobacion_final_at, p.updated_at) AS at,
             COALESCE(p.tipo_solicitud, 'Permiso') || COALESCE(' · ' || p.user_fullname, '') AS title
        FROM public.permisos_vacaciones p
       WHERE p.approver_user_id IS NOT NULL AND p.status IN ('approved', 'rejected')` },
  { key: "personnel_manager", area: "Jefaturas", label: "Requisiciones aprobadas como jefe", sql: `
      SELECT r.approved_by_manager AS user_id, r.manager_approval_date AT TIME ZONE '${TZ}' AS at, COALESCE(r.position_title, 'Requisición') AS title
        FROM public.personnel_requests r
       WHERE r.approved_by_manager IS NOT NULL AND r.manager_approval_date IS NOT NULL` },
  { key: "travel_reviewed", area: "Jefaturas", label: "Viáticos revisados como jefe", sql: `
      SELECT t.reviewed_by_user_id AS user_id, t.reviewed_at AS at, 'Viático ' || t.id::text AS title
        FROM public.travel_allowances t
       WHERE t.reviewed_by_user_id IS NOT NULL AND t.reviewed_at IS NOT NULL` },
  { key: "schedules_reviewed", area: "Jefaturas", label: "Cronogramas revisados", sql: `
      SELECT u.id AS user_id, s.reviewed_at AS at,
             'Cronograma ' || s.month::text || '/' || s.year::text || ' · ' || COALESCE(o.fullname, o.name, s.user_email) AS title
        FROM public.visit_schedules s
        JOIN public.users u ON LOWER(u.email) = LOWER(s.reviewed_by_email)
        LEFT JOIN public.users o ON LOWER(o.email) = LOWER(s.user_email)
       WHERE s.reviewed_at IS NOT NULL` },
];
const SOURCE_INFO = ACTION_SOURCES.map(({ key, area, label }) => ({ key, area, label }));

// Consulta una parte opcional (CRM, una fuente de la fase 2): si falla, la vista sigue sin ella.
async function optionalPart(name, fn) {
  try {
    return await fn();
  } catch (error) {
    logger.warn({ area: "gerencia-team", part: name, error: error.message }, "Parte no disponible para la vista de equipo");
    return null;
  }
}

const IN_RANGE = `e.at >= ${TS_FROM} AND e.at < ${TS_TO}`;

async function countActionsByUser(range) {
  const results = await Promise.all(ACTION_SOURCES.map((s) => optionalPart(s.key, async () => {
    const { rows } = await db.query(
      `SELECT e.user_id, COUNT(*)::int AS n FROM (${s.sql}) e WHERE ${IN_RANGE} GROUP BY e.user_id`,
      [range.start, range.next]
    );
    return rows;
  })));
  const byUser = new Map();
  results.forEach((rows, i) => {
    (rows || []).forEach((r) => {
      const uid = Number(r.user_id);
      if (!byUser.has(uid)) byUser.set(uid, {});
      byUser.get(uid)[ACTION_SOURCES[i].key] = r.n;
    });
  });
  const unavailable = ACTION_SOURCES.filter((_, i) => results[i] === null).map((s) => s.key);
  return { byUser, unavailable };
}

async function getTeamActivity({ period, month, department } = {}) {
  const range = periodRange(period || month);
  const dept = String(department || "").trim() || null;

  const { rows } = await db.query(
    `WITH people AS (
       SELECT u.id, COALESCE(u.fullname, u.name, u.email) AS name, LOWER(u.email) AS email, u.role,
              d.name AS department, COALESCE(u.active, true) AS active
         FROM public.users u
         LEFT JOIN public.departments d ON d.id = u.department_id
        WHERE COALESCE(u.username, '') NOT LIKE 'prueba.%'
          AND ($3::text IS NULL OR d.name = $3)
          AND (COALESCE(u.active, true) OR EXISTS (
                SELECT 1 FROM public.user_attendance_records r
                 WHERE r.user_id = u.id AND r.date >= $1::date AND r.date < $2::date))
     )
     SELECT p.*,
            att.days_worked, att.hours, att.days_without_exit, att.pending_regularization,
            pv.prospect_visits, pv.prospects,
            cv.client_visits, cv.clients,
            sch.schedule_months, sch.schedule_status, sch.targets_count, sch.targets_visited,
            bc.bc_created, dec.decisions, dec.feasible, dec.not_feasible
       FROM people p
       LEFT JOIN LATERAL (
         SELECT COUNT(*) FILTER (WHERE r.entry_time IS NOT NULL)::int AS days_worked,
                ROUND(COALESCE(SUM(${WORKED_HOURS}), 0)::numeric, 1) AS hours,
                COUNT(*) FILTER (WHERE r.entry_time IS NOT NULL AND r.exit_time IS NULL)::int AS days_without_exit,
                COUNT(*) FILTER (WHERE r.entry_pending_regularization)::int AS pending_regularization
           FROM public.user_attendance_records r
          WHERE r.user_id = p.id AND r.date >= $1::date AND r.date < $2::date
       ) att ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS prospect_visits,
                COUNT(DISTINCT COALESCE(v.lead_id::text, LOWER(TRIM(v.prospect_name))))::int AS prospects
           FROM public.prospect_visits v
          WHERE LOWER(v.user_email) = p.email AND v.status = 'visited'
            AND v.visit_date >= $1::date AND v.visit_date < $2::date
       ) pv ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS client_visits,
                COUNT(DISTINCT l.client_request_id)::int AS clients
           FROM public.client_visit_logs l
          WHERE LOWER(l.user_email) = p.email AND l.status = 'visited'
            AND l.visit_date >= $1::date AND l.visit_date < $2::date
       ) cv ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS schedule_months,
                (ARRAY_AGG(vs.status))[1] AS schedule_status,
                COALESCE(SUM(cov.targets_count), 0)::int AS targets_count,
                COALESCE(SUM(cov.targets_visited), 0)::int AS targets_visited
           FROM ${SCHEDULES_IN_RANGE("p.email")}
       ) sch ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS bc_created
           FROM public.equipment_purchase_requests e
          WHERE e.request_type = 'business_case' AND e.created_by = p.id
            AND e.created_at >= ${TS_FROM} AND e.created_at < ${TS_TO}
       ) bc ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS decisions,
                COUNT(*) FILTER (WHERE (${DECISION}->>'is_feasible')::boolean)::int AS feasible,
                COUNT(*) FILTER (WHERE NOT (${DECISION}->>'is_feasible')::boolean)::int AS not_feasible
           FROM public.equipment_purchase_requests e
          WHERE ${DECISION} IS NOT NULL AND ${DECIDED_BY_PERSON}
            AND ${DECIDED_AT} >= ${TS_FROM} AND ${DECIDED_AT} < ${TS_TO}
       ) dec ON TRUE
      ORDER BY p.department NULLS LAST, p.name`,
    [range.start, range.next, dept]
  );

  const [crmRows, actions] = await Promise.all([
    optionalPart("crm", async () => {
      const res = await db.query(
        `SELECT a.owner_user_id AS user_id,
                COUNT(*) FILTER (WHERE a.status = 'completed'
                                   AND a.completed_at >= ${TS_FROM} AND a.completed_at < ${TS_TO})::int AS crm_done,
                COUNT(*) FILTER (WHERE a.status = 'scheduled' AND a.scheduled_at < NOW()
                                   AND a.scheduled_at >= ${TS_FROM} AND a.scheduled_at < ${TS_TO})::int AS crm_overdue
           FROM crm.crm_activities a
          WHERE a.deleted_at IS NULL
            AND NOT (a.activity_type = 'visita' AND a.visit_log_id IS NOT NULL)
          GROUP BY a.owner_user_id`,
        [range.start, range.next]
      );
      return res.rows;
    }),
    countActionsByUser(range),
  ]);
  const crmByUser = new Map((crmRows || []).map((r) => [Number(r.user_id), r]));

  const people = rows.map((r) => {
    const crm = crmByUser.get(Number(r.id));
    const targets = Number(r.targets_count || 0);
    const userActions = actions.byUser.get(Number(r.id)) || {};
    return {
      user_id: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      department: r.department,
      active: r.active !== false,
      is_commercial: COMMERCIAL_ROLES.includes(String(r.role || "")),
      attendance: {
        days_worked: r.days_worked || 0,
        hours: Number(r.hours || 0),
        days_without_exit: r.days_without_exit || 0,
        pending_regularization: r.pending_regularization || 0,
      },
      visits: {
        prospect_visits: r.prospect_visits || 0,
        prospects: r.prospects || 0,
        client_visits: r.client_visits || 0,
        clients: r.clients || 0,
      },
      schedule: Number(r.schedule_months || 0) > 0
        ? {
            months: Number(r.schedule_months),
            status: Number(r.schedule_months) === 1 ? r.schedule_status : null,
            targets,
            visited: Number(r.targets_visited || 0),
            pct: targets > 0 ? Math.round((Number(r.targets_visited || 0) / targets) * 100) : null,
          }
        : null,
      crm: crmRows ? { done: crm?.crm_done || 0, overdue: crm?.crm_overdue || 0 } : null,
      business_case: {
        created: r.bc_created || 0,
        decisions: r.decisions || 0,
        feasible: r.feasible || 0,
        not_feasible: r.not_feasible || 0,
      },
      actions: SOURCE_INFO.filter((s) => userActions[s.key]).map((s) => ({ ...s, count: userActions[s.key] })),
    };
  });

  const [{ rows: depts }, { rows: first }] = await Promise.all([
    db.query(
      `SELECT DISTINCT d.name FROM public.departments d
         JOIN public.users u ON u.department_id = d.id
        WHERE COALESCE(u.active, true) AND d.name IS NOT NULL
        ORDER BY d.name`
    ),
    db.query(`SELECT EXTRACT(YEAR FROM MIN(date))::int AS year FROM public.user_attendance_records`),
  ]);
  const thisYear = new Date(new Date().toLocaleString("en-US", { timeZone: TZ })).getFullYear();
  const firstYear = Math.min(first[0]?.year || thisYear, thisYear);

  return {
    period: range.period,
    kind: range.kind,
    department: dept,
    departments: depts.map((d) => d.name),
    years: Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i),
    sources: SOURCE_INFO,
    crm_available: Boolean(crmRows),
    unavailable_sources: actions.unavailable,
    people,
  };
}

// Resumen mes a mes de una persona (para años y todo el historial).
async function personByMonth(person, range) {
  const params = [range.start, range.next, person.id, person.email];
  const q = (sql) => db.query(sql, params).then((r) => r.rows);
  const [att, pv, cv, bcCreated, decisions, schedules, crm, actionRows] = await Promise.all([
    q(`SELECT to_char(r.date, 'YYYY-MM') AS m,
              COUNT(*) FILTER (WHERE r.entry_time IS NOT NULL)::int AS days_worked,
              ROUND(COALESCE(SUM(${WORKED_HOURS}), 0)::numeric, 1) AS hours
         FROM public.user_attendance_records r
        WHERE r.user_id = $3 AND r.date >= $1::date AND r.date < $2::date AND $4::text IS NOT NULL
        GROUP BY 1`),
    q(`SELECT to_char(v.visit_date, 'YYYY-MM') AS m, COUNT(*)::int AS n
         FROM public.prospect_visits v
        WHERE LOWER(v.user_email) = $4 AND v.status = 'visited' AND v.visit_date >= $1::date AND v.visit_date < $2::date AND $3::int IS NOT NULL
        GROUP BY 1`),
    q(`SELECT to_char(l.visit_date, 'YYYY-MM') AS m, COUNT(*)::int AS n
         FROM public.client_visit_logs l
        WHERE LOWER(l.user_email) = $4 AND l.status = 'visited' AND l.visit_date >= $1::date AND l.visit_date < $2::date AND $3::int IS NOT NULL
        GROUP BY 1`),
    q(`SELECT ${MONTH_OF("e.created_at")} AS m, COUNT(*)::int AS n
         FROM public.equipment_purchase_requests e
        WHERE e.request_type = 'business_case' AND e.created_by = $3 AND $4::text IS NOT NULL
          AND e.created_at >= ${TS_FROM} AND e.created_at < ${TS_TO}
        GROUP BY 1`),
    q(`SELECT ${MONTH_OF(DECIDED_AT)} AS m, COUNT(*)::int AS n,
              COUNT(*) FILTER (WHERE (${DECISION}->>'is_feasible')::boolean)::int AS feasible
         FROM public.equipment_purchase_requests e
         CROSS JOIN (SELECT $3::int AS id, $4::text AS email) p
        WHERE ${DECISION} IS NOT NULL AND ${DECIDED_BY_PERSON}
          AND ${DECIDED_AT} >= ${TS_FROM} AND ${DECIDED_AT} < ${TS_TO}
        GROUP BY 1`),
    q(`SELECT to_char(make_date(vs.year::int, vs.month::int, 1), 'YYYY-MM') AS m,
              cov.targets_count, cov.targets_visited
         FROM ${SCHEDULES_IN_RANGE("$4")}
        WHERE $3::int IS NOT NULL`),
    optionalPart("crm", () => q(
      `SELECT ${MONTH_OF("a.completed_at")} AS m, COUNT(*)::int AS n
         FROM crm.crm_activities a
        WHERE a.deleted_at IS NULL AND a.owner_user_id = $3 AND a.status = 'completed' AND $4::text IS NOT NULL
          AND NOT (a.activity_type = 'visita' AND a.visit_log_id IS NOT NULL)
          AND a.completed_at >= ${TS_FROM} AND a.completed_at < ${TS_TO}
        GROUP BY 1`)),
    Promise.all(ACTION_SOURCES.map((s) => optionalPart(s.key, () => q(
      `SELECT ${MONTH_OF("e.at")} AS m, COUNT(*)::int AS n
         FROM (${s.sql}) e
        WHERE e.user_id = $3 AND ${IN_RANGE} AND $4::text IS NOT NULL
        GROUP BY 1`)))),
  ]);

  const months = new Map();
  const row = (m) => {
    if (!months.has(m)) {
      months.set(m, { month: m, days_worked: 0, hours: 0, prospect_visits: 0, client_visits: 0, crm_done: 0,
        bc_created: 0, decisions: 0, feasible: 0, schedule: null, actions: 0 });
    }
    return months.get(m);
  };
  att.forEach((r) => Object.assign(row(r.m), { days_worked: r.days_worked, hours: Number(r.hours || 0) }));
  pv.forEach((r) => { row(r.m).prospect_visits = r.n; });
  cv.forEach((r) => { row(r.m).client_visits = r.n; });
  bcCreated.forEach((r) => { row(r.m).bc_created = r.n; });
  decisions.forEach((r) => Object.assign(row(r.m), { decisions: r.n, feasible: r.feasible }));
  schedules.forEach((r) => {
    const targets = Number(r.targets_count || 0);
    row(r.m).schedule = { targets, visited: Number(r.targets_visited || 0),
      pct: targets > 0 ? Math.round((Number(r.targets_visited || 0) / targets) * 100) : null };
  });
  (crm || []).forEach((r) => { row(r.m).crm_done = r.n; });
  actionRows.forEach((rows) => (rows || []).forEach((r) => { row(r.m).actions += r.n; }));
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
}

async function getPersonActivity(userId, { period, month } = {}) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) {
    const err = new Error("Colaborador inválido");
    err.status = 400;
    throw err;
  }
  const range = periodRange(period || month);
  const { rows: users } = await db.query(
    `SELECT u.id, COALESCE(u.fullname, u.name, u.email) AS name, LOWER(u.email) AS email, u.role,
            d.name AS department, COALESCE(u.active, true) AS active
       FROM public.users u LEFT JOIN public.departments d ON d.id = u.department_id
      WHERE u.id = $1`,
    [id]
  );
  if (!users.length) {
    const err = new Error("Colaborador no encontrado");
    err.status = 404;
    throw err;
  }
  const person = users[0];
  const base = [range.start, range.next];
  const isMonth = range.kind === "month";

  const [attendance, prospectVisits, clientVisits, bcCreated, decisions, schedules, crmActivities, actionLists, byMonth] = await Promise.all([
    isMonth ? db.query(
      `SELECT r.date::text AS date, r.entry_time, r.lunch_start_time, r.lunch_end_time, r.exit_time,
              ROUND((${WORKED_HOURS})::numeric, 1) AS hours,
              r.entry_pending_regularization, r.location_address
         FROM public.user_attendance_records r
        WHERE r.user_id = $3 AND r.date >= $1::date AND r.date < $2::date
        ORDER BY r.date`,
      [...base, id]
    ).then((r) => r.rows) : null,
    isMonth ? db.query(
      `SELECT v.id, v.visit_date::text AS visit_date, v.prospect_name, v.status, v.check_in_time, v.check_out_time,
              v.is_planned, v.observations
         FROM public.prospect_visits v
        WHERE LOWER(v.user_email) = $3 AND v.visit_date >= $1::date AND v.visit_date < $2::date
        ORDER BY v.visit_date, v.check_in_time`,
      [...base, person.email]
    ).then((r) => r.rows) : null,
    isMonth ? db.query(
      `SELECT l.id, l.visit_date::text AS visit_date, l.status, l.hora_entrada, l.hora_salida, l.duracion_minutos, l.is_planned,
              l.observaciones, COALESCE(c.commercial_name, c.legal_person_business_name,
                NULLIF(TRIM(CONCAT(c.natural_person_firstname, ' ', c.natural_person_lastname)), '')) AS client_name
         FROM public.client_visit_logs l
         LEFT JOIN public.client_requests c ON c.id = l.client_request_id
        WHERE LOWER(l.user_email) = $3 AND l.visit_date >= $1::date AND l.visit_date < $2::date
        ORDER BY l.visit_date, l.hora_entrada`,
      [...base, person.email]
    ).then((r) => r.rows) : null,
    db.query(
      `SELECT e.id, e.client_name, e.created_at, e.bc_stage,
              e.modern_bc_metadata->'feasibility'->>'status' AS feasibility_status
         FROM public.equipment_purchase_requests e
        WHERE e.request_type = 'business_case' AND e.created_by = $3
          AND e.created_at >= ${TS_FROM} AND e.created_at < ${TS_TO}
        ORDER BY e.created_at DESC
        LIMIT ${LIST_LIMIT}`,
      [...base, id]
    ).then((r) => r.rows),
    db.query(
      `SELECT e.id, e.client_name, ${DECIDED_AT} AS decided_at,
              (${DECISION}->>'is_feasible')::boolean AS is_feasible,
              ${DECISION}->>'fallback_offer_kind' AS fallback_offer_kind,
              ${DECISION}->>'notes' AS notes
         FROM public.equipment_purchase_requests e
         CROSS JOIN (SELECT $3::int AS id, $4::text AS email) p
        WHERE ${DECISION} IS NOT NULL AND ${DECIDED_BY_PERSON}
          AND ${DECIDED_AT} >= ${TS_FROM} AND ${DECIDED_AT} < ${TS_TO}
        ORDER BY ${DECIDED_AT} DESC
        LIMIT ${LIST_LIMIT}`,
      [...base, id, person.email]
    ).then((r) => r.rows),
    db.query(
      `SELECT COUNT(*)::int AS months, (ARRAY_AGG(vs.status))[1] AS status,
              COALESCE(SUM(cov.targets_count), 0)::int AS targets_count,
              COALESCE(SUM(cov.targets_visited), 0)::int AS targets_visited
         FROM ${SCHEDULES_IN_RANGE("$3")}`,
      [...base, person.email]
    ).then((r) => r.rows),
    optionalPart("crm", async () => {
      const res = await db.query(
        `SELECT a.id, a.activity_type, a.subject, a.status, a.scheduled_at, a.completed_at, a.outcome,
                acc.account_name
           FROM crm.crm_activities a
           LEFT JOIN crm.crm_accounts acc ON acc.id = a.account_id
          WHERE a.deleted_at IS NULL AND a.owner_user_id = $3
            AND NOT (a.activity_type = 'visita' AND a.visit_log_id IS NOT NULL)
            AND ((a.completed_at >= ${TS_FROM} AND a.completed_at < ${TS_TO})
                 OR (a.status = 'scheduled' AND a.scheduled_at >= ${TS_FROM} AND a.scheduled_at < ${TS_TO}))
          ORDER BY COALESCE(a.completed_at, a.scheduled_at) DESC
          LIMIT ${LIST_LIMIT}`,
        [...base, id]
      );
      return res.rows;
    }),
    Promise.all(ACTION_SOURCES.map((s) => optionalPart(s.key, async () => {
      const res = await db.query(
        `SELECT e.at, e.title FROM (${s.sql}) e WHERE e.user_id = $3 AND ${IN_RANGE} ORDER BY e.at DESC LIMIT ${LIST_LIMIT}`,
        [...base, id]
      );
      return res.rows.map((r) => ({ ...r, key: s.key, area: s.area, label: s.label }));
    }))),
    isMonth ? null : personByMonth(person, range),
  ]);

  const sch = schedules[0];
  const targets = Number(sch?.targets_count || 0);
  const actions = actionLists.flatMap((rows) => rows || [])
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, LIST_LIMIT);
  return {
    period: range.period,
    kind: range.kind,
    person: { ...person, is_commercial: COMMERCIAL_ROLES.includes(String(person.role || "")) },
    attendance,
    prospect_visits: prospectVisits,
    client_visits: clientVisits,
    schedule: Number(sch?.months || 0) > 0
      ? { months: Number(sch.months), status: Number(sch.months) === 1 ? sch.status : null, targets,
          visited: Number(sch.targets_visited || 0),
          pct: targets > 0 ? Math.round((Number(sch.targets_visited || 0) / targets) * 100) : null }
      : null,
    crm_activities: crmActivities,
    business_cases_created: bcCreated,
    feasibility_decisions: decisions,
    actions,
    by_month: byMonth,
  };
}

module.exports = { getTeamActivity, getPersonActivity, periodRange, ACTION_SOURCES };
