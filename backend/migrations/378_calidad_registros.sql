-- Registros comunes de los procedimientos de Calidad (CA-01-xx).
-- Cada procedimiento define en backend/src/modules/calidad/registros/definitions.js sus tipos de registro,
-- campos, estados y transiciones; aqui se guardan los datos y el historial de estados (trazabilidad).
-- Idempotente.

CREATE TABLE IF NOT EXISTS public.calidad_registros (
  id BIGSERIAL PRIMARY KEY,
  module_code VARCHAR(10) NOT NULL,
  kind VARCHAR(40) NOT NULL,
  parent_id BIGINT REFERENCES public.calidad_registros(id) ON DELETE RESTRICT,
  status VARCHAR(40) NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by INTEGER,
  created_by_email TEXT,
  updated_by_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_calidad_registros_modulo ON public.calidad_registros (module_code, kind, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_calidad_registros_parent ON public.calidad_registros (parent_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.calidad_registros_historial (
  id BIGSERIAL PRIMARY KEY,
  registro_id BIGINT NOT NULL REFERENCES public.calidad_registros(id) ON DELETE CASCADE,
  from_status VARCHAR(40),
  to_status VARCHAR(40) NOT NULL,
  note TEXT,
  actor_id INTEGER,
  actor_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calidad_registros_historial ON public.calidad_registros_historial (registro_id, created_at);
