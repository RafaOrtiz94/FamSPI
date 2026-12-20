-- Control de consumibles, fase 4.
-- unit_price: precio congelado al momento del despacho (el valor historico no cambia si luego
-- se actualiza el precio de la linea). exhausted_notified_at: aviso "SIN RESTANTE" una sola vez.
ALTER TABLE public.consumable_dispatch_lines
  ADD COLUMN IF NOT EXISTS unit_price NUMERIC(14,4) NULL;

ALTER TABLE public.consumable_file_lines
  ADD COLUMN IF NOT EXISTS exhausted_notified_at TIMESTAMPTZ NULL;

-- Despachos previos sin precio: se valoran con el precio vigente de la linea, si existe.
UPDATE public.consumable_dispatch_lines dl
   SET unit_price = l.unit_price
  FROM public.consumable_order_lines ol
  JOIN public.consumable_file_lines l ON l.id = ol.consumable_file_line_id
 WHERE ol.id = dl.consumable_order_line_id
   AND dl.unit_price IS NULL
   AND l.unit_price IS NOT NULL;
