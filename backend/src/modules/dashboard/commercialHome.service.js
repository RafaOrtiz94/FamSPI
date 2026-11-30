// Inicio personal de los roles comerciales (comercial, acp_comercial, jefe_comercial).
// El resumen /comercial/summary es global y cacheado: el asesor veia los totales de
// toda la empresa como "su actividad". Esto devuelve lo suyo: su mes, su agenda de
// hoy, sus clientes y solicitudes; al jefe, ademas, el estado de su equipo.
const { pool } = require("../../config/db");
const { SCHEDULE_COVERAGE_LATERAL } = require("../schedules/scheduleCoverage.sql");

const TODAY = "(NOW() AT TIME ZONE 'America/Guayaquil')::date";
const TEAM_ROLES = ["comercial", "asesor_comercial"];

const toInt = (v) => Number(v || 0);

async function findMonthSchedules(client, email) {
  const { rows } = await client.query(
    `SELECT vs.id, vs.month, vs.year, vs.status, vs.rejection_reason,
            (SELECT COUNT(*)::int FROM scheduled_visits sv WHERE sv.schedule_id = vs.id) AS visits_count,
            cov.targets_count, cov.targets_visited
       FROM visit_schedules vs${SCHEDULE_COVERAGE_LATERAL}
      WHERE LOWER(vs.user_email) = LOWER($1)
        AND (vs.year, vs.month) IN (
          (EXTRACT(YEAR FROM ${TODAY})::int, EXTRACT(MONTH FROM ${TODAY})::int),
          (EXTRACT(YEAR FROM ${TODAY} + INTERVAL '1 month')::int, EXTRACT(MONTH FROM ${TODAY} + INTERVAL '1 month')::int)
        )`,
    [email],
  );
  const { rows: [now] } = await client.query(
    `SELECT EXTRACT(MONTH FROM ${TODAY})::int AS month, EXTRACT(YEAR FROM ${TODAY})::int AS year, EXTRACT(DAY FROM ${TODAY})::int AS day`,
  );
  const current = rows.find((r) => r.month === now.month && r.year === now.year) || null;
  const next = rows.find((r) => r !== current) || null;
  return { current, next, today: now };
}

// Visitas planificadas para hoy, con su estado de hoy y si el cliente ya se visito en el mes.
async function findTodayAgenda(client, scheduleId, email) {
  if (!scheduleId) return [];
  const { rows } = await client.query(
    `SELECT sv.id, sv.client_request_id, sv.lead_id, sv.city, sv.priority,
            COALESCE(cr.commercial_name, sv.prospect_name, 'Visita') AS name,
            COALESCE(today_log.status, today_pv.status) AS status_today,
            month_log.visit_date AS visited_on
       FROM scheduled_visits sv
       LEFT JOIN client_requests cr ON cr.id = sv.client_request_id
       LEFT JOIN LATERAL (
         SELECT l.status FROM client_visit_logs l
          WHERE l.client_request_id = sv.client_request_id AND LOWER(l.user_email) = LOWER($2)
            AND l.visit_date = ${TODAY}
          LIMIT 1
       ) today_log ON sv.client_request_id IS NOT NULL
       LEFT JOIN LATERAL (
         SELECT p.status FROM prospect_visits p
          WHERE p.lead_id = sv.lead_id AND LOWER(COALESCE(p.user_email, '')) = LOWER($2)
            AND p.visit_date = ${TODAY}
          LIMIT 1
       ) today_pv ON sv.lead_id IS NOT NULL
       LEFT JOIN LATERAL (
         SELECT l.visit_date FROM client_visit_logs l
          WHERE l.client_request_id = sv.client_request_id AND LOWER(l.user_email) = LOWER($2)
            AND l.status = 'visited'
            AND l.visit_date >= date_trunc('month', ${TODAY}) AND l.visit_date < ${TODAY}
          ORDER BY l.visit_date DESC LIMIT 1
       ) month_log ON sv.client_request_id IS NOT NULL
      WHERE sv.schedule_id = $1 AND sv.planned_date = ${TODAY}
      ORDER BY sv.priority DESC, name ASC`,
    [scheduleId, email],
  );
  return rows;
}

