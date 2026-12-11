-- Equivalencias revisadas entre un codigo ERP y una presentacion del catalogo.
-- No se infieren por sufijos: cada fila la aprueba Logistica u Operaciones.
CREATE TABLE IF NOT EXISTS public.product_inventory_presentations (
  product_code TEXT PRIMARY KEY,
  catalog_consumable_id INTEGER NOT NULL REFERENCES public.catalog_consumables(id) ON DELETE RESTRICT,
  base_units_per_erp_unit NUMERIC(18,3) NOT NULL CHECK (base_units_per_erp_unit > 0),
  presentation_kind TEXT NOT NULL CHECK (presentation_kind IN ('kit', 'unit', 'determination', 'other')),
  notes TEXT,
  reviewed_by INTEGER NOT NULL REFERENCES public.users(id),
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_inventory_presentations_catalog
  ON public.product_inventory_presentations(catalog_consumable_id);
