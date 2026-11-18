-- Saneo de catalog_consumables.units_per_kit (consumibles v2). El campo estaba vacio en todo el catalogo
-- y DET/KIT salia en 1. Se completa desde dos fuentes reales:
--   * oferta del BC (pricing_payload, detPerKit) cruzada por codigo de proveedor;
--   * unidades por caja de las lineas de expedientes de consumibles (> 1).
-- Solo items sin valor y con UN unico valor entre fuentes; los que difieren quedan para revision manual.
-- Reversible: metadata.units_per_kit_backfill guarda origen y fecha.
WITH offer AS (
  SELECT DISTINCT lower(trim(r->>'code')) AS code, (r->>'detPerKit')::numeric AS v
    FROM public.bc_offer_versions o,
         jsonb_each(o.pricing_payload->'sections') s(k, arr),
         jsonb_array_elements(CASE WHEN jsonb_typeof(arr) = 'array' THEN arr ELSE '[]'::jsonb END) r
   WHERE o.status <> 'rejected'
     AND COALESCE(r->>'code', '') <> ''
     AND (r->>'detPerKit') ~ '^[0-9]+(\.[0-9]+)?$'
     AND (r->>'detPerKit')::numeric > 0
), cand AS (
  SELECT cc.id, 'bc_offer' AS src, o.v
    FROM public.catalog_consumables cc JOIN offer o ON o.code = lower(trim(cc.supplier_code))
  UNION ALL
  SELECT DISTINCT l.catalog_consumable_id, 'consumable_file', l.units_per_box
    FROM public.consumable_file_lines l
   WHERE l.catalog_consumable_id IS NOT NULL AND l.units_per_box > 1
), single AS (
  SELECT id, MIN(v) AS v, array_agg(DISTINCT src) AS sources
    FROM cand GROUP BY id HAVING COUNT(DISTINCT v) = 1
)
UPDATE public.catalog_consumables cc
   SET units_per_kit = s.v,
       metadata = COALESCE(cc.metadata, '{}'::jsonb) || jsonb_build_object(
         'units_per_kit_backfill', jsonb_build_object('sources', to_jsonb(s.sources), 'migration', '351', 'at', NOW())),
       updated_at = NOW()
  FROM single s
 WHERE cc.id = s.id AND COALESCE(cc.units_per_kit, 0) <= 0;

-- Revertir:
-- UPDATE public.catalog_consumables SET units_per_kit = NULL, metadata = metadata - 'units_per_kit_backfill'
--  WHERE metadata->'units_per_kit_backfill'->>'migration' = '351';
