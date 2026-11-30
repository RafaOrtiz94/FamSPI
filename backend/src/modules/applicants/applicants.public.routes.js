// Formulario publico de postulacion por vacante: /api/v1/applicants/public/:token (sin JWT).
const express = require("express");
const rateLimit = require("express-rate-limit");
const logger = require("../../config/logger");
const { getPublicVacancy, submitPublicApplication } = require("./applicantsPublicLink.service");

// El body JSON (CV + carta en base64) ya lo parsea app.js con limite de 25 MB.
const router = express.Router();

const submitLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, message: "Demasiados envios. Intenta nuevamente en unos minutos." },
});

const handle = (fn) => async (req, res) => {
  try {
    return res.json({ ok: true, data: await fn(req) });
  } catch (err) {
    if (!err.status) logger.error({ err }, "Error en postulacion publica");
    return res.status(err.status || 500).json({ ok: false, message: err.status ? err.message : "No se pudo procesar la postulacion." });
  }
};

router.get("/:token", handle((req) => getPublicVacancy(req.params.token)));
router.post(
  "/:token",
  submitLimiter,
  handle(async (req) => {
    const result = await submitPublicApplication(req.params.token, req.body, {
      ip: req.ip,
      userAgent: req.get("User-Agent"),
    });
    return { fullname: result.fullname };
  })
);

module.exports = router;
