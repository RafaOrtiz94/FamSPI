-- requests.status: permitir 'completado'.
-- markRequestCompleted() (requests.service.js) marca 'completado' cuando una F.ST-20 queda conforme, pero
-- chk_requests_status solo aceptaba pendiente/en_revision/aprobado/rechazado/cancelado: registrar una inspección
-- independiente conforme fallaba (500) después de subir el F.ST-07, y en Business Case el error se ignoraba
-- dejando la solicitud en 'aprobado'. Verificado en Neon el 23/11/2026.
BEGIN;

ALTER TABLE public.requests DROP CONSTRAINT IF EXISTS chk_requests_status;
ALTER TABLE public.requests
  ADD CONSTRAINT chk_requests_status
  CHECK (status = ANY (ARRAY['pendiente', 'en_revision', 'aprobado', 'rechazado', 'cancelado', 'completado']));

COMMIT;
