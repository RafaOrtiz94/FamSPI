// Rutas publicas (sin JWT) de confirmacion de recepcion: el token del acta es la credencial.
const express = require("express");
const receipts = require("./consumableReceipts.service");

const router = express.Router();
const wrap = (fn) => async (req, res, next) => {
  try {
    res.json({ ok: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};

router.get("/:token", wrap((req) => receipts.getPublicReceipt(req.params.token)));
router.post("/:token", wrap((req) => receipts.respondPublicReceipt({
  token: req.params.token,
  decision: req.body?.decision,
  receiverName: req.body?.receiver_name,
  receiverIdDoc: req.body?.receiver_id_doc,
  notes: req.body?.notes,
  receivedLines: req.body?.received_lines,
  ip: req.ip,
})));

module.exports = router;
