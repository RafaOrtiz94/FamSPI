-- SGD: carga de documentos existentes con su historial de versiones (V1 .. vigente) y tipo "protocolo".
-- Las versiones cargadas guardan el PDF oficial en Drive y los nombres históricos de quien elaboró,
-- revisó y aprobó (pueden no ser usuarios de SPI); por eso revisor y aprobador dejan de ser obligatorios.
BEGIN;

ALTER TABLE public.sgd_document_versions
  ADD COLUMN IF NOT EXISTS imported BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS file_drive_id TEXT,
  ADD COLUMN IF NOT EXISTS historic_author TEXT,
  ADD COLUMN IF NOT EXISTS historic_reviewer TEXT,
  ADD COLUMN IF NOT EXISTS historic_approver TEXT;

ALTER TABLE public.sgd_document_versions ALTER COLUMN reviewer_id DROP NOT NULL;
ALTER TABLE public.sgd_document_versions ALTER COLUMN approver_id DROP NOT NULL;

DO $$
DECLARE c TEXT;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'public.sgd_documents'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%doc_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.sgd_documents DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE public.sgd_documents ADD CONSTRAINT sgd_documents_doc_type_check
  CHECK (doc_type IN ('procedimiento', 'protocolo', 'instructivo', 'manual', 'registro', 'otro'));

COMMIT;
