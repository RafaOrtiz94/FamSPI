const express = require('express');
const router = express.Router();
const ctrl = require('./collaborators.controller');
const { requireRole } = require('../../middlewares/roles');
const multer = require('multer');

const upload = multer({ storage: multer.memoryStorage() });

router.get('/stats', requireRole(['talento_humano', 'gerencia', 'gerencia_general', 'admin', 'comercial']), ctrl.getCollaboratorStats);
router.get('/documents/report', requireRole(['talento_humano', 'gerencia_general']), ctrl.getDocumentsReport);
router.get('/documents/quality-hr', requireRole(['jefe_calidad']), ctrl.getQualityHrDocuments);
router.post('/documents/report/consolidated-pdf', requireRole(['talento_humano', 'gerencia_general']), ctrl.generateDocumentsConsolidated);
router.get('/', requireRole(['talento_humano', 'gerencia', 'gerencia_general', 'admin', 'comercial']), ctrl.listCollaborators);
router.get('/:id/profile', requireRole(['talento_humano', 'gerencia', 'gerencia_general', 'admin', 'comercial']), ctrl.getCollaboratorProfile);
router.put('/:id/profile', requireRole(['talento_humano', 'gerencia', 'gerencia_general', 'admin', 'comercial']), ctrl.updateCollaboratorProfile);
router.post('/:id/documents', requireRole(['talento_humano', 'gerencia', 'gerencia_general', 'admin', 'comercial']), upload.single('file'), ctrl.uploadCollaboratorDocument);
const thDocs = requireRole(['talento_humano', 'gerencia', 'gerencia_general', 'admin']);
router.get('/:id/document-requests', thDocs, ctrl.listDocumentRequests);
router.get('/:id/documents/pending', thDocs, ctrl.getCollaboratorPendingDocuments);
router.post('/:id/document-requests', thDocs, ctrl.requestDocumentUpdate);
router.post('/:id/document-requests/sign', thDocs, upload.single('file'), ctrl.sendDocumentForSignature);
router.delete('/:id/document-requests/:requestId', thDocs, ctrl.cancelDocumentRequest);
router.post('/:id/qualification-pending/:legacyId/resolve', requireRole(['talento_humano', 'gerencia', 'gerencia_general', 'admin']), ctrl.resolveCollaboratorQualificationPending);

module.exports = router;
