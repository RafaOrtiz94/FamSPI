-- Versionamiento de producto (docs/plans/versionamiento_producto.md)
-- Una version = fila nueva de catalog_consumables con su codigo y DET/KIT, enlazada a la raiz de la familia.
ALTER TABLE public.catalog_consumables
  ADD COLUMN IF NOT EXISTS product_root_id integer REFERENCES public.catalog_consumables(id);
CREATE INDEX IF NOT EXISTS idx_catalog_consumables_product_root ON public.catalog_consumables(product_root_id);

-- Que version salio en cada despacho y con que DET/KIT. sent_units sigue en determinaciones.
ALTER TABLE public.consumable_dispatch_lines
  ADD COLUMN IF NOT EXISTS catalog_consumable_id integer REFERENCES public.catalog_consumables(id),
  ADD COLUMN IF NOT EXISTS units_per_box numeric,
  ADD COLUMN IF NOT EXISTS packages numeric;

-- Familia y factor de conversion para inventario/planificacion: factor = DET/KIT del item / DET/KIT de la
-- version vigente mas reciente. Items sin versiones (familia de 1) -> factor 1: no cambia nada.
CREATE OR REPLACE VIEW public.catalog_consumable_family AS
SELECT c.id AS catalog_id,
       COALESCE(c.product_root_id, c.id) AS root_id,
       CASE WHEN fam.members > 1 AND c.units_per_kit > 0 AND cur.units_per_kit > 0
            THEN c.units_per_kit::numeric / cur.units_per_kit ELSE 1 END AS factor
  FROM public.catalog_consumables c
  CROSS JOIN LATERAL (SELECT COUNT(*) AS members FROM public.catalog_consumables m
                       WHERE COALESCE(m.product_root_id, m.id) = COALESCE(c.product_root_id, c.id)) fam
  LEFT JOIN LATERAL (SELECT v.units_per_kit FROM public.catalog_consumables v
                      WHERE COALESCE(v.product_root_id, v.id) = COALESCE(c.product_root_id, c.id)
                        AND (v.valid_to IS NULL OR v.valid_to > CURRENT_DATE)
                      ORDER BY v.valid_from DESC NULLS LAST, v.id DESC LIMIT 1) cur ON TRUE;
