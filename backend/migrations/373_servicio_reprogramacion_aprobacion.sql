ALTER TABLE servicio.cronograma_actividades_tecnicas
  ADD COLUMN IF NOT EXISTS reschedule_proposed_date DATE,
  ADD COLUMN IF NOT EXISTS reschedule_observations TEXT,
  ADD COLUMN IF NOT EXISTS reschedule_status TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS reschedule_reviewed_by INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reschedule_reviewed_at TIMESTAMPTZ;
ALTER TABLE servicio.cronograma_actividades_tecnicas DROP CONSTRAINT IF EXISTS cronograma_actividades_reschedule_status_check;
ALTER TABLE servicio.cronograma_actividades_tecnicas ADD CONSTRAINT cronograma_actividades_reschedule_status_check CHECK (reschedule_status IN ('none','pending','approved','rejected'));
