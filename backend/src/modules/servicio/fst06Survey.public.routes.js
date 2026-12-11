// Rutas públicas (sin JWT) de la encuesta F.ST-06: el token del entrenamiento es la credencial.
const express = require("express");
const rateLimit = require("express-rate-limit");
const survey = require("./fst06Survey.service");

const router = express.Router();
// Los participantes suelen compartir la red del laboratorio: límite holgado por IP.
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, message: "Demasiados envíos desde esta red. Intenta nuevamente en unos minutos." },
});
const wrap = (fn) => async (req, res, next) => {
  try {
    res.json({ ok: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

router.get("/:token", wrap((req) => survey.getPublicSurvey(req.params.token)));
router.post("/:token", limiter, wrap((req) => survey.submitPublicSurvey({
  token: req.params.token,
  participantId: req.body?.participant_id,
  answers: req.body?.answers,
  observations: req.body?.observations,
  ip: req.ip,
})));

module.exports = router;
