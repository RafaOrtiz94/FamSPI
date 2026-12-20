-- Estado del job de avisos de consumibles: evita repetir el resumen diario, el informe mensual y la alerta de Silver caido.
CREATE TABLE IF NOT EXISTS public.consumable_notification_state (
  key        text PRIMARY KEY,
  value      text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
