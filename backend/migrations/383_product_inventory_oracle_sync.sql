-- Inventario de producto en vivo desde Oracle Silver (ADR-004, docs/integraciones/silver).
-- Un agente en la LAN envia la foto de existencias cada pocos minutos a /internal/erp/v1/product-inventory/snapshot.
-- uploaded_at de una carga 'oracle_sync' = ultima vez que Silver confirmo esa foto (se actualiza si no cambio).

ALTER TABLE public.product_inventory_imports
  ALTER COLUMN uploaded_by DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'csv',
  ADD COLUMN IF NOT EXISTS content_hash TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_inventory_imports_source_check') THEN
    ALTER TABLE public.product_inventory_imports
      ADD CONSTRAINT product_inventory_imports_source_check CHECK (source IN ('csv', 'oracle_sync'));
  END IF;
END $$;

-- Ultimo intento del agente (una sola fila): sirve para avisar si Silver dejo de sincronizar o si se rechazo una foto.
CREATE TABLE IF NOT EXISTS public.product_inventory_sync_state (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_attempt_at TIMESTAMPTZ NOT NULL,
  last_result TEXT NOT NULL CHECK (last_result IN ('applied', 'unchanged', 'rejected')),
  last_message TEXT,
  warnings JSONB,
  extracted_at TIMESTAMPTZ,
  row_count INTEGER,
  agent TEXT
);
