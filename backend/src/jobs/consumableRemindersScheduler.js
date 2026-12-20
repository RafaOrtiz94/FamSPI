/**
 * Job de avisos del control de consumibles. Corre cada 15 min en horario laboral (lun-vie 07-19 America/Guayaquil):
 *  1. Salud de Silver (siempre): si el agente no sincroniza hace > 30 min avisa a TI (push + correo) y a backoffice
 *     (solo en SPI: registrar a mano); avisa otra vez cuando vuelve. Un aviso por caida.
 *  2. Resumen diario (una vez al dia, desde las 09:00): UN correo por persona con todo lo pendiente de su rol.
 *  3. Informe mensual (una vez al mes, primer dia habil desde las 09:00): conciliacion Silver vs SPI y tiempos del mes
 *     anterior para jefe_operaciones y gerencia.
 * Estado en consumable_notification_state (mig 388). Manual: POST /internal/jobs/consumables/reminders?force=digest|monthly|silver
 */
const cron = require("node-cron");
const db = require("../config/db");
const logger = require("../config/logger");
const notificationManager = require("../modules/notifications/notificationManager");

const TIMEZONE = "America/Guayaquil";
const WAIT_DAYS = 3; // pedidos sin despachar y entregas sin confirmar
const ORDER_REMINDER_FROM_DAY = 5;
const REVIEW_WAIT_DAYS = 2; // excedentes y canjes sin revisar
const INVOICE_WAIT_DAYS = 1; // pedidos sin egreso (backoffice) y egresos sin despachar (logistica)
const SILVER_STALE_MIN = Number(process.env.SILVER_STALE_MINUTES || 30);
const DIGEST_HOUR = 9;
const WORKSPACE = "/dashboard/purchases/workspace/consumibles";
const GERENCIA = ["gerencia", "gerencia_general", "gerente_general"];

async function usersByRoles(roles) {
  // Incluye roles extra (migracion 276), ej. backoffice_comercial otorgado a un financiero.
  const { rows } = await db.query(
    "SELECT id FROM public.users WHERE active = true AND (LOWER(role) = ANY($1::text[]) OR COALESCE(extra_roles, '{}'::text[]) && $1::text[])",
    [roles],
  );
  return rows.map((row) => row.id);
}

