-- Toma física de inventario (conteo) para el área Finance & Business Operations.
-- Quién cuenta y quién revisa sale del organigrama (org_position_holders), no de esta tabla.
-- El stock de sistema es la foto vigente de product_inventory_lots (Silver en vivo / CSV).
BEGIN;

CREATE TABLE IF NOT EXISTS public.product_inventory_counts (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opened_by INTEGER NOT NULL REFERENCES public.users(id),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_by INTEGER NULL REFERENCES public.users(id),
  closed_at TIMESTAMPTZ NULL
);

-- Una sola toma abierta a la vez.
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_inventory_counts_open
  ON public.product_inventory_counts (status) WHERE status = 'open';

-- Una fila por lote/ubicación contada. Un producto puede tener varias filas (varios lotes o lugares).
CREATE TABLE IF NOT EXISTS public.product_inventory_count_lines (
  id BIGSERIAL PRIMARY KEY,
  count_id INTEGER NOT NULL REFERENCES public.product_inventory_counts(id) ON DELETE CASCADE,
  product_code TEXT NOT NULL,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  lot TEXT NULL,
  coordinate TEXT NULL,
  location TEXT NOT NULL CHECK (location IN ('ambiente', 'cuarto_frio')),
  counted_by INTEGER NOT NULL REFERENCES public.users(id),
  counted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by INTEGER NULL REFERENCES public.users(id),
  updated_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_product_inventory_count_lines_count
  ON public.product_inventory_count_lines (count_id, product_code);

COMMIT;
