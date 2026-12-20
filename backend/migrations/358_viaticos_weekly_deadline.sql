-- 358: Plazo semanal de viaticos. Cada salida operacional se envia como maximo el domingo 23:59 (Ecuador)
-- de la semana de su regreso; lo no enviado pasa a workflow_status = 'vencido' y solo Talento Humano lo reabre (una vez).
-- Idempotente. ensureSchema hace lo mismo al iniciar el backend; aplicar en Neon ANTES de desplegar.
-- Los viaticos editables existentes reciben como minimo el proximo domingo 23:59 (no vencen de golpe).

BEGIN;

ALTER TABLE travel_allowances
  ADD COLUMN IF NOT EXISTS submission_deadline_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expired_reopen_count INTEGER NOT NULL DEFAULT 0;

UPDATE travel_allowances ta
   SET submission_deadline_at = GREATEST(
         (((date_trunc('week', COALESCE(ae.return_time, ae.start_time) AT TIME ZONE 'America/Guayaquil')::date + 6)
           + TIME '23:59:59') AT TIME ZONE 'America/Guayaquil'),
         (((date_trunc('week', NOW() AT TIME ZONE 'America/Guayaquil')::date + 6)
           + TIME '23:59:59') AT TIME ZONE 'America/Guayaquil')),
       updated_at = NOW()
  FROM attendance_exceptions ae
 WHERE ae.id = ta.source_id
   AND ta.source_type = 'operational_exit'
   AND ta.submission_deadline_at IS NULL
   AND COALESCE(ta.workflow_status, 'borrador') IN ('', 'borrador', 'enviado_por_completar');

CREATE INDEX IF NOT EXISTS idx_travel_allowances_submission_deadline
  ON travel_allowances (submission_deadline_at)
  WHERE workflow_status IN ('', 'borrador', 'enviado_por_completar');

COMMIT;
