/**
 * Alertas push de SLA de tickets TI para jefe_ti. Corre cada 15 min en horario laboral (L-V 09-18): el plazo solo
 * corre en horas laborables (supportTicketBusinessHours.js); implementacion no tiene SLA salvo fecha comprometida.
 * SLA directo a resolucion. Por ticket abierto avisa una sola vez por nivel:
 *   por_vencer >= 75 % del plazo consumido, vencido >= 100 %, muy_alto >= 200 %.
 * Registro en support_ticket_sla_alerts (mig 392). Si hay mas de MAX_SINGLE avisos nuevos en una vuelta, manda uno resumido.
 * Manual: POST /internal/jobs/support-tickets/sla-alerts
 */
const cron = require("node-cron");
const db = require("../config/db");
const logger = require("../config/logger");
const notificationManager = require("../modules/notifications/notificationManager");
const { businessHoursBetween, HOURS_PER_DAY } = require("../modules/support-tickets/supportTicketBusinessHours");

const TIMEZONE = "America/Guayaquil";
const RECIPIENT_ROLES = ["jefe_ti"];
const MAX_SINGLE = 5;
const LEVEL_LABEL = { por_vencer: "por vencer", vencido: "vencido", muy_alto: "muy alto (más del doble del plazo)" };
const TARGET_LABEL = { response: "Primera respuesta", resolution: "Resolución" };
const WORKSPACE = "/dashboard/ti/workspace";

function formatHours(hours) {
  const abs = Math.abs(hours);
  if (abs < 1) return `${Math.round(abs * 60)} min laborables`;
  if (abs < HOURS_PER_DAY) return `${Math.round(abs)} h laborables`;
  const days = Math.round(abs / HOURS_PER_DAY);
  return `${days} ${days === 1 ? "día laborable" : "días laborables"}`;
}

const levelFor = (used) => (used >= 2 ? "muy_alto" : used >= 1 ? "vencido" : used >= 0.75 ? "por_vencer" : null);

async function collectNewAlerts(now = new Date()) {
  // Tickets abiertos con plazo (implementacion no tiene, salvo fecha comprometida). El avance se mide en horas
  // laborables desde la creacion o desde la ultima fecha comprometida fijada por TI.
  const { rows } = await db.query(`
    SELECT t.id, t.code, t.title, t.priority, t.resolution_due_at AS due_at,
           GREATEST(t.created_at, COALESCE(d.changed_at, t.created_at)) AS start_at,
           u.fullname AS assignee
      FROM public.support_tickets t
      LEFT JOIN LATERAL (
        SELECT MAX(e.created_at) AS changed_at FROM public.support_ticket_events e
         WHERE e.ticket_id = t.id AND e.event_type = 'due_date_changed'
      ) d ON TRUE
      LEFT JOIN public.users u ON u.id = t.assigned_ti_user_id
     WHERE t.status NOT IN ('resuelto', 'cerrado') AND t.resolved_at IS NULL AND t.resolution_due_at IS NOT NULL
  `);
  const candidates = rows.map((row) => {
    const total = businessHoursBetween(row.start_at, row.due_at);
    const used = total > 0 ? businessHoursBetween(row.start_at, now) / total : (now >= new Date(row.due_at) ? 1 : 0);
    return { ...row, target: "resolution", level: levelFor(used), used, hours_left: businessHoursBetween(now, row.due_at) };
  }).filter((c) => c.level);
  if (!candidates.length) return [];

  // Registra los niveles alcanzados; ON CONFLICT descarta los ya avisados y RETURNING deja solo los nuevos.
  const { rows: inserted } = await db.query(
    `INSERT INTO public.support_ticket_sla_alerts (ticket_id, target, level)
     SELECT * FROM unnest($1::bigint[], $2::text[], $3::text[])
     ON CONFLICT DO NOTHING
     RETURNING ticket_id, level`,
    [candidates.map((c) => c.id), candidates.map((c) => c.target), candidates.map((c) => c.level)]
  );
  const fresh = new Set(inserted.map((r) => `${r.ticket_id}:${r.level}`));
  return candidates.filter((c) => fresh.has(`${c.id}:${c.level}`)).sort((x, y) => y.used - x.used);
}

