// Rutas públicas (sin JWT) de la evaluación F.ST-08: el token del entrenamiento es la credencial
// y cada participante consulta su nota con su clave personal (result_key).
const express = require("express");
const rateLimit = require("express-rate-limit");
const exam = require("./fst08Exam.service");

const router = express.Router();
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

router.get("/:token", wrap((req) => exam.getPublicExam(req.params.token)));
router.get("/:token/resultado/:key", wrap((req) => exam.getPublicResult(req.params.token, req.params.key)));
router.post("/:token", limiter, wrap((req) => exam.submitPublicExam({
  token: req.params.token,
  participantId: req.body?.participant_id,
  answers: req.body?.answers,
  ip: req.ip,
})));

module.exports = router;
