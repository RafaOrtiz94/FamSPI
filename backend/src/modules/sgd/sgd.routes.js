const express = require("express");
const multer = require("multer");
const service = require("./sgd.service");
const control = require("./sgdControl.service");

// Cualquier usuario autenticado elabora documentos; ver/actuar se valida en el servicio
// (participantes de la versión, o calidad/gerencia/admin para ver todo).
const router = express.Router();

const handle = (fn, status = 200) => async (req, res) => {
  try {
    res.status(status).json({ ok: true, data: await fn(req) });
  } catch (error) {
    const code = error?.status || 500;
    if (code >= 500 && !error?.status) console.error("[SGD]", error);
    res.status(code).json({ ok: false, message: error?.status ? error.message : "No se pudo completar la acción del SGD." });
  }
};

// Archivo binario (PDF firmado, Excel de la lista maestra).
const sendFile = (fn, type, disposition) => async (req, res) => {
  try {
    const { buffer, filename } = await fn(req);
    res.set("Content-Type", type);
    res.set("Content-Disposition", `${disposition}; filename="${filename}"`);
    res.send(Buffer.from(buffer));
  } catch (error) {
    res.status(error?.status || 500).json({ ok: false, message: error?.status ? error.message : "No se pudo generar el archivo." });
  }
};

router.get("/documents", handle((req) => service.listDocuments(req.user, { status: req.query.status })));
router.get("/master-list", handle((req) => service.masterList({ docType: req.query.type })));
router.get("/master-list.xlsx", sendFile((req) => service.masterListXlsx({ docType: req.query.type }),
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "attachment"));
router.get("/versions/:id/pdf", sendFile((req) => service.signedPdf(req.user, Number(req.params.id)), "application/pdf", "inline"));
router.get("/candidates", handle((req) => service.listCandidates(req.user)));
router.get("/next-code", handle((req) => service.nextCode(req.query.area)));
router.get("/documents/:id", handle((req) => service.getDocument(Number(req.params.id), req.user)));
router.post("/documents", handle((req) => service.createDocument(req.user, req.body), 201));
// Carga de un documento existente con su historial: un PDF por versión (pdf_0..) y el Word de la vigente (word).
const importUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 41 } });
router.post("/documents/import", (req, res, next) => importUpload.any()(req, res, (error) => {
  if (!error) return next();
  const message = error.code === "LIMIT_FILE_SIZE" ? "Cada archivo puede pesar hasta 25 MB." : "No se pudieron recibir los archivos.";
  return res.status(400).json({ ok: false, message });
}), handle((req) => service.importDocument(req.user, req.body, req.files || []), 201));
router.post("/documents/:id/versions", handle((req) => service.createNewVersion(req.user, Number(req.params.id), req.body), 201));
// Control documental: revisión periódica, F.CA-07, relacionados, copias controladas, solicitudes, externos, cumplimiento.
const id = (req) => Number(req.params.id);
const editionUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });
router.get("/compliance", handle((req) => control.compliance(req.user)));
router.post("/documents/:id/reviewed", handle((req) => control.markReviewed(req.user, id(req), req.body)));
router.put("/documents/:id/record-info", handle((req) => control.updateRecordInfo(req.user, id(req), req.body)));
router.post("/documents/:id/links", handle((req) => control.addLink(req.user, id(req), req.body)));
router.delete("/documents/:id/links/:relatedId", handle((req) => control.removeLink(req.user, id(req), Number(req.params.relatedId))));
router.post("/documents/:id/copies", handle((req) => control.addCopy(req.user, id(req), req.body)));
router.post("/copies/:id/withdraw", handle((req) => control.withdrawCopy(req.user, id(req), req.body)));
router.post("/documents/:id/change-requests", handle((req) => control.createChangeRequest(req.user, id(req), req.body)));
router.post("/change-requests/:id/resolve", handle((req) => control.resolveChangeRequest(req.user, id(req), req.body)));
router.post("/documents/:id/editions", (req, res, next) => editionUpload.single("pdf")(req, res, (error) => {
  if (!error) return next();
  return res.status(400).json({ ok: false, message: error.code === "LIMIT_FILE_SIZE" ? "El PDF puede pesar hasta 25 MB." : "No se pudo recibir el archivo." });
}), handle((req) => control.addExternalEdition(req.user, id(req), req.body, req.file), 201));
router.post("/versions/:id/submit", handle((req) => service.submit(req.user, Number(req.params.id), req.body)));
router.post("/versions/:id/review", handle((req) => service.review(req.user, Number(req.params.id), req.body)));
router.post("/versions/:id/approve", handle((req) => service.approve(req.user, Number(req.params.id), req.body)));
router.post("/versions/:id/cancel", handle((req) => service.cancel(req.user, Number(req.params.id), req.body)));
router.post("/versions/:id/acknowledge", handle((req) => service.acknowledge(req.user, Number(req.params.id))));
router.post("/versions/:id/remind", handle((req) => service.remindAcknowledgements(req.user, Number(req.params.id))));
router.post("/observations/:id/resolve", handle((req) => service.resolveObservation(req.user, Number(req.params.id), req.body)));

module.exports = router;
