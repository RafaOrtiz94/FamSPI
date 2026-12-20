ALTER TABLE servicio.cronograma_actividades_tecnicas
  ADD COLUMN IF NOT EXISTS execution_status TEXT NOT NULL DEFAULT 'pendiente',
  ADD COLUMN IF NOT EXISTS execution_observations TEXT,
  ADD COLUMN IF NOT EXISTS execution_recorded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS execution_recorded_by INTEGER REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE servicio.cronograma_actividades_tecnicas
  DROP CONSTRAINT IF EXISTS cronograma_actividades_execution_status_check;
ALTER TABLE servicio.cronograma_actividades_tecnicas
  ADD CONSTRAINT cronograma_actividades_execution_status_check
  CHECK (execution_status IN ('pendiente', 'realizada', 'no_realizada', 'reprogramada', 'cancelada'));
