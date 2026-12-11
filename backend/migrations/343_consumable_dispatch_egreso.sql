-- Control de consumibles: cada despacho registra fecha real de envio y numero de egreso
-- (reemplaza la nota "Fecha envio / Nro Egreso" del Apps Script). dispatch_batch_id agrupa
-- las lineas de un mismo despacho para mostrar el historial.
ALTER TABLE public.consumable_dispatch_lines
  ADD COLUMN IF NOT EXISTS dispatch_date DATE NULL,
  ADD COLUMN IF NOT EXISTS egreso_number TEXT NULL,
  ADD COLUMN IF NOT EXISTS dispatch_batch_id UUID NULL;

CREATE INDEX IF NOT EXISTS idx_consumable_dispatch_lines_egreso
  ON public.consumable_dispatch_lines (egreso_number);

CREATE INDEX IF NOT EXISTS idx_consumable_dispatch_lines_batch
  ON public.consumable_dispatch_lines (dispatch_batch_id);

-- Correccion de datos: pedidos cuyo pendiente ya se traslado completo a otro pedido seguian
-- en 'partially_dispatched' y podian despacharse dos veces. Se cierran.
UPDATE public.consumable_orders o
   SET status = 'dispatched',
       updated_at = NOW()
 WHERE o.status = 'partially_dispatched'
   AND EXISTS (
     SELECT 1 FROM public.consumable_dispatch_lines dl
      WHERE dl.consumable_order_id = o.id AND dl.carried_forward_order_id IS NOT NULL
   )
   AND NOT EXISTS (
     SELECT 1 FROM public.consumable_dispatch_lines dl
      WHERE dl.consumable_order_id = o.id
        AND dl.pending_units > 0
        AND dl.carried_forward_order_id IS NULL
   );
