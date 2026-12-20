const express = require("express");
const multer = require("multer");
const { verifyToken } = require("../../middlewares/auth");
const { requireRole } = require("../../middlewares/roles");
const svc = require("./orgStructure.service");

const router = express.Router();
// Editan Talento Humano y gerencia (admin/administrador pasan siempre por requireRole).
const EDITORS = requireRole(["talento_humano", "gerencia"]);
const DOC_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => (DOC_TYPES.has(file.mimetype) ? cb(null, true) : cb(new Error("Solo se aceptan documentos PDF o Word."))),
});

const handle = (fn) => async (req, res) => {
  try {
    res.json({ ok: true, data: await fn(req) });
  } catch (e) {
    res.status(e.status || 500).json({ ok: false, message: e.status ? e.message : "No se pudo completar la operación." });
  }
};

router.use(verifyToken);

router.get("/", handle(() => svc.getStructure()));
router.get("/users", EDITORS, handle(() => svc.listUsers()));

router.post("/areas", EDITORS, handle((req) => svc.saveArea(null, req.body)));
router.put("/areas/:id", EDITORS, handle((req) => svc.saveArea(Number(req.params.id), req.body)));

router.post("/positions", EDITORS, handle((req) => svc.createPosition(req.body)));
router.put("/positions/:id", EDITORS, handle((req) => svc.updatePosition(Number(req.params.id), req.body)));
router.delete("/positions/:id", EDITORS, handle((req) => svc.deletePosition(Number(req.params.id))));
router.post(
  "/positions/:id/profile-document",
  EDITORS,
  (req, res, next) => upload.single("file")(req, res, (err) => {
    if (!err) return next();
    const message = err.code === "LIMIT_FILE_SIZE" ? "El documento supera los 15 MB." : err.message;
    return res.status(400).json({ ok: false, message });
  }),
  handle((req) => svc.uploadProfileDocument(Number(req.params.id), req.file, req.user))
);

router.post("/links", EDITORS, handle((req) => svc.createLink(req.body, req.user)));
router.delete("/links/:id", EDITORS, handle((req) => svc.deleteLink(Number(req.params.id))));

module.exports = router;