async function markBreaches() {
  await db.query(`
    UPDATE public.support_tickets SET sla_resolution_breached = TRUE, updated_at = NOW()
     WHERE NOT sla_resolution_breached AND resolved_at IS NULL AND resolution_due_at < NOW()
       AND status NOT IN ('resuelto', 'cerrado')`);
}

async function recipients() {
  const { rows } = await db.query(
    "SELECT id FROM public.users WHERE active = true AND (LOWER(role) = ANY($1::text[]) OR COALESCE(extra_roles, '{}'::text[]) && $1::text[])",
    [RECIPIENT_ROLES],
  );
  return rows.map((row) => row.id);
}

function describe(alert) {
  const hours = Number(alert.hours_left);
  const when = hours >= 0 ? `vence en ${formatHours(hours)}` : `vencido hace ${formatHours(hours)}`;
  return `${alert.code} · ${alert.priority} · ${TARGET_LABEL[alert.target]} ${when} · ${alert.assignee || "sin asignar"}`;
}

function buildMessages(alerts) {
  if (alerts.length <= MAX_SINGLE) {
    return alerts.map((alert) => ({
      title: `SLA ${LEVEL_LABEL[alert.level]}: ${alert.code}`,
      message: `${alert.title}\n${describe(alert)}`,
      priority: alert.level === "por_vencer" ? 2 : 3,
      path: `${WORKSPACE}?ticketId=${alert.id}`,
      meta: { ticket_id: alert.id, ticket_code: alert.code, sla_target: alert.target, sla_level: alert.level },
    }));
  }
  const count = (level) => alerts.filter((a) => a.level === level).length;
  const parts = [["muy_alto", "muy altos"], ["vencido", "vencidos"], ["por_vencer", "por vencer"]]
    .filter(([level]) => count(level)).map(([level, label]) => `${count(level)} ${label}`);
  return [{
    title: `SLA de tickets TI: ${alerts.length} avisos`,
    message: `${parts.join(", ")}\n${alerts.slice(0, MAX_SINGLE).map(describe).join("\n")}`,
    priority: 3,
    path: WORKSPACE,
    meta: { sla_alerts: alerts.length },
  }];
}

async function runOnce() {
  await markBreaches();
  const alerts = await collectNewAlerts();
  if (!alerts.length) return { alerts: 0, sent: 0 };
  const userIds = await recipients();
  const messages = buildMessages(alerts);
  await Promise.all(userIds.flatMap((userId) => messages.map((msg) => notificationManager.sendNotification({
    userId,
    customTitle: msg.title,
    customMessage: msg.message,
    type: "warning",
    source: "support_ticket_sla",
    priority: msg.priority,
    meta: { ...msg.meta, target_path: msg.path },
    data: { target_path: msg.path },
    email: false,
    chat: false,
    push: true,
  }))));
  const result = { alerts: alerts.length, sent: messages.length * userIds.length, recipients: userIds.length };
  logger.info(result, "[SUPPORT_TICKETS][SLA] Avisos enviados");
  return result;
}

let cronTask = null;
function startSupportTicketSlaAlertsJob() {
  if (cronTask) return cronTask;
  const cronExpression = process.env.SUPPORT_TICKET_SLA_CRON || "*/15 9-18 * * 1-5";
  cronTask = cron.schedule(cronExpression, () => {
    runOnce().catch((error) => logger.error({ error: error?.message }, "[SUPPORT_TICKETS][SLA] Error en ejecucion programada"));
  }, { timezone: TIMEZONE });
  logger.info({ cronExpression, timezone: TIMEZONE }, "[SUPPORT_TICKETS][SLA] Scheduler iniciado");
  return cronTask;
}

module.exports = { runOnce, startSupportTicketSlaAlertsJob, buildMessages, levelFor };
