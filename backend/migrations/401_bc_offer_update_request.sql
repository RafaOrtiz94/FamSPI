-- Oferta de BC privado caducada (30 dias): el comercial solicita actualizacion.
-- businessCaseOffer.service.js (ensureOfferTable) tambien lo aplica en runtime.
ALTER TABLE public.bc_offer_versions
  ADD COLUMN IF NOT EXISTS update_requested_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS update_requested_by integer NULL;
