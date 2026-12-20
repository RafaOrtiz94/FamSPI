-- 397: SGD - Sistema de Gestión Documental (fase 1: elaboración → revisión → corrección → aprobación → firmas).
-- Reemplaza el esqueleto CA-01-05 (mig 133, nunca aplicado en prod). Plazos en horas laborables L-V 09-18:
-- revisión 48 h, corrección 24 h, aprobación 48 h. Las firmas van por FamSign (signature_workflows,
-- source_module='sgd', source_entity='document_version', source_entity_id = sgd_document_versions.id).

CREATE TABLE IF NOT EXISTS public.sgd_documents (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  doc_type TEXT NOT NULL DEFAULT 'procedimiento'
    CHECK (doc_type IN ('procedimiento', 'instructivo', 'manual', 'registro', 'otro')),
  area_code TEXT NOT NULL,
  current_version_id BIGINT,
  created_by INTEGER REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sgd_documents_code ON public.sgd_documents (UPPER(code));

CREATE TABLE IF NOT EXISTS public.sgd_document_versions (
  id BIGSERIAL PRIMARY KEY,
  document_id BIGINT NOT NULL REFERENCES public.sgd_documents(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'borrador'
    CHECK (status IN ('borrador', 'revision', 'correccion', 'aprobacion', 'firmas', 'vigente', 'obsoleto', 'anulado')),
  change_summary TEXT,
  author_id INTEGER NOT NULL REFERENCES public.users(id),
  reviewer_id INTEGER NOT NULL REFERENCES public.users(id),
  approver_id INTEGER NOT NULL REFERENCES public.users(id),
  google_doc_id TEXT,
  google_doc_url TEXT,
  round INTEGER NOT NULL DEFAULT 0,
  returned_from TEXT CHECK (returned_from IN ('revision', 'aprobacion', 'firmas')),
  stage_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  stage_due_at TIMESTAMPTZ,
  stage_reminded_at TIMESTAMPTZ,
  stage_escalated_at TIMESTAMPTZ,
  signature_workflow_id BIGINT,
  approved_at TIMESTAMPTZ,
  effective_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (document_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_sgd_versions_open ON public.sgd_document_versions (status)
  WHERE status IN ('borrador', 'revision', 'correccion', 'aprobacion', 'firmas');
-- Una sola versión en curso por documento.
CREATE UNIQUE INDEX IF NOT EXISTS uq_sgd_versions_one_open ON public.sgd_document_versions (document_id)
  WHERE status IN ('borrador', 'revision', 'correccion', 'aprobacion', 'firmas');

DO $$ BEGIN
  ALTER TABLE public.sgd_documents
    ADD CONSTRAINT fk_sgd_documents_current_version
    FOREIGN KEY (current_version_id) REFERENCES public.sgd_document_versions(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.sgd_observations (
  id BIGSERIAL PRIMARY KEY,
  version_id BIGINT NOT NULL REFERENCES public.sgd_document_versions(id) ON DELETE CASCADE,
  round INTEGER NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('revision', 'aprobacion', 'firmas')),
  body TEXT NOT NULL,
  author_id INTEGER REFERENCES public.users(id),
  resolved_at TIMESTAMPTZ,
  resolved_by INTEGER REFERENCES public.users(id),
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sgd_observations_version ON public.sgd_observations (version_id);

-- Trazabilidad: cada fase con actor, cargo y hora del servidor (va al registro final del SOP).
CREATE TABLE IF NOT EXISTS public.sgd_version_events (
  id BIGSERIAL PRIMARY KEY,
  version_id BIGINT NOT NULL REFERENCES public.sgd_document_versions(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  actor_id INTEGER REFERENCES public.users(id),
  actor_name TEXT,
  actor_cargo TEXT,
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sgd_events_version ON public.sgd_version_events (version_id, created_at);
