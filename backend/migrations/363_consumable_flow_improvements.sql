-- 363 - Mejoras de flujo del Control de Consumibles (revision 2026-11-25). Idempotente.
-- 1. Facturacion por egreso: backoffice_comercial factura lo despachado y registra el N de factura.
-- 2. Diferencias de recepcion: cantidades recibidas por item + resolucion (reponer / cerrar con motivo).
--    Reponer crea un pendiente que se arrastra al siguiente pedido sin consumir el maximo del contrato.
-- 3. Trazabilidad: quien registro el expediente, motivo de la revision de excedentes, historial de precios.

CREATE TABLE IF NOT EXISTS public.consumable_dispatch_invoices (
  dispatch_batch_id UUID PRIMARY KEY,
  consumable_order_id BIGINT NOT NULL REFERENCES public.consumable_orders(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  invoice_date DATE NOT NULL,
  notes TEXT NULL,
  invoiced_by INTEGER NULL REFERENCES public.users(id),
  invoiced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_consumable_dispatch_invoices_order ON public.consumable_dispatch_invoices (consumable_order_id);

ALTER TABLE public.consumable_dispatch_receipts
  ADD COLUMN IF NOT EXISTS received_lines JSONB NULL,
  ADD COLUMN IF NOT EXISTS resolution TEXT NULL,
  ADD COLUMN IF NOT EXISTS resolution_notes TEXT NULL,
  ADD COLUMN IF NOT EXISTS resolved_by INTEGER NULL REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'consumable_dispatch_receipts_resolution_chk') THEN
    ALTER TABLE public.consumable_dispatch_receipts
      ADD CONSTRAINT consumable_dispatch_receipts_resolution_chk CHECK (resolution IS NULL OR resolution IN ('replenish', 'closed'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.consumable_replenishments (
  id SERIAL PRIMARY KEY,
  consumable_file_line_id BIGINT NOT NULL REFERENCES public.consumable_file_lines(id) ON DELETE CASCADE,
  receipt_id INTEGER NULL REFERENCES public.consumable_dispatch_receipts(id) ON DELETE SET NULL,
  units NUMERIC(14, 3) NOT NULL CHECK (units > 0),
  carried_forward_order_id BIGINT NULL REFERENCES public.consumable_orders(id) ON DELETE SET NULL,
  created_by INTEGER NULL REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_consumable_replenishments_open
  ON public.consumable_replenishments (consumable_file_line_id) WHERE carried_forward_order_id IS NULL;

ALTER TABLE public.consumable_files ADD COLUMN IF NOT EXISTS registered_by INTEGER NULL REFERENCES public.users(id);
ALTER TABLE public.consumable_orders
  ADD COLUMN IF NOT EXISTS extra_review_notes TEXT NULL,
  ADD COLUMN IF NOT EXISTS extra_reviewed_by INTEGER NULL REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS extra_reviewed_at TIMESTAMPTZ NULL;

CREATE TABLE IF NOT EXISTS public.consumable_line_price_changes (
  id SERIAL PRIMARY KEY,
  consumable_file_line_id BIGINT NOT NULL REFERENCES public.consumable_file_lines(id) ON DELETE CASCADE,
  old_price NUMERIC(14, 4) NULL,
  new_price NUMERIC(14, 4) NULL,
  changed_by INTEGER NULL REFERENCES public.users(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_consumable_line_price_changes_line ON public.consumable_line_price_changes (consumable_file_line_id, changed_at);
