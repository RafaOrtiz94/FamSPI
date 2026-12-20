const cron = require("node-cron");
const logger = require("../config/logger");
const { syncInvoiceMailboxes, MAILBOXES } = require("../modules/viaticos/viaticosInvoiceInbox.service");

// Lee los buzones de facturas de viaticos (VIATICOS_INVOICE_MAILBOXES) pocas veces al dia: una factura no es urgente
// y cada lectura frecuente despertaria el backend y Neon. Si Gmail no trae mensajes nuevos, no se consulta la base.
// Quien necesite antes usa "Buscar ahora" (POST /viaticos/invoice-inbox/sync-mail).
const CRON_EXPRESSION = String(process.env.VIATICOS_INVOICE_SYNC_CRON || "0 8,13,18 * * *").trim();
const TIMEZONE = "America/Guayaquil";

let task = null;
let running = false;

async function runOnce() {
  if (running) return { skipped: true, reason: "en_ejecucion" };
  running = true;
  try {
    const summary = await syncInvoiceMailboxes();
    logger.info({ summary }, "[VIATICOS_INVOICE_MAIL] Buzones procesados");
    return summary;
  } finally {
    running = false;
  }
}

function startViaticosInvoiceMailJob() {
  if (!MAILBOXES().length) {
    logger.info("[VIATICOS_INVOICE_MAIL] Sin VIATICOS_INVOICE_MAILBOXES — scheduler no iniciado");
    return;
  }
  if (task) return;
  if (!cron.validate(CRON_EXPRESSION)) {
    logger.error({ cronExpression: CRON_EXPRESSION }, "[VIATICOS_INVOICE_MAIL] VIATICOS_INVOICE_SYNC_CRON invalido — scheduler no iniciado");
    return;
  }
  task = cron.schedule(CRON_EXPRESSION, () => {
    runOnce().catch((error) => logger.error({ error: error?.message || String(error) }, "[VIATICOS_INVOICE_MAIL] Error en scheduler"));
  }, { timezone: TIMEZONE });
  logger.info({ cronExpression: CRON_EXPRESSION, timezone: TIMEZONE, mailboxes: MAILBOXES() }, "[VIATICOS_INVOICE_MAIL] Scheduler registrado");
}

module.exports = { runOnce, startViaticosInvoiceMailJob };