async function findTeam(client) {
  const { rows } = await client.query(
    `SELECT u.email, COALESCE(u.fullname, u.name, u.email) AS name,
            vs.id AS schedule_id, vs.status, cov.targets_count, cov.targets_visited,
            (SELECT COUNT(*)::int FROM scheduled_visits sv WHERE sv.schedule_id = vs.id AND sv.planned_date = ${TODAY}) AS today_planned,
            (SELECT COUNT(*)::int FROM client_visit_logs l WHERE LOWER(l.user_email) = LOWER(u.email) AND l.visit_date = ${TODAY} AND l.status = 'visited') AS today_visited,
            nx.status AS next_status
       FROM users u
       LEFT JOIN visit_schedules vs
         ON LOWER(vs.user_email) = LOWER(u.email)
        AND vs.year = EXTRACT(YEAR FROM ${TODAY}) AND vs.month = EXTRACT(MONTH FROM ${TODAY})
       LEFT JOIN visit_schedules nx
         ON LOWER(nx.user_email) = LOWER(u.email)
        AND nx.year = EXTRACT(YEAR FROM ${TODAY} + INTERVAL '1 month')
        AND nx.month = EXTRACT(MONTH FROM ${TODAY} + INTERVAL '1 month')
       ${SCHEDULE_COVERAGE_LATERAL}
      WHERE LOWER(u.role) = ANY($1) AND COALESCE(u.active, TRUE) = TRUE
      ORDER BY name ASC`,
    [TEAM_ROLES],
  );
  return rows.map((r) => ({
    ...r,
    targets_count: toInt(r.targets_count),
    targets_visited: toInt(r.targets_visited),
    today_planned: toInt(r.today_planned),
    today_visited: toInt(r.today_visited),
  }));
}

async function getCommercialHome(user) {
  const role = String(user?.role || "").toLowerCase();
  // Mismo criterio que pages/Dashboard.jsx del frontend para elegir la vista del jefe.
  const isManager = ["jefe", "gerente", "gerencia", "director"].some((k) => role.includes(k));
  const email = user?.email || "";
  const client = await pool.connect();
  try {
    const months = await findMonthSchedules(client, email);
    const [agenda, clientsRes, requestsRes, team, approvalsRes] = await Promise.all([
      findTodayAgenda(client, months.current?.status === "approved" || months.current?.status === "pending_approval" ? months.current.id : null, email),
      client.query(
        `SELECT COUNT(DISTINCT client_request_id)::int AS total FROM client_assignments WHERE LOWER(assigned_to_email) = LOWER($1)`,
        [email],
      ),
      client.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'pendiente')::int AS pending,
                COUNT(*) FILTER (WHERE status = 'aprobado')::int AS approved,
                COUNT(*) FILTER (WHERE status = 'rechazado')::int AS rejected
           FROM requests WHERE requester_id = $1`,
        [user?.id || 0],
      ),
      isManager ? findTeam(client) : Promise.resolve(null),
      isManager
        ? client.query(`SELECT COUNT(*)::int AS total FROM visit_schedules WHERE status = 'pending_approval'`)
        : Promise.resolve(null),
    ]);
    return {
      role,
      today: months.today,
      schedule: { current: months.current, next: months.next },
      agenda,
      clients: { assigned: clientsRes.rows[0]?.total || 0 },
      requests: requestsRes.rows[0] || { pending: 0, approved: 0, rejected: 0 },
      team,
      approvals_pending: approvalsRes ? approvalsRes.rows[0]?.total || 0 : null,
    };
  } finally {
    client.release();
  }
}

module.exports = { getCommercialHome };
