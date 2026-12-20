-- Inventario de producto: mitigaciones.
-- 1) Enlace manual codigo ERP -> catalogo. Tiene prioridad sobre el automatico por supplier_code
--    (solo ~40 % de codigos ERP coinciden y hay enlaces automaticos dudosos).
CREATE TABLE IF NOT EXISTS public.product_inventory_links (
  product_code TEXT PRIMARY KEY,
  catalog_consumable_id INTEGER NOT NULL REFERENCES public.catalog_consumables(id) ON DELETE CASCADE,
  updated_by INTEGER NOT NULL REFERENCES public.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2) Grupos del ERP que no generan alertas (alquileres de equipos y servicios siempre estan en 0).
CREATE TABLE IF NOT EXISTS public.product_inventory_excluded_groups (
  group_name TEXT PRIMARY KEY,
  updated_by INTEGER NULL REFERENCES public.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3) Exclusion por producto para items mal clasificados en el ERP (p. ej. un alquiler en grupo QUIMICA).
--    min_stock pasa a opcional: una fila puede existir solo para ignorar alertas.
ALTER TABLE public.product_inventory_settings ALTER COLUMN min_stock DROP NOT NULL;
ALTER TABLE public.product_inventory_settings ADD COLUMN IF NOT EXISTS ignore_alerts BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO public.product_inventory_excluded_groups (group_name)
VALUES ('ALEQRE'), ('ALQELECT'), ('ALQEMAT'), ('ALQGSS'), ('ALQINM'), ('ALQQUI'), ('VARS'),
       ('SERVICIOS LOGISTICA'), ('SERVICIOS VARIOS')
ON CONFLICT (group_name) DO NOTHING;
