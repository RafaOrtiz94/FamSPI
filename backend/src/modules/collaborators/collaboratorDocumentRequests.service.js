// Documentos pendientes del colaborador y pedidos de Talento Humano (migración 380).
//  - Pendientes de Mi perfil: obligatorios que faltan, vencidos por vigencia (validityMonths del
//    catálogo), pedidos de actualización abiertos y documentos por firmar en FamSign.
//  - TH pide actualizar (kind 'update', con motivo): se resuelve solo al subir ese tipo.
//  - TH envía un PDF a firmar (kind 'sign'): workflow FamSign source_module 'talento_humano';
//    al completarse, el PDF sellado entra al expediente (onSignatureWorkflowSynced).
const db = require("../../config/db");
const { HASH_ALGORITHM } = require("../../utils/documentHash");
const {
  COLLABORATOR_DOCUMENT_CATALOG,
  getCollaboratorDocumentDefinition,
  normalizeCollaboratorDocumentType,
} = require("../shared/collaboratorDocumentCatalog");

const SOURCE_MODULE = "talento_humano";
const SOURCE_ENTITY = "collaborator_document_request";
const SIGNABLE_AREAS = new Set(["talento_humano", "financiero"]);

const httpError = (message, status = 400) => Object.assign(new Error(message), { status });

const PROFILE_REQUIRED = COLLABORATOR_DOCUMENT_CATALOG.filter((d) => d.ownerArea === "profile" && d.required);

const labelOf = (docType) => getCollaboratorDocumentDefinition(docType)?.label || docType;

async function getPendingDocuments(userId) {
  const [{ rows: docs }, { rows: requests }] = await Promise.all([
    db.query(
      `SELECT doc_type, MAX(created_at) AS latest
         FROM collaborator_documents
        WHERE user_id = $1 AND COALESCE(is_active, true)
        GROUP BY doc_type`,
      [userId],
    ),
    db.query(
      `SELECT r.id, r.doc_type, r.kind, r.reason, r.created_at, r.signature_workflow_id, u.fullname AS requested_by_name
         FROM collaborator_document_requests r
         LEFT JOIN users u ON u.id = r.requested_by
        WHERE r.user_id = $1 AND r.status = 'open'
        ORDER BY r.created_at ASC`,
      [userId],
    ),
  ]);
  const latest = new Map();
  for (const d of docs) {
    const key = normalizeCollaboratorDocumentType(d.doc_type);
    if (!latest.has(key) || new Date(d.latest) > new Date(latest.get(key))) latest.set(key, d.latest);
  }

  const items = new Map();
  for (const def of PROFILE_REQUIRED) {
    const at = latest.get(def.code);
    if (!at) {
      items.set(def.code, { doc_type: def.code, label: def.label, status: "missing" });
    } else if (def.validityMonths) {
      const due = new Date(at);
      due.setMonth(due.getMonth() + def.validityMonths);
      if (due < new Date()) {
        items.set(def.code, { doc_type: def.code, label: def.label, status: "expired", uploaded_at: at, validity_months: def.validityMonths });
      }
    }
  }
  for (const r of requests) {
    const docType = normalizeCollaboratorDocumentType(r.doc_type);
    const base = { doc_type: docType, label: labelOf(docType), request_id: r.id, reason: r.reason, requested_by_name: r.requested_by_name, requested_at: r.created_at };
    if (r.kind === "sign") {
      items.set(`sign:${r.id}`, { ...base, status: "to_sign", signature_workflow_id: r.signature_workflow_id });
    } else {
      items.set(docType, { ...base, status: "requested", profile_upload: getCollaboratorDocumentDefinition(docType)?.ownerArea === "profile" });
    }
  }
  const list = [...items.values()];
  return { count: list.length, items: list };
}

async function listRequests(userId) {
  const { rows } = await db.query(
    `SELECT r.*, u.fullname AS requested_by_name
       FROM collaborator_document_requests r
       LEFT JOIN users u ON u.id = r.requested_by
      WHERE r.user_id = $1
      ORDER BY (r.status = 'open') DESC, r.created_at DESC
      LIMIT 50`,
    [userId],
  );
  return rows.map((r) => ({ ...r, label: labelOf(r.doc_type) }));
}

