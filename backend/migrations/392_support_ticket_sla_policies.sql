-- SLA de tickets TI directo a resolucion, por tipo x prioridad, editable por jefe_ti.
-- Es el plazo inicial: TI puede fijar una fecha comprometida por ticket (alcance real) desde el workspace.
-- + registro de alertas push enviadas a jefe_ti.

CREATE TABLE IF NOT EXISTS public.support_ticket_sla_policies (
  ticket_type VARCHAR(30) NOT NULL CHECK (ticket_type IN ('fallo', 'problema', 'requerimiento', 'implementacion')),
  priority VARCHAR(10) NOT NULL CHECK (priority IN ('baja', 'media', 'alta', 'critica')),
  resolution_hours NUMERIC(7,2) NOT NULL CHECK (resolution_hours > 0),
  updated_by INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (ticket_type, priority)
);

-- Horas reloj. fallo = lo que estaba fijo en el codigo (8/24/72/120).
INSERT INTO public.support_ticket_sla_policies (ticket_type, priority, resolution_hours) VALUES
  ('fallo', 'critica', 8), ('fallo', 'alta', 24), ('fallo', 'media', 72), ('fallo', 'baja', 120),
  ('problema', 'critica', 24), ('problema', 'alta', 72), ('problema', 'media', 168), ('problema', 'baja', 336),
  ('requerimiento', 'critica', 24), ('requerimiento', 'alta', 72), ('requerimiento', 'media', 120), ('requerimiento', 'baja', 240),
  ('implementacion', 'critica', 72), ('implementacion', 'alta', 168), ('implementacion', 'media', 360), ('implementacion', 'baja', 720)
ON CONFLICT (ticket_type, priority) DO NOTHING;

-- Una fila por aviso enviado: ticket + objetivo + nivel (por_vencer/vencido/muy_alto).
-- Al cambiar la fecha comprometida se borran las del ticket para volver a avisar sobre la nueva fecha.
CREATE TABLE IF NOT EXISTS public.support_ticket_sla_alerts (
  ticket_id BIGINT NOT NULL,
  target VARCHAR(12) NOT NULL CHECK (target IN ('response', 'resolution')),
  level VARCHAR(12) NOT NULL CHECK (level IN ('por_vencer', 'vencido', 'muy_alto')),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (ticket_id, target, level)
);
