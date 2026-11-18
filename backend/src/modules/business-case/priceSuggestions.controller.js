const logger = require("../../config/logger");
const priceSuggestions = require("./priceSuggestions.service");

function handler(action, failureMessage) {
  return async (req, res) => {
    try {
      return res.json({ ok: true, data: await action(req) });
    } catch (error) {
      if (!error?.status) {
        logger.error({ businessCaseId: req.params.id, error: error?.message || String(error) }, "Error en motor de precios BC");
      }
      return res.status(error?.status || 500).json({
        ok: false,
        code: error?.code || "BC_PRICE_SUGGESTIONS_FAILED",
        message: error?.status ? error.message : failureMessage,
      });
    }
  };
}

module.exports = {
  getSuggestions: handler((req) => priceSuggestions.getSuggestions(req.params.id), "No se pudo calcular la sugerencia de precios."),
  validateSuggestions: handler(
    (req) => priceSuggestions.validateSuggestions(req.params.id, req.body?.items || [], req.user),
    "No se pudo guardar la validacion de precios.",
  ),
};
