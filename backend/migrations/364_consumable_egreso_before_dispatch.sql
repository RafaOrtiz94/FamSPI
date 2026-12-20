-- Control de consumibles: backoffice_comercial registra el egreso (con factura) y jefe_logistica lo despacha.
-- Un egreso sin fila aqui es anterior al cambio y se considera despachado. Idempotente.
CREATE TABLE IF NOT EXISTS public.consumable_dispatch_shipments (
  dispatch_batch_id UUID PRIMARY KEY,
  consumable_order_id BIGINT NOT NULL REFERENCES public.consumable_orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'shipped', 'returned')),
  egreso_number TEXT,
  inventory_import_id BIGINT,
  egreso_by INTEGER REFERENCES public.users(id),
  egreso_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  shipped_by INTEGER REFERENCES public.users(id),
  shipped_at TIMESTAMPTZ,
  ship_date DATE,
  ship_notes TEXT,
  returned_by INTEGER REFERENCES public.users(id),
  returned_at TIMESTAMPTZ,
  return_reason TEXT,
  returned_lines JSONB
);

CREATE INDEX IF NOT EXISTS idx_consumable_dispatch_shipments_pending
  ON public.consumable_dispatch_shipments (status) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_consumable_dispatch_shipments_order
  ON public.consumable_dispatch_shipments (consumable_order_id);
