const express = require("express");
const controller = require("./gmailContext.controller");
const { verifyAddonIdentity } = require("./gmailContextAddonAuth");

const router = express.Router();
router.use(verifyAddonIdentity);

router.get("/communications", controller.list);
router.post("/communications", controller.register);
router.get("/communications/by-message/:gmailMessageId", controller.byMessage);
router.get("/communications/:id/client-suggestions", controller.clientSuggestions);
router.get("/communications/:id/process-candidates", controller.processCandidates);
router.post("/communications/:id/auto-link", controller.autoLink);
router.post("/communications/:id/link", controller.link);
router.post("/communications/:id/discard", controller.discard);
router.get("/search/clients", controller.searchClients);
router.get("/search/processes", controller.searchProcesses);

module.exports = router;
