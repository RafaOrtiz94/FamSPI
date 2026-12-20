-- ADR-005 fase 2: vinculacion de egresos de Silver con pedidos.
-- Equivalencia kit -> unidades sueltas aprendida de las transformaciones de Silver (SA 002 kit -> EN <kit>-FAM*).
CREATE TABLE IF NOT EXISTS public.erp_unit_ratios (
  product_code  text PRIMARY KEY,        -- 8057443190-FAM, 11731416190-FAM1
  kit_code      text NOT NULL,           -- 8057443190
  loose_per_kit numeric(18,3) NOT NULL,  -- unidades sueltas de ESTE codigo por kit (Silver)
  kit_loose_total numeric(18,3) NOT NULL,-- sueltas de todos los codigos -FAM* del kit por kit (FAM1 + FAM2 ...)
  transformations integer NOT NULL DEFAULT 0,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.erp_dispatch_docs ADD COLUMN IF NOT EXISTS match_candidates jsonb NOT NULL DEFAULT '[]'::jsonb;
-- Desvinculado a mano: no se vuelve a vincular solo.
ALTER TABLE public.erp_dispatch_docs ADD COLUMN IF NOT EXISTS auto_blocked boolean NOT NULL DEFAULT false;
