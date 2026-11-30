/**
 * Job: recordatorios del control de consumibles (fase 3 v2). Dias habiles 09:00 America/Guayaquil.
 *  1. Inventario del ERP sin subir hoy -> logistica.
 *  2. Pedidos aprobados esperando despacho > 3 dias -> jefe_logistica.
 *  3. Recepciones del cliente pendientes > 3 dias (re-aviso cada 3 dias) -> jefe_logistica.
 *  4. Desde el dia 5 del mes: expedientes registrados sin pedido del periodo -> quien lo creo.
 * Solo notificacion interna (sin correo) para no saturar.
 * Activacion manual: POST /internal/jobs/consumables/reminders
 */
const cron = require("node-cron");
const db = require("../config/db");
const logger = require("../config/logger");
const notificationManager = require("../modules/notifications/notificationManager");

const TIMEZONE = "America/Guayaquil";
const WAIT_DAYS = 3;
const ORDER_REMINDER_FROM_DAY = 5;
const REVIEW_WAIT_DAYS = 2; // excedentes y canjes sin revisar
const INVOICE_WAIT_DAYS = 1; // pedidos aprobados sin egreso (backoffice) y egresos sin despachar (logistica)
const WORKSPACE = "/dashboard/purchases/workspace/consumibles";

async function usersByRoles(roles) {
  // Incluye roles extra (migracion 276), ej. backoffice_comercial otorgado a un financiero.
  const { rows } = await db.query(
    "SELECT id FROM public.users WHERE active = true AND (LOWER(role) = ANY($1::text[]) OR COALESCE(extra_roles, '{}'::text[]) && $1::text[])",
    [roles],
  );
  return rows.map((row) => row.id);
}

async function notify(userIds, { title, message, path }) {
  await Promise.all(userIds.map((userId) => notificationManager.sendNotification({
    userId,
    customTitle: title,
    customMessage: message,
    type: "warning",
    source: "consumable_files_reminder",
    priority: 2,
    data: { workspace_path: path },
    email: false,
    chat: false,
  })));
  return userIds.length;
}

