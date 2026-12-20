-- Feriados trabajados que se compensan con un día libre.
-- Estado derivado: un crédito 'verificado' con solicitud_id vigente = reservado/usado
-- (según status de la solicitud); si la solicitud se rechaza/cancela queda libre otra vez.
CREATE TABLE IF NOT EXISTS public.permisos_dias_compensatorios (
  id SERIAL PRIMARY KEY,
  user_id INTEGER,
  user_email TEXT NOT NULL,
  user_fullname TEXT,
  fecha_feriado DATE NOT NULL,
  nombre_feriado TEXT,
  observacion TEXT,
  estado TEXT NOT NULL DEFAULT 'registrado' CHECK (estado IN ('registrado','verificado','rechazado')),
  verificado_por TEXT,
  verificado_at TIMESTAMPTZ,
  motivo_rechazo TEXT,
  solicitud_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Un feriado trabajado por persona (salvo que TH lo haya rechazado y lo vuelvan a registrar).
CREATE UNIQUE INDEX IF NOT EXISTS uq_dias_comp_user_feriado
  ON public.permisos_dias_compensatorios (user_email, fecha_feriado)
  WHERE estado <> 'rechazado';
CREATE UNIQUE INDEX IF NOT EXISTS uq_dias_comp_solicitud
  ON public.permisos_dias_compensatorios (solicitud_id) WHERE solicitud_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_dias_comp_estado ON public.permisos_dias_compensatorios (estado);

-- Origen de la verificación: 'asistencia' (jornada 100 % comprobada, automática) o 'talento_humano' (manual).
ALTER TABLE public.permisos_dias_compensatorios ADD COLUMN IF NOT EXISTS verificacion_origen TEXT;
ALTER TABLE public.permisos_dias_compensatorios ADD COLUMN IF NOT EXISTS asistencia_resumen TEXT;
ALTER TABLE public.permisos_vacaciones ADD COLUMN IF NOT EXISTS compensatorio_id INTEGER;
-- Nuevo tipo_permiso 'compensatorio': se reemplaza el CHECK que limitaba los tipos (idempotente).
ALTER TABLE public.permisos_vacaciones DROP CONSTRAINT IF EXISTS permisos_vacaciones_check;
ALTER TABLE public.permisos_vacaciones ADD CONSTRAINT permisos_vacaciones_check
  CHECK ((tipo_solicitud = 'permiso' AND tipo_permiso IN ('estudios','personal','salud','calamidad','compensatorio')) OR tipo_solicitud = 'vacaciones');
