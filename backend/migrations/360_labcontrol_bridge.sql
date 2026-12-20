-- 360 · Bridge FAM LabControl (ADR-002, Fases 1 y 2)
-- Habilita por cliente el acceso de LabControl y crea la tabla de idempotencia del bridge.
-- El cliente real del SPI es public.client_requests (status = 'approved'); public.clients es legacy y está vacía.
-- Idempotente. Aplicar en Neon ANTES de desplegar el backend que monta /internal/labcontrol/v1.

ALTER TABLE public.client_requests
  ADD COLUMN IF NOT EXISTS labcontrol_enabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.labcontrol_bridge_requests (
  idempotency_key TEXT PRIMARY KEY,
  method          TEXT NOT NULL,
  path            TEXT NOT NULL,
  status          INTEGER NOT NULL,
  response        JSONB NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalog_consumables_updated_at ON public.catalog_consumables (updated_at);
