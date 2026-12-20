-- 398: SGD fase 2 - difusión por áreas del organigrama y confirmación de lectura ("Leí y entendí").
-- audience_all = true → todo el personal activo; si no, quienes ocupan un cargo en audience_area_ids (org_areas.id).
ALTER TABLE public.sgd_documents
  ADD COLUMN IF NOT EXISTS audience_all BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS audience_area_ids INTEGER[] NOT NULL DEFAULT '{}';

-- Una fila por persona avisada cuando la versión queda vigente.
CREATE TABLE IF NOT EXISTS public.sgd_acknowledgements (
  version_id BIGINT NOT NULL REFERENCES public.sgd_document_versions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  notified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reminded_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  PRIMARY KEY (version_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_sgd_ack_pending ON public.sgd_acknowledgements (user_id) WHERE acknowledged_at IS NULL;
