-- Migration 342: validacion humana de los precios sugeridos por el motor (por producto).
-- Mismo patron que bc_consumable_rule_validations, pero SOLO INSERT: cada decision deja
-- una fila (historico); la vigente es la mas reciente por (business_case_id, product_code).
-- Aditiva y reejecutable.

CREATE TABLE IF NOT EXISTS public.bc_price_validations (
  id                    BIGSERIAL PRIMARY KEY,
  business_case_id      UUID        NOT NULL REFERENCES public.equipment_purchase_requests(id) ON DELETE CASCADE,
  equipment_id          INTEGER,
  product_code          TEXT        NOT NULL,
  product_name          TEXT,
  tests_per_kit         NUMERIC(14,4),
  suggested_kit_price   NUMERIC(14,4),
  validated_kit_price   NUMERIC(14,4) NOT NULL CHECK (validated_kit_price >= 0),
  reference_kit_price   NUMERIC(14,4),
  reference_source      TEXT,
  engine_version        TEXT,
  reason                TEXT,
  created_by            TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS bc_price_validations_bc_code_idx
  ON public.bc_price_validations (business_case_id, product_code, created_at DESC);

COMMENT ON TABLE public.bc_price_validations IS 'Precio por kit sugerido por el motor y decision humana (aceptar / cambiar con motivo). Historico append-only.';
COMMENT ON COLUMN public.bc_price_validations.reference_source IS 'Oferta usada como comparacion: offer_accepted:vN o offer_sent:vN (borradores nunca)';
