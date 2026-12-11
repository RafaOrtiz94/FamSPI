-- Pedidos de Talento Humano sobre documentos del colaborador:
--  kind = 'update': TH pide cargar o actualizar un documento (con motivo). Se resuelve solo cuando
--                   el colaborador o TH sube ese tipo de documento.
--  kind = 'sign'  : TH envía un PDF (aviso de entrada, contrato, confidencialidad...) a firmar por
--                   FamSign. Al completarse, el PDF sellado entra al expediente (collaborator_documents).
CREATE TABLE IF NOT EXISTS collaborator_document_requests (
  id                    SERIAL PRIMARY KEY,
  user_id               INTEGER NOT NULL REFERENCES users(id),
  doc_type              TEXT NOT NULL,
  kind                  TEXT NOT NULL CHECK (kind IN ('update', 'sign')),
  reason                TEXT,
  status                TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'cancelled', 'rejected')),
  signature_workflow_id INTEGER,
  resolved_document_id  INTEGER,
  requested_by          INTEGER REFERENCES users(id),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at           TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS ix_collab_doc_requests_open
  ON collaborator_document_requests (user_id, doc_type) WHERE status = 'open';
