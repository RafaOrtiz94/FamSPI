// Job diario de viaticos (06:00 Ecuador, VIATICOS_AUTO_SUBMIT_CRON) + corte semanal (lunes 00:05, VIATICOS_WEEKLY_EXPIRY_CRON).
// Plazo semanal: cada salida se envia como maximo el domingo 23:59 de la semana de su regreso; lo no enviado vence.
// Ya no existe el envio automatico mensual (autoSubmitPreviousMonth): el colaborador envia cada semana.
const cron = require("node-cron");
const logger = require("../config/logger");
const { expireOverdueAllowances, notifyWeeklyDeadline } = require("../modules/viaticos/viaticos.service");
const { retryPending } = require("../modules/viaticos/viaticosInvoiceInbox.service");

const CRON_EXPRESSION = String(process.env.VIATICOS_AUTO_SUBMIT_CRON || "0 6 * * *").trim();
const EXPIRY_CRON_EXPRESSION = String(process.env.VIATICOS_WEEKLY_EXPIRY_CRON || "5 0 * * 1").trim();
const TIMEZONE = "America/Guayaquil";

let task = null;
let expiryTask = null;
let running = false;

async function runOnce({ now = new Date() } = {}) {
  if (running) return { skipped: true, reason: "en_ejecucion" };
  running = true;
  try {
    const invoicesAssigned = await retryPending().catch((error) => {
      logger.error({ error: error?.message }, "[VIATICOS_DAILY] Error reordenando facturas del buzon");
      return 0;
    });
    // Corre tambien a diario por si el corte del lunes no se ejecuto (instancia caida).
    const expired = await expireOverdueAllowances({ now });
    const reminders = await notifyWeeklyDeadline({ now });
    logger.info({ invoicesAssigned, expired, reminders }, "[VIATICOS_DAILY] Corrida diaria");
    return { invoicesAssigned, expired, reminders };
  } finally {
    running = false;
  }
}

function startViaticosMonthlyAutoSubmitJob() {
  if (task) return;
  if (!cron.validate(CRON_EXPRESSION) || !cron.validate(EXPIRY_CRON_EXPRESSION)) {
    logger.error({ CRON_EXPRESSION, EXPIRY_CRON_EXPRESSION }, "[VIATICOS_DAILY] Expresion cron invalida - scheduler no iniciado");
    return;
  }
  task = cron.schedule(CRON_EXPRESSION, () => {
    runOnce().catch((error) => logger.error({ error: error?.message || String(error) }, "[VIATICOS_DAILY] Error en scheduler"));
  }, { timezone: TIMEZONE });
  expiryTask = cron.schedule(EXPIRY_CRON_EXPRESSION, () => {
    expireOverdueAllowances()
      .then((summary) => logger.info({ summary }, "[VIATICOS_WEEKLY] Corte semanal"))
      .catch((error) => logger.error({ error: error?.message || String(error) }, "[VIATICOS_WEEKLY] Error en corte semanal"));
  }, { timezone: TIMEZONE });
  logger.info({ CRON_EXPRESSION, EXPIRY_CRON_EXPRESSION, timezone: TIMEZONE }, "[VIATICOS_DAILY] Scheduler registrado");
}

module.exports = { runOnce, startViaticosMonthlyAutoSubmitJob };
