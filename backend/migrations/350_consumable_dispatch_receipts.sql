-- 350 - Recepcion confirmada por el cliente de cada despacho (egreso) de consumibles.
-- El acta impresa lleva un QR con enlace publico (token) donde el cliente confirma la recepcion
-- o reporta una diferencia. Una sola respuesta por despacho (inmutable).
CREATE TABLE IF NOT EXISTS public.consumable_dispatch_receipts (
  id SERIAL PRIMARY KEY,
  dispatch_batch_id UUID NOT NULL UNIQUE,
  consumable_order_id BIGINT NOT NULL REFERENCES public.consumable_orders(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'received', 'discrepancy')),
  receiver_name TEXT NULL,
  receiver_id_doc TEXT NULL,
  notes TEXT NULL,
  responded_at TIMESTAMPTZ NULL,
  responded_ip TEXT NULL,
  reminded_at TIMESTAMPTZ NULL,
  created_by INTEGER NULL REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consumable_dispatch_receipts_status ON public.consumable_dispatch_receipts (status, created_at);
