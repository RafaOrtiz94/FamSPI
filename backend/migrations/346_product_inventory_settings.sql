-- Inventario de producto, fase 3: existencia minima por producto (se configura en SPI, el ERP no la trae).
CREATE TABLE IF NOT EXISTS public.product_inventory_settings (
  product_code TEXT PRIMARY KEY,
  min_stock NUMERIC(14,2) NOT NULL CHECK (min_stock >= 0),
  updated_by INTEGER NOT NULL REFERENCES public.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
