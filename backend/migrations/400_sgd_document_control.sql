-- SGD: control documental según POE CA-01-05 (revisión cada 3 años, F.CA-07, F.CA-08, documentos externos),
-- documentos relacionados y solicitudes de cambio.
BEGIN;

ALTER TABLE public.sgd_documents
  ADD COLUMN IF NOT EXISTS review_due_at DATE,
  ADD COLUMN IF NOT EXISTS review_notice_level SMALLINT NOT NULL DEFAULT 0, -- 1 = 60 días, 2 = 15 días, 3 = vencida
  ADD COLUMN IF NOT EXISTS archive_mode TEXT CHECK (archive_mode IN ('fisico', 'electronico', 'ambos')),
  ADD COLUMN IF NOT EXISTS archive_location TEXT,
  ADD COLUMN IF NOT EXISTS retention_years INTEGER CHECK (retention_years BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS disposition TEXT,
  ADD COLUMN IF NOT EXISTS external_issuer TEXT,
  ADD COLUMN IF NOT EXISTS external_edition TEXT;

ALTER TABLE public.sgd_documents DROP CONSTRAINT IF EXISTS sgd_documents_doc_type_check;
ALTER TABLE public.sgd_documents ADD CONSTRAINT sgd_documents_doc_type_check
  CHECK (doc_type IN ('procedimiento', 'protocolo', 'instructivo', 'manual', 'registro', 'externo', 'otro'));

-- Revisión a 3 años para lo que ya está vigente.
UPDATE public.sgd_documents d SET review_due_at = (v.effective_at + INTERVAL '3 years')::date
  FROM public.sgd_document_versions v
 WHERE v.id = d.current_version_id AND v.effective_at IS NOT NULL AND d.review_due_at IS NULL;

CREATE TABLE IF NOT EXISTS public.sgd_document_links (
  document_id BIGINT NOT NULL REFERENCES public.sgd_documents(id) ON DELETE CASCADE,
  related_id BIGINT NOT NULL REFERENCES public.sgd_documents(id) ON DELETE CASCADE,
  created_by INTEGER REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (document_id, related_id),
  CHECK (document_id < related_id) -- un solo registro por par
);
CREATE INDEX IF NOT EXISTS idx_sgd_links_related ON public.sgd_document_links (related_id);

CREATE TABLE IF NOT EXISTS public.sgd_controlled_copies (
  id BIGSERIAL PRIMARY KEY,
  document_id BIGINT NOT NULL REFERENCES public.sgd_documents(id) ON DELETE CASCADE,
  version_id BIGINT NOT NULL REFERENCES public.sgd_document_versions(id) ON DELETE CASCADE,
  recipient TEXT NOT NULL,
  reason TEXT,
  delivered_by INTEGER REFERENCES public.users(id),
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  withdrawn_by INTEGER REFERENCES public.users(id),
  withdrawn_at TIMESTAMPTZ,
  withdrawal_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_sgd_copies_open ON public.sgd_controlled_copies (document_id) WHERE withdrawn_at IS NULL;

CREATE TABLE IF NOT EXISTS public.sgd_change_requests (
  id BIGSERIAL PRIMARY KEY,
  document_id BIGINT NOT NULL REFERENCES public.sgd_documents(id) ON DELETE CASCADE,
  requested_by INTEGER NOT NULL REFERENCES public.users(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'abierta' CHECK (status IN ('abierta', 'aceptada', 'rechazada')),
  resolved_by INTEGER REFERENCES public.users(id),
  resolved_at TIMESTAMPTZ,
  resolution_note TEXT,
  version_id BIGINT REFERENCES public.sgd_document_versions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sgd_change_requests_open ON public.sgd_change_requests (document_id) WHERE status = 'abierta';

COMMIT;
