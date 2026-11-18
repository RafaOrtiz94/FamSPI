-- Inventario de producto (consumibles/reactivos) cargado desde el CSV del ERP.
-- El ERP es la fuente de verdad: cada carga es una foto completa; la vigente es is_current = TRUE.
-- Distinto del modulo inventario (equipos con serial).
CREATE TABLE IF NOT EXISTS public.product_inventory_imports (
  id SERIAL PRIMARY KEY,
  file_name TEXT NULL,
  uploaded_by INTEGER NOT NULL REFERENCES public.users(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  row_count INTEGER NOT NULL DEFAULT 0,
  product_count INTEGER NOT NULL DEFAULT 0,
  is_current BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_inventory_imports_current
  ON public.product_inventory_imports (is_current) WHERE is_current;

-- Una fila por lote. product_stock = existencia total del producto (repetida en cada lote, como la entrega el ERP).
CREATE TABLE IF NOT EXISTS public.product_inventory_lots (
  id BIGSERIAL PRIMARY KEY,
  import_id INTEGER NOT NULL REFERENCES public.product_inventory_imports(id) ON DELETE CASCADE,
  product_code TEXT NOT NULL,
  product_name TEXT NOT NULL,
  class_code TEXT NULL,
  group_name TEXT NULL,
  warehouse TEXT NULL,
  sanitary_registration TEXT NULL,
  product_stock NUMERIC(14,2) NOT NULL DEFAULT 0,
  lot_stock NUMERIC(14,2) NOT NULL DEFAULT 0,
  unit TEXT NULL,
  section TEXT NULL,
  lot TEXT NULL,
  manufactured_at DATE NULL,
  expires_at DATE NULL,
  stand TEXT NULL,
  catalog_consumable_id INTEGER NULL REFERENCES public.catalog_consumables(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_product_inventory_lots_import ON public.product_inventory_lots (import_id);
CREATE INDEX IF NOT EXISTS idx_product_inventory_lots_code ON public.product_inventory_lots (product_code);
CREATE INDEX IF NOT EXISTS idx_product_inventory_lots_catalog ON public.product_inventory_lots (catalog_consumable_id);
