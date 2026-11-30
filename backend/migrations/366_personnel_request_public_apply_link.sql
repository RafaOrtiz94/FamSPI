-- Migration 366: enlace publico de postulacion por vacante (reemplaza Google Forms).
-- Cada solicitud de personal tiene su token; el postulante entra directo al pipeline de esa vacante.
-- El enlace solo acepta postulaciones mientras la solicitud esta aprobada o en proceso.

ALTER TABLE personnel_requests
  ADD COLUMN IF NOT EXISTS public_apply_token TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_personnel_requests_public_apply_token
  ON personnel_requests (public_apply_token)
  WHERE public_apply_token IS NOT NULL;
