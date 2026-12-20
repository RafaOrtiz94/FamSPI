-- Estado de stock de cada pedido abierto frente al inventario vigente de Silver (se recalcula en cada sincronizacion).
-- complete: la bodega cubre todo lo pendiente; partial: parte; none: nada; unknown: lineas sin enlace al catalogo.
ALTER TABLE public.consumable_orders ADD COLUMN IF NOT EXISTS stock_status text
  CHECK (stock_status IS NULL OR stock_status IN ('complete', 'partial', 'none', 'unknown'));
ALTER TABLE public.consumable_orders ADD COLUMN IF NOT EXISTS stock_checked_at timestamptz;
ALTER TABLE public.consumable_orders ADD COLUMN IF NOT EXISTS stock_ready_notified_at timestamptz;