async function requestUpdate(userId, docType, reason, actor) {
  const code = normalizeCollaboratorDocumentType(docType);
  if (!getCollaboratorDocumentDefinition(code)) throw httpError("Tipo de documento desconocido");
  const text = String(reason || "").trim();
  if (text.length < 5) throw httpError("Indica el motivo (mínimo 5 caracteres)");
  const { rows: open } = await db.query(
    `UPDATE collaborator_document_requests SET reason = $3, requested_by = $4, created_at = now()
      WHERE user_id = $1 AND doc_type = $2 AND kind = 'update' AND status = 'open'
      RETURNING *`,
    [userId, code, text, actor?.id || null],
  );
  if (open[0]) return open[0];
  const { rows } = await db.query(
    `INSERT INTO collaborator_document_requests (user_id, doc_type, kind, reason, requested_by)
     VALUES ($1, $2, 'update', $3, $4) RETURNING *`,
    [userId, code, text, actor?.id || null],
  );
  return rows[0];
}

async function cancelRequest(userId, requestId, actor) {
  const { rows } = await db.query(
    `UPDATE collaborator_document_requests SET status = 'cancelled', resolved_at = now()
      WHERE id = $1 AND user_id = $2 AND status = 'open' RETURNING *`,
    [requestId, userId],
  );
  if (!rows[0]) throw httpError("El pedido no existe o ya no está abierto", 404);
  if (rows[0].kind === "sign" && rows[0].signature_workflow_id) {
    await db.query(
      `UPDATE signature_workflows SET status = 'cancelled' WHERE id = $1 AND status NOT IN ('completed', 'rejected', 'cancelled')`,
      [rows[0].signature_workflow_id],
    ).catch(() => {});
  }
  return { ...rows[0], cancelled_by: actor?.id || null };
}

// Llamado al subir un documento (perfil o TH): cierra los pedidos de actualización de ese tipo.
async function resolveUpdateRequests(userId, docType, documentId = null) {
  const code = normalizeCollaboratorDocumentType(docType);
  if (!userId || !code) return;
  await db.query(
    `UPDATE collaborator_document_requests
        SET status = 'resolved', resolved_at = now(), resolved_document_id = $3
      WHERE user_id = $1 AND doc_type = $2 AND kind = 'update' AND status = 'open'`,
    [userId, code, documentId],
  );
}

