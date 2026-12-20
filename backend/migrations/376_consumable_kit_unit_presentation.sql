-- Pedido por presentacion (kit / unidad / determinaciones) y kits abiertos en el egreso.
-- El saldo del expediente sigue en unidades base (requested_new_units); request_mode/request_qty
-- guardan lo que pidio el asesor tal cual (p. ej. 2 kits, 3 unidades).
ALTER TABLE public.consumable_order_lines
  ADD COLUMN IF NOT EXISTS request_mode TEXT,
  ADD COLUMN IF NOT EXISTS request_qty NUMERIC(18,3);

ALTER TABLE public.consumable_order_lines
  DROP CONSTRAINT IF EXISTS chk_consumable_order_lines_request_mode;
ALTER TABLE public.consumable_order_lines
  ADD CONSTRAINT chk_consumable_order_lines_request_mode
  CHECK (request_mode IS NULL OR request_mode IN ('kit', 'unit', 'det'));

-- Un kit abierto: salen unidades desde el codigo ERP del kit. El ERP debe convertir kit -> unidades;
-- mientras no llegue un CSV posterior, SPI cuenta las unidades sobrantes como sueltas.
CREATE TABLE IF NOT EXISTS public.consumable_kit_openings (
  id SERIAL PRIMARY KEY,
  dispatch_line_id BIGINT NOT NULL REFERENCES public.consumable_dispatch_lines(id) ON DELETE CASCADE,
  catalog_consumable_id INTEGER REFERENCES public.catalog_consumables(id) ON DELETE SET NULL,
  kit_product_code TEXT NOT NULL,
  unit_product_code TEXT,
  kits_opened INTEGER NOT NULL CHECK (kits_opened > 0),
  units_per_kit NUMERIC(18,3) NOT NULL CHECK (units_per_kit > 0),
  units_used NUMERIC(18,3) NOT NULL CHECK (units_used > 0),
  units_left NUMERIC(18,3) NOT NULL CHECK (units_left >= 0),
  opened_by INTEGER REFERENCES public.users(id),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consumable_kit_openings_catalog
  ON public.consumable_kit_openings(catalog_consumable_id, opened_at DESC);

-- Conversion kit -> unidades registrada en el egreso (backoffice la hace en el ERP antes del egreso).
-- Se guarda la foto del CSV vigente para verificar en la carga siguiente que el ERP la refleja.
ALTER TABLE public.consumable_kit_openings
  ADD COLUMN IF NOT EXISTS import_id INTEGER REFERENCES public.product_inventory_imports(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS kit_stock_before NUMERIC(18,3),
  ADD COLUMN IF NOT EXISTS unit_stock_before NUMERIC(18,3);