async function runOnce() {
  const result = { inventory: 0, orders: 0, receipts: 0, files_without_order: 0, reviews: 0, invoices: 0 };
  const { rows: [ctx] } = await db.query(
    `SELECT EXTRACT(DAY FROM NOW() AT TIME ZONE $1)::int AS day,
            to_char(NOW() AT TIME ZONE $1, 'YYYY-MM') AS period,
            EXISTS (SELECT 1 FROM public.product_inventory_imports
                     WHERE is_current AND (uploaded_at AT TIME ZONE $1)::date = (NOW() AT TIME ZONE $1)::date) AS inventory_today`,
    [TIMEZONE],
  );

  if (!ctx.inventory_today) {
    result.inventory = await notify(await usersByRoles(["jefe_logistica", "logistica"]), {
      title: "Sube el inventario del ERP de hoy",
      message: "La existencia en bodega no esta actualizada: carga el CSV del ERP antes de despachar.",
      path: "/dashboard/inventario-producto?tab=imports",
    });
  }

  const { rows: [orders] } = await db.query(
    `SELECT COUNT(*)::int AS total FROM public.consumable_orders
      WHERE status IN ('approved', 'partially_dispatched')
        AND COALESCE(approved_at, submitted_at, created_at) < NOW() - make_interval(days => $1)`,
    [WAIT_DAYS],
  );
  if (orders.total > 0) {
    result.orders = await notify(await usersByRoles(["jefe_logistica"]), {
      title: "Pedidos de consumibles esperando despacho",
      message: `${orders.total} pedido(s) aprobados llevan mas de ${WAIT_DAYS} dias sin despacharse.`,
      path: `${WORKSPACE}?tab=dispatch`,
    });
  }

  const { rows: receipts } = await db.query(
    `UPDATE public.consumable_dispatch_receipts SET reminded_at = NOW()
      WHERE status = 'pending' AND created_at < NOW() - make_interval(days => $1)
        AND (reminded_at IS NULL OR reminded_at < NOW() - make_interval(days => $1))
      RETURNING id`,
    [WAIT_DAYS],
  );
  if (receipts.length) {
    result.receipts = await notify(await usersByRoles(["jefe_logistica"]), {
      title: "Entregas sin confirmacion del cliente",
      message: `${receipts.length} despacho(s) llevan mas de ${WAIT_DAYS} dias sin que el cliente confirme la recepcion. Haz seguimiento con el acta.`,
      path: `${WORKSPACE}?tab=files`,
    });
  }

  const { rows: [reviews] } = await db.query(
    `SELECT (SELECT COUNT(*) FROM public.consumable_orders
               WHERE status = 'extra_pending' AND COALESCE(submitted_at, created_at) < NOW() - make_interval(days => $1))::int AS extras,
            (SELECT COUNT(*) FROM public.consumable_swaps
               WHERE status = 'pending' AND requested_at < NOW() - make_interval(days => $1))::int AS swaps`,
    [REVIEW_WAIT_DAYS],
  );
  if (reviews.extras + reviews.swaps > 0) {
    result.reviews = await notify(await usersByRoles(["jefe_operaciones"]), {
      title: "Excedentes y canjes esperando tu revision",
      message: `${reviews.extras} excedente(s) y ${reviews.swaps} canje(s) llevan mas de ${REVIEW_WAIT_DAYS} dias sin revisar. El asesor no puede avanzar hasta tu decision.`,
      path: `${WORKSPACE}?tab=extra`,
    });
  }

  const { rows: [waiting] } = await db.query(
    `SELECT
       (SELECT COUNT(*) FROM public.consumable_orders o
         WHERE o.status IN ('approved', 'partially_dispatched')
           AND COALESCE(o.approved_at, o.submitted_at, o.created_at) < NOW() - make_interval(days => $1)
           AND NOT EXISTS (SELECT 1 FROM public.consumable_dispatch_shipments sh WHERE sh.consumable_order_id = o.id AND sh.status = 'pending'))::int AS egress,
       (SELECT COUNT(*) FROM public.consumable_dispatch_shipments
         WHERE status = 'pending' AND egreso_at < NOW() - make_interval(days => $1))::int AS ship`,
    [INVOICE_WAIT_DAYS],
  );
  if (waiting.egress > 0) {
    result.invoices = await notify(await usersByRoles(["backoffice_comercial"]), {
      title: "Pedidos de consumibles esperando egreso",
      message: `${waiting.egress} pedido(s) aprobados siguen sin egreso ni factura. Sube el inventario del ERP y registra el egreso.`,
      path: `${WORKSPACE}?tab=egress`,
    });
  }
  if (waiting.ship > 0) {
    result.shipments = await notify(await usersByRoles(["jefe_logistica"]), {
      title: "Egresos de consumibles por despachar",
      message: `${waiting.ship} egreso(s) facturados llevan mas de ${INVOICE_WAIT_DAYS} dia(s) sin despacho.`,
      path: `${WORKSPACE}?tab=dispatch`,
    });
  }

  if (ctx.day >= ORDER_REMINDER_FROM_DAY) {
    const { rows: owners } = await db.query(
      `SELECT f.created_by AS user_id, COUNT(*)::int AS total
         FROM public.consumable_files f
         JOIN public.users u ON u.id = f.created_by AND u.active = true
        WHERE f.status = 'registered'
          AND NOT EXISTS (SELECT 1 FROM public.consumable_orders o
                           WHERE o.consumable_file_id = f.id AND o.status <> 'cancelled' AND o.period = $1)
        GROUP BY f.created_by`,
      [ctx.period],
    );
    for (const owner of owners) {
      result.files_without_order += await notify([owner.user_id], {
        title: `Pedido de consumibles de ${ctx.period} pendiente`,
        message: `${owner.total} expediente(s) tuyos no tienen pedido de este mes.`,
        path: `${WORKSPACE}?tab=files`,
      });
    }
  }

  logger.info(result, "[CONSUMABLES][REMINDERS] Revision finalizada");
  return result;
}

let cronTask = null;
function startConsumableRemindersJob() {
  if (cronTask) return cronTask;
  const cronExpression = process.env.CONSUMABLE_REMINDERS_CRON || "0 9 * * 1-5";
  cronTask = cron.schedule(cronExpression, () => {
    runOnce().catch((error) => logger.error({ error: error?.message }, "[CONSUMABLES][REMINDERS] Error en ejecucion programada"));
  }, { timezone: TIMEZONE });
  logger.info({ cronExpression, timezone: TIMEZONE }, "[CONSUMABLES][REMINDERS] Scheduler iniciado");
  return cronTask;
}

module.exports = { runOnce, startConsumableRemindersJob };
