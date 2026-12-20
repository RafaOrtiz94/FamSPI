BEGIN;

ALTER TABLE public.collab_item_catalog
  DROP CONSTRAINT IF EXISTS collab_item_catalog_category_check;
ALTER TABLE public.collab_item_catalog
  ADD CONSTRAINT collab_item_catalog_category_check
  CHECK (category = ANY (ARRAY['ropa', 'epp', 'herramienta', 'logistica', 'suministros', 'poliza', 'tarjeta_corporativa']));

ALTER TABLE public.collab_delivery_sessions
  DROP CONSTRAINT IF EXISTS collab_delivery_sessions_category_check;
ALTER TABLE public.collab_delivery_sessions
  ADD CONSTRAINT collab_delivery_sessions_category_check
  CHECK (category = ANY (ARRAY['ropa', 'epp', 'herramienta', 'logistica', 'suministros', 'ti', 'poliza', 'tarjeta_corporativa']));

ALTER TABLE public.collab_delivery_actas
  DROP CONSTRAINT IF EXISTS collab_delivery_actas_category_check;
ALTER TABLE public.collab_delivery_actas
  ADD CONSTRAINT collab_delivery_actas_category_check
  CHECK (category = ANY (ARRAY['ropa', 'epp', 'herramienta', 'logistica', 'suministros', 'ti', 'poliza', 'tarjeta_corporativa']));

ALTER TABLE public.collab_acta_category_counters
  DROP CONSTRAINT IF EXISTS collab_acta_category_counters_category_check;
ALTER TABLE public.collab_acta_category_counters
  ADD CONSTRAINT collab_acta_category_counters_category_check
  CHECK (category = ANY (ARRAY['ropa', 'epp', 'herramienta', 'logistica', 'suministros', 'ti', 'poliza', 'tarjeta_corporativa']));

INSERT INTO public.collab_item_catalog
  (category, name, description, requires_serial, requires_condition, attribute_schema, active)
SELECT
  'tarjeta_corporativa',
  'Tarjeta corporativa',
  'Tarjeta corporativa para viáticos extraordinarios y emergentes.',
  false,
  false,
  '{"banco_emisor":"text","tipo_tarjeta":"text","cupo_aprobado":"text"}'::jsonb,
  true
WHERE NOT EXISTS (
  SELECT 1
  FROM public.collab_item_catalog
  WHERE category = 'tarjeta_corporativa'
    AND lower(name) = lower('Tarjeta corporativa')
);

COMMIT;
