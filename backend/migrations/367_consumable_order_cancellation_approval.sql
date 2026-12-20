-- Control de Consumibles: el asesor solicita la cancelacion; jefe_operaciones la aprueba o rechaza.
-- El pedido conserva su estado operativo mientras la solicitud esta pendiente.

ALTER TABLE public.consumable_orders
  ADD COLUMN IF NOT EXISTS cancellation_status TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS cancellation_requested_by INTEGER NULL REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS cancellation_requested_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS cancellation_reviewed_by INTEGER NULL REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS cancellation_reviewed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancellation_review_notes TEXT NULL;

ALTER TABLE public.consumable_orders
  DROP CONSTRAINT IF EXISTS consumable_orders_cancellation_status_check;

ALTER TABLE public.consumable_orders
  ADD CONSTRAINT consumable_orders_cancellation_status_check
  CHECK (cancellation_status IN ('none', 'pending', 'approved', 'rejected'));

CREATE INDEX IF NOT EXISTS idx_consumable_orders_cancellation_pending
  ON public.consumable_orders (updated_at DESC)
  WHERE cancellation_status = 'pending';
