const cron = require("node-cron");
const logger = require("../config/logger");
const { enrichPendingInvoices } = require("../modules/viaticos/viaticosSriEnrichment.service");
const { recalculateAllowanceTotals } = require("../modules/viaticos/viaticos.service");

const CRON_EXPRESSION = String(process.env.VIATICOS_SRI_ENRICHMENT_CRON || "* * * * *").trim();
const TIMEZONE = "America/Guayaquil";

let task = null;
let running = false;

async function runOnce() {
  if (running) return { skipped: true, reason: "en_ejecucion" };
  running = true;
  try {
    const summary = await enrichPendingInvoices();
    for (const allowanceId of summary.allowance_ids || []) {
      await recalculateAllowanceTotals(allowanceId).catch((error) => {
        logger.warn({ allowanceId, error: error?.message }, "[VIATICOS_SRI] No se recalculo el viatico enriquecido");
      });
    }
    logger.info({ summary }, "[VIATICOS_SRI] Cola de XML procesada");
    return summary;
  } finally {
    running = false;
  }
}

function startViaticosSriEnrichmentJob() {
  if (task) return;
  if (!cron.validate(CRON_EXPRESSION)) {
    logger.error({ cronExpression: CRON_EXPRESSION }, "[VIATICOS_SRI] VIATICOS_SRI_ENRICHMENT_CRON invalido; scheduler no iniciado");
    return;
  }
  task = cron.schedule(CRON_EXPRESSION, () => {
    runOnce().catch((error) => logger.error({ error: error?.message || String(error) }, "[VIATICOS_SRI] Error en scheduler"));
  }, { timezone: TIMEZONE });
  runOnce().catch((error) => logger.error({ error: error?.message || String(error) }, "[VIATICOS_SRI] Error en ejecucion inicial"));
  logger.info({ cronExpression: CRON_EXPRESSION, timezone: TIMEZONE }, "[VIATICOS_SRI] Scheduler registrado");
}

module.exports = { runOnce, startViaticosSriEnrichmentJob };
