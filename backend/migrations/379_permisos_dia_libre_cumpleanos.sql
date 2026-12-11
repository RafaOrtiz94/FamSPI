-- Día libre por cumpleaños pasa a Permisos y Vacaciones.
-- La tabla ya podía existir (antes se creaba en tiempo de ejecución desde Asistencia): todo es idempotente.
CREATE TABLE IF NOT EXISTS attendance_birthday_day_off_benefits (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_email TEXT NOT NULL,
  user_fullname TEXT,
  birth_date DATE NOT NULL,
  cycle_start DATE NOT NULL,
  cycle_end DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'qr_generated',
  qr_token TEXT NOT NULL,
  qr_generated_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  qr_generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  coordination_evidence_drive_urls TEXT[] NOT NULL DEFAULT '{}',
  coordination_evidence_drive_ids TEXT[] NOT NULL DEFAULT '{}',
  coordination_uploaded_at TIMESTAMPTZ,
  redeem_date DATE,
  redeemed_at TIMESTAMPTZ,
  redeemed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  calendar_event_id TEXT,
  calendar_event_calendar_id TEXT,
  general_notification_sent_at TIMESTAMPTZ,
  attendance_regularized_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT attendance_birthday_day_off_benefits_status_ck CHECK (
    status IN ('qr_generated', 'evidence_uploaded', 'redeemed', 'expired', 'cancelled')
  ),
  CONSTRAINT attendance_birthday_day_off_benefits_cycle_uniq UNIQUE (user_id, cycle_start),
  CONSTRAINT attendance_birthday_day_off_benefits_token_uniq UNIQUE (qr_token)
);

-- Permiso aprobado que genera el canje (Asistencia y reportes lo leen como cualquier permiso).
ALTER TABLE attendance_birthday_day_off_benefits ADD COLUMN IF NOT EXISTS solicitud_id INTEGER;

-- Nuevo tipo_permiso 'cumpleanos' (idempotente; conserva 'compensatorio' de la 374).
ALTER TABLE public.permisos_vacaciones DROP CONSTRAINT IF EXISTS permisos_vacaciones_check;
ALTER TABLE public.permisos_vacaciones ADD CONSTRAINT permisos_vacaciones_check
  CHECK ((tipo_solicitud = 'permiso' AND tipo_permiso IN ('estudios','personal','salud','calamidad','compensatorio','cumpleanos')) OR tipo_solicitud = 'vacaciones');