async function getState(key) {
  const { rows: [row] } = await db.query("SELECT value FROM public.consumable_notification_state WHERE key = $1", [key]);
  return row?.value ?? null;
}
async function setState(key, value) {
  await db.query(
    `INSERT INTO public.consumable_notification_state (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, value],
  );
}

async function send(userIds, { title, message, path, email, priority = 2, type = "warning", source = "consumable_files_reminder" }) {
  const ids = [...new Set(userIds.filter(Boolean).map(String))];
  await Promise.all(ids.map((userId) => notificationManager.sendNotification({
    userId, customTitle: title, customMessage: message, type, source, priority,
    data: { workspace_path: path }, email, chat: false,
  })));
  return ids.length;
}

// ── 1. Salud del agente de Silver ──────────────────────────────────────
async function checkSilver(force = false) {
  const { rows: [st] } = await db.query(
    `SELECT GREATEST((SELECT last_attempt_at FROM public.product_inventory_sync_state WHERE id = 1),
                     (SELECT synced_at FROM public.erp_dispatch_sync_state WHERE id = 1)) AS last`,
  );
  const last = st?.last ? new Date(st.last) : null;
  if (!last) return "never_synced"; // sin agente instalado (staging): nada que vigilar
  const down = Date.now() - last.getTime() > SILVER_STALE_MIN * 60000;
  const wasDown = (await getState("silver_down")) === "true";
  const since = last.toLocaleString("es-EC", { timeZone: TIMEZONE, dateStyle: "short", timeStyle: "short" });
  if (down && (!wasDown || force)) {
    await send(await usersByRoles(["jefe_ti"]), {
      title: "El agente de Silver dejo de sincronizar",
      message: `Ultima sincronizacion: ${since}. Inventario y egresos de Silver no se actualizan. Revisa el servicio en SrvFampIIS (logs del agente).`,
      path: "/dashboard/inventario-producto", email: true, priority: 1,
    });
    await send(await usersByRoles(["backoffice_comercial"]), {
      title: "Silver no esta sincronizando",
      message: `Desde ${since} no llegan egresos de Silver. Si urge, registra el egreso a mano en el pedido (indica el motivo).`,
      path: `${WORKSPACE}?tab=silver`, email: false,
    });
    await setState("silver_down", "true");
    return "alerted";
  }
  if (!down && wasDown) {
    await send(await usersByRoles(["jefe_ti", "backoffice_comercial"]), {
      title: "Silver volvio a sincronizar", message: "Inventario y egresos de Silver se actualizan otra vez.",
      path: `${WORKSPACE}?tab=silver`, email: false, type: "success",
    });
    await setState("silver_down", "false");
    return "recovered";
  }
  return down ? "still_down" : "ok";
}

// ── 2. Resumen diario ──────────────────────────────────────────────────
// Cada tarea: roles (o usuarios) que la reciben + una linea. Se junta todo en un correo por persona.
async function collectDigest(ctx) {
  const tasks = [];
  const add = (userIds, text, path) => { if (userIds.length) tasks.push({ userIds, text, path }); };

  const { rows: [c] } = await db.query(
    `SELECT
       (SELECT COUNT(*) FROM public.erp_dispatch_docs WHERE match_status IN ('pending_review', 'auto_ready'))::int AS silver_review,
       (SELECT COUNT(*) FROM public.consumable_orders o
         WHERE o.status IN ('approved', 'partially_dispatched')
           AND COALESCE(o.approved_at, o.submitted_at, o.created_at) < NOW() - make_interval(days => $1)
           AND NOT EXISTS (SELECT 1 FROM public.consumable_dispatch_shipments sh WHERE sh.consumable_order_id = o.id AND sh.status = 'pending'))::int AS egress,
       (SELECT COUNT(*) FROM public.consumable_dispatch_shipments WHERE status = 'pending' AND egreso_at < NOW() - make_interval(days => $1))::int AS ship,
       (SELECT COUNT(*) FROM public.consumable_dispatch_receipts WHERE status = 'pending' AND created_at < NOW() - make_interval(days => $2))::int AS receipts,
       (SELECT COUNT(*) FROM public.consumable_orders WHERE status = 'extra_pending' AND COALESCE(submitted_at, created_at) < NOW() - make_interval(days => $3))::int AS extras,
       (SELECT COUNT(*) FROM public.consumable_swaps WHERE status = 'pending' AND requested_at < NOW() - make_interval(days => $3))::int AS swaps,
       (SELECT COUNT(*) FROM public.erp_dispatch_docs WHERE annul_alert)::int AS annul,
       (SELECT COUNT(*) FROM public.consumable_orders WHERE status IN ('approved', 'partially_dispatched') AND stock_status IN ('none', 'partial'))::int AS waiting_stock,
       (SELECT COUNT(*) FROM public.consumable_orders o WHERE o.status IN ('approved', 'partially_dispatched') AND o.stock_status = 'complete'
           AND NOT EXISTS (SELECT 1 FROM public.consumable_dispatch_shipments sh WHERE sh.consumable_order_id = o.id AND sh.status = 'pending'))::int AS stock_ready`,
    [INVOICE_WAIT_DAYS, WAIT_DAYS, REVIEW_WAIT_DAYS],
  );
  const backoffice = await usersByRoles(["backoffice_comercial"]);
  const logistics = await usersByRoles(["jefe_logistica", "logistica"]);
  const operations = await usersByRoles(["jefe_operaciones"]);
  if (c.silver_review) add(backoffice, `${c.silver_review} egreso(s) de Silver por revisar y vincular.`, `${WORKSPACE}?tab=silver`);
  if (c.stock_ready) add(backoffice, `${c.stock_ready} pedido(s) con stock completo en bodega, listos para egresar.`, `${WORKSPACE}?tab=egress`);
  if (c.waiting_stock) add(backoffice, `${c.waiting_stock} pedido(s) esperando stock (sin stock o parcial).`, `${WORKSPACE}?tab=egress`);
  if (c.egress) add(backoffice, `${c.egress} pedido(s) aprobados llevan mas de ${INVOICE_WAIT_DAYS} dia(s) sin egreso.`, `${WORKSPACE}?tab=egress`);
  if (c.ship) add(logistics, `${c.ship} egreso(s) llevan mas de ${INVOICE_WAIT_DAYS} dia(s) sin despacharse.`, `${WORKSPACE}?tab=dispatch`);
  if (c.receipts) add(logistics, `${c.receipts} entrega(s) llevan mas de ${WAIT_DAYS} dias sin confirmacion del cliente: haz seguimiento con el acta.`, `${WORKSPACE}?tab=files`);
  if (c.extras + c.swaps) add(operations, `${c.extras} excedente(s) y ${c.swaps} canje(s) llevan mas de ${REVIEW_WAIT_DAYS} dias sin tu revision.`, `${WORKSPACE}?tab=extra`);
  if (c.annul) add([...operations, ...backoffice], `${c.annul} egreso(s) anulados en Silver despues del despacho siguen sin resolver.`, `${WORKSPACE}?tab=silver`);

  // Productos sin stock para pedidos abiertos que aun no tienen fecha de llegada informada.
  try {
    const shortages = await require("../modules/consumable-files/consumableStock.service").listShortages();
    const noEta = shortages.filter((x) => !x.eta).length;
    if (noEta) add(operations, `${noEta} producto(s) sin stock para pedidos abiertos no tienen fecha de llegada: informala en SPI.`, `${WORKSPACE}?tab=shortage`);
  } catch (error) {
    logger.warn({ error: error.message }, "[consumables] resumen: productos sin stock");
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
    owners.forEach((o) => add([o.user_id], `${o.total} expediente(s) tuyos no tienen pedido de ${ctx.period}.`, `${WORKSPACE}?tab=files`));
  }
  return tasks;
}

async function sendDigest(ctx) {
  const tasks = await collectDigest(ctx);
  const byUser = new Map();
  for (const t of tasks) for (const id of t.userIds) byUser.set(String(id), [...(byUser.get(String(id)) || []), t]);
  for (const [userId, list] of byUser) {
    await send([userId], {
      title: `Consumibles: ${list.length} pendiente(s) hoy`,
      message: list.map((t) => `- ${t.text}`).join("\n"),
      path: list[0].path, email: true, source: "consumable_files_digest",
    });
  }
  return byUser.size;
}

// ── 3. Informe mensual ─────────────────────────────────────────────────
async function sendMonthly(prevMonth) {
  const { getReconciliation } = require("../modules/consumable-files/erpDispatches.service");
  const { getConsumableLeadTimes } = require("../modules/dashboard/gerenciaControl.service");
  const system = { role: "gerencia" };
  const [y, m] = prevMonth.split("-").map(Number);
  const first = `${prevMonth}-01`;
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const rec = await getReconciliation({ month: prevMonth, user: system });
  const diffs = rec.items.filter((c) => c.differences);
  const times = await Promise.all([["created", "dispatched"], ["egreso", "dispatched"], ["created", "received"]].map(([from, to]) =>
    getConsumableLeadTimes({ from, to, dateFrom: first, dateTo: last, groupBy: "none", user: system })));
  const fmt = (t) => (t.summary.completed
    ? `${t.from.label} -> ${t.to.label}: promedio ${t.summary.avg_days} d, mediana ${t.summary.median_days} d (${t.summary.completed} pedidos${t.summary.open ? `, ${t.summary.open} sin terminar` : ""})`
    : `${t.from.label} -> ${t.to.label}: sin pedidos completos`);
  const lines = [
    `Tiempos de ${prevMonth}:`, ...times.map((t) => `- ${fmt(t)}`),
    diffs.length
      ? `Conciliacion Silver vs SPI: ${diffs.length} cliente(s) con diferencias (${diffs.map((c) => c.client_name || c.ruc).join(", ")}).`
      : "Conciliacion Silver vs SPI: todo cuadra.",
  ];
  return send(await usersByRoles(["jefe_operaciones", ...GERENCIA]), {
    title: `Consumibles: informe de ${prevMonth}`, message: lines.join("\n"),
    path: `${WORKSPACE}?tab=times`, email: true, priority: 2, type: "info", source: "consumable_files_monthly",
  });
}

async function runOnce({ force = null } = {}) {
  const { rows: [ctx] } = await db.query(
    `SELECT EXTRACT(DAY FROM NOW() AT TIME ZONE $1)::int AS day,
            EXTRACT(HOUR FROM NOW() AT TIME ZONE $1)::int AS hour,
            to_char(NOW() AT TIME ZONE $1, 'YYYY-MM-DD') AS today,
            to_char(NOW() AT TIME ZONE $1, 'YYYY-MM') AS period,
            to_char((NOW() AT TIME ZONE $1) - INTERVAL '1 month', 'YYYY-MM') AS prev_month`,
    [TIMEZONE],
  );
  const result = { silver: null, digest: null, monthly: null };
  result.silver = await checkSilver(force === "silver").catch((error) => `error: ${error.message}`);
  if (force === "digest" || (ctx.hour >= DIGEST_HOUR && (await getState("digest_day")) !== ctx.today)) {
    await setState("digest_day", ctx.today); // antes de enviar: si falla a medias no se duplica en la siguiente vuelta
    result.digest = await sendDigest(ctx);
  }
  if (force === "monthly" || (ctx.hour >= DIGEST_HOUR && (await getState("monthly")) !== ctx.period)) {
    await setState("monthly", ctx.period);
    result.monthly = await sendMonthly(ctx.prev_month);
  }
  logger.info(result, "[CONSUMABLES][REMINDERS] Revision finalizada");
  return result;
}

let cronTask = null;
function startConsumableRemindersJob() {
  if (cronTask) return cronTask;
  const cronExpression = process.env.CONSUMABLE_REMINDERS_CRON || "*/15 7-19 * * 1-5";
  cronTask = cron.schedule(cronExpression, () => {
    runOnce().catch((error) => logger.error({ error: error?.message }, "[CONSUMABLES][REMINDERS] Error en ejecucion programada"));
  }, { timezone: TIMEZONE });
  logger.info({ cronExpression, timezone: TIMEZONE }, "[CONSUMABLES][REMINDERS] Scheduler iniciado");
  return cronTask;
}

module.exports = { runOnce, startConsumableRemindersJob, collectDigest, checkSilver };
