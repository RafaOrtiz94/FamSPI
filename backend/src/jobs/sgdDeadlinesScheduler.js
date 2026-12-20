/**
 * SGD: plazos de revisión (48 h), corrección (24 h) y aprobación (48 h) en horas laborables L-V 09-18.
 * Al 75 % avisa al responsable; al vencer avisa a Calidad, al jefe del responsable (organigrama) y a los participantes.
 * Nunca avanza el documento solo. Manual: POST /internal/jobs/sgd/deadlines
 */
const cron = require("node-cron");
const logger = require("../config/logger");
const { runDeadlines } = require("../modules/sgd/sgd.service");

const runOnce = async () => {
  const result = await runDeadlines();
  logger.info(result, "[SGD] Plazos revisados");
  return result;
};

let cronTask = null;
function startSgdDeadlinesJob() {
  if (cronTask) return cronTask;
  const cronExpression = process.env.SGD_DEADLINES_CRON || "*/15 9-18 * * 1-5";
  cronTask = cron.schedule(cronExpression, () => {
    runOnce().catch((error) => logger.error({ error: error?.message }, "[SGD] Error revisando plazos"));
  }, { timezone: "America/Guayaquil" });
  return cronTask;
}

module.exports = { runOnce, startSgdDeadlinesJob };
