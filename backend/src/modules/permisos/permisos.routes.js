const express = require("express");
const router = express.Router();
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const controller = require("./permisos.controller");
const { verifyToken } = require("../../middlewares/auth");
const { requireRole } = require("../../middlewares/roles");
const comp = require("./diasCompensatorios.service");

const rateLimitUserOrIpKey = (req) => (req.user?.id ? `uid:${req.user.id}` : ipKeyGenerator(req));

const createLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitUserOrIpKey,
  message: { ok: false, code: "PERMISOS_CREATE_RATE_LIMIT", message: "Demasiadas solicitudes en poco tiempo. Intenta en unos segundos." },
});

const approvalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitUserOrIpKey,
  message: { ok: false, code: "PERMISOS_APPROVAL_RATE_LIMIT", message: "Demasiadas acciones de aprobación en poco tiempo." },
});

const uploadLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitUserOrIpKey,
  message: { ok: false, code: "PERMISOS_UPLOAD_RATE_LIMIT", message: "Demasiadas subidas de archivos. Intenta en unos minutos." },
});

// Verificación legal pública por token
router.get("/legal-verification/:token", controller.verifyLegalToken);

router.use(verifyToken);

// Feriados trabajados / días compensatorios (antes de rutas /:id)
const wrap = (fn) => async (req, res) => {
  try {
    res.json({ ok: true, ...(await fn(req)) });
  } catch (e) {
    res.status(e.status || 500).json({ ok: false, message: e.message });
  }
};
const TH = requireRole(["talento_humano", "gerencia"]);
router.get("/compensatorios/mios", wrap((req) => comp.listarMios({ user: req.user })));
router.post("/compensatorios", createLimiter, wrap(async (req) => ({ data: await comp.registrar({ user: req.user, ...req.body }) })));
router.get("/compensatorios/pendientes", TH, wrap(async () => ({ data: await comp.listarPendientes() })));
router.get("/compensatorios/historial", TH, wrap(async (req) => ({ data: await comp.historial(req.query) })));
router.post("/compensatorios/:id/verificar", TH, wrap(async (req) => ({
  data: await comp.verificar({ id: Number(req.params.id), user: req.user, aprobar: req.body.aprobar !== false, motivo: req.body.motivo }),
})));

// Día libre por cumpleaños (antes de rutas /:id). "mio" = el usuario de la sesión.
const cumple = require("./cumpleanos.service");
const multer = require("multer");
const cumpleUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 6 } });
const cumpleAdmin = (req, res, next) =>
  cumple.isBirthdayAdmin(req.user) ? next() : res.status(403).json({ ok: false, message: "Solo Talento Humano puede ver esto." });
router.get("/cumpleanos/mio", wrap(async (req) => ({ data: await cumple.getSummary(req.user.id) })));
router.post("/cumpleanos/mio/evidencia", uploadLimiter, cumpleUpload.array("files", 6), wrap(async (req) => ({
  data: await cumple.uploadEvidence({ userId: req.user.id, actor: req.user, files: req.files || [] }),
})));
router.post("/cumpleanos/mio/canjear", createLimiter, wrap(async (req) => ({
  data: await cumple.redeem({ userId: req.user.id, actor: req.user, redeemDate: req.body?.fecha }),
})));
router.post("/cumpleanos/mio/cancelar", createLimiter, wrap(async (req) => ({ data: await cumple.cancelRedeem({ userId: req.user.id, actor: req.user }) })));
router.get("/cumpleanos/qr/:token", wrap(async (req) => ({ data: await cumple.resolveQrToken({ token: req.params.token, actor: req.user }) })));
router.get("/cumpleanos", cumpleAdmin, wrap(async () => ({ data: await cumple.listForTalento() })));
router.get("/cumpleanos/usuario/:userId", cumpleAdmin, wrap(async (req) => ({ data: await cumple.getSummary(Number(req.params.userId)) })));
router.post("/cumpleanos/usuario/:userId/cancelar", cumpleAdmin, wrap(async (req) => ({
  data: await cumple.cancelRedeem({ userId: Number(req.params.userId), actor: req.user }),
})));
router.post("/cumpleanos/usuario/:userId/regenerar-qr", cumpleAdmin, wrap(async (req) => ({
  data: await cumple.regenerateQr({ userId: Number(req.params.userId), actor: req.user }),
})));