async function sendForSignature(userId, docType, file, { thSigns = false } = {}, actor) {
  const code = normalizeCollaboratorDocumentType(docType);
  const def = getCollaboratorDocumentDefinition(code);
  if (!def || !SIGNABLE_AREAS.has(def.ownerArea)) throw httpError("Ese documento no se firma desde Talento Humano");
  if (!file?.buffer?.length) throw httpError("Adjunta el PDF a firmar");
  if (file.mimetype !== "application/pdf" && !/\.pdf$/i.test(file.originalname || "")) throw httpError("El documento debe ser PDF");

  const signatureWorkflows = require("../signature-workflows/signatureWorkflows.service");
  const { validateCreateWorkflowPayload } = require("../signature-workflows/signatureWorkflows.validation");
  const { rows: users } = await db.query(`SELECT id, email, fullname, role FROM users WHERE id = ANY($1::int[])`, [[userId, actor?.id].filter(Boolean)]);
  const collaborator = users.find((u) => Number(u.id) === Number(userId));
  if (!collaborator?.email) throw httpError("El colaborador no tiene correo para firmar", 400);
  const actorRow = users.find((u) => Number(u.id) === Number(actor?.id));

  const signerOf = async (u, order, fallbackRole) => {
    const snap = await signatureWorkflows.resolveSignerSnapshot(u.id);
    return {
      user_id: u.id, email: u.email, name: snap?.name || u.fullname || u.email,
      role: snap?.role || fallbackRole, cedula: snap?.cedula || null, sequence_order: order, is_required: true,
    };
  };
  const signers = [await signerOf(collaborator, 1, "colaborador")];
  if (thSigns && actorRow?.email && Number(actorRow.id) !== Number(userId)) signers.push(await signerOf(actorRow, 2, "talento_humano"));

  const { rows: created } = await db.query(
    `INSERT INTO collaborator_document_requests (user_id, doc_type, kind, reason, requested_by)
     VALUES ($1, $2, 'sign', $3, $4) RETURNING *`,
    [userId, code, `Firmar ${def.label}`, actor?.id || null],
  );
  const request = created[0];
  try {
    const payload = validateCreateWorkflowPayload({
      source_module: SOURCE_MODULE,
      source_entity: SOURCE_ENTITY,
      source_entity_id: Number(request.id),
      document_type: `th_${code.toLowerCase()}`,
      title: `${def.label} - ${collaborator.fullname || collaborator.email}`,
      description: null,
      document: {
        filename: file.originalname || `${code}.pdf`,
        pdf_base64: file.buffer.toString("base64"),
        source_sha256: require("crypto").createHash("sha256").update(file.buffer).digest("hex"),
      },
      signers,
      meta: { request_id: request.id, user_id: userId, doc_type: code },
    });
    const wf = await signatureWorkflows.createWorkflow({ payload, user: actor });
    await db.query(`UPDATE collaborator_document_requests SET signature_workflow_id = $2 WHERE id = $1`, [request.id, wf.workflow.id]);
    const sent = await signatureWorkflows.sendWorkflow(wf.workflow.id, actor);
    return { ...request, signature_workflow_id: wf.workflow.id, workflow_status: sent?.workflow?.status || null };
  } catch (err) {
    await db.query(`DELETE FROM collaborator_document_requests WHERE id = $1`, [request.id]).catch(() => {});
    throw err;
  }
}

// Gancho de signatureWorkflows.syncSourceRecord (misma transacción del workflow).
async function onSignatureWorkflowSynced(client, workflow, currentDocument) {
  const status = String(workflow.status || "").toLowerCase();
  const requestId = Number(workflow.source_entity_id);
  if (status === "completed") {
    const { rows } = await client.query(
      `SELECT * FROM collaborator_document_requests WHERE id = $1 AND status = 'open' FOR UPDATE`,
      [requestId],
    );
    const request = rows[0];
    if (!request) return;
    const { resolveDocumentStorageMetadata } = require("./collaborators.service");
    const meta = resolveDocumentStorageMetadata(request.doc_type);
    const filename = currentDocument?.filename ? currentDocument.filename.replace(/\.pdf$/i, "") + "_FIRMADO.pdf" : `${request.doc_type}_FIRMADO.pdf`;
    const { rows: doc } = await client.query(
      `INSERT INTO collaborator_documents
         (user_id, doc_type, drive_file_id, drive_url, file_name, mime_type, content_hash_sha256, hash_algorithm, uploaded_by, owner_area, source_channel)
       VALUES ($1, $2, $3, $4, $5, 'application/pdf', $6, $10, $7, $8, $9)
       RETURNING id`,
      [
        request.user_id, request.doc_type,
        currentDocument?.final_drive_file_id || null,
        currentDocument?.final_drive_url || `/dashboard/signatures/workflows/${workflow.id}`,
        filename,
        currentDocument?.final_sha256 || currentDocument?.source_sha256 || null,
        request.requested_by, meta.owner_area, meta.source_channel, HASH_ALGORITHM,
      ],
    );
    await client.query(
      `UPDATE collaborator_document_requests SET status = 'resolved', resolved_at = now(), resolved_document_id = $2 WHERE id = $1`,
      [requestId, doc[0].id],
    );
  } else if (status === "rejected" || status === "cancelled") {
    await client.query(
      `UPDATE collaborator_document_requests SET status = $2, resolved_at = now() WHERE id = $1 AND status = 'open'`,
      [requestId, status],
    );
  }
}

module.exports = {
  SOURCE_MODULE,
  SOURCE_ENTITY,
  getPendingDocuments,
  listRequests,
  requestUpdate,
  cancelRequest,
  resolveUpdateRequests,
  sendForSignature,
  onSignatureWorkflowSynced,
};