// Crear solicitud (permiso o vacación)
router.post("/", createLimiter, (req, res, next) => {
  const contentType = String(req.headers["content-type"] || "").toLowerCase();
  if (!contentType.includes("multipart/form-data")) {
    return next();
  }

  controller.createUpload.any()(req, res, (err) => {
    if (err) {
      let message = err.message;
      if (err.code === "LIMIT_FILE_SIZE") {
        message = "El archivo supera el tamaño máximo permitido de 10 MB.";
      } else if (err.code === "LIMIT_FILE_COUNT") {
        message = "Superaste el número máximo de archivos permitidos (5).";
      }
      return res.status(400).json({ ok: false, message });
    }
    return next();
  });
}, controller.create);
router.post("/estudios/matricula", (req, res, next) => {
  controller.upload.single("matricula")(req, res, (err) => {
    if (err) return res.status(400).json({ ok: false, message: err.message });
    next();
  });
}, controller.registerStudyEnrollment);
router.get("/estudios/matricula/activa", controller.getActiveStudyEnrollment);
router.get("/estudios/matriculas", controller.listMyStudyEnrollments);
router.get("/estudios/matriculas/pendientes", controller.listPendingStudyEnrollments);
router.post("/estudios/matriculas/:id/revisar", controller.reviewStudyEnrollment);

// Aprobación parcial (jefe)
router.post("/:id/aprobar-parcial", approvalLimiter, controller.aprobarParcial);

// Subir justificantes (colaborador) - con multer para archivos
router.post("/:id/justificantes", uploadLimiter, (req, res, next) => {
  controller.upload.any()(req, res, (err) => {
    if (err) {
      let message = err.message;
      if (err.code === "LIMIT_FILE_SIZE") {
        message = "El archivo supera el tamaño máximo permitido de 10 MB. Comprímelo o sube uno más liviano.";
      } else if (err.code === "LIMIT_FILE_COUNT") {
        message = "Superaste el número máximo de archivos permitidos (10).";
      }
      return res.status(400).json({ ok: false, message });
    }
    next();
  });
}, controller.uploadJustificantes);

// Revisar justificantes (jefe aprobador: aceptar / observar / rechazar)
router.post("/:id/justificantes/revisar", approvalLimiter, controller.revisarJustificantes);

// Aprobación final (jefe)
router.post("/:id/aprobar-final", approvalLimiter, controller.aprobarFinal);

// Rechazar
router.post("/:id/rechazar", approvalLimiter, controller.rechazar);
router.post("/:id/cancelar", approvalLimiter, controller.cancelar);
router.post("/:id/cancelar/revisar", approvalLimiter, controller.revisarCancelacion);
router.post("/:id/recovery-plan", controller.updateRecoveryPlan);

// Listar pendientes (jefes)
router.get("/pendientes", controller.listarPendientes);

// Listar mis solicitudes
router.get("/mis-solicitudes", controller.listarMias);

// Resumen por colaborador (talento humano / gerencia)
router.get("/resumen-colaboradores", controller.listarResumenColaboradores);

// Métrica de cobertura legal de firmas avanzadas
router.get("/legal-coverage", controller.getLegalCoverage);

// Resolución de regularización urgente (TH/admin)
router.post("/:id/regularizar", controller.resolverRegularizacion);
router.post("/:id/regularizar/convertir-vacaciones", controller.convertirAVacaciones);

// Reportes TH/gerencia
router.get("/reporte-periodo", controller.getReportePeriodo);
router.get("/kpis", controller.getKpiDashboard);

module.exports = router;
