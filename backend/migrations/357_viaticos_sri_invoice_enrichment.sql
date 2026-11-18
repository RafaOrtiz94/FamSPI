-- Enriquecimiento de facturas recibidas mediante el XML autorizado del SRI.
-- Idempotente: puede ejecutarse tanto en ambientes nuevos como existentes.

ALTER TABLE travel_allowance_invoices
  ADD COLUMN IF NOT EXISTS sri_enrichment_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS sri_enrichment_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sri_enrichment_next_retry_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sri_enrichment_last_error TEXT,
  ADD COLUMN IF NOT EXISTS sri_enriched_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS xml_source TEXT;

CREATE TABLE IF NOT EXISTS travel_allowance_invoice_lines (
  id BIGSERIAL PRIMARY KEY,
  invoice_id BIGINT NOT NULL REFERENCES travel_allowance_invoices(id) ON DELETE CASCADE,
  line_number INTEGER NOT NULL,
  main_code TEXT,
  auxiliary_code TEXT,
  description TEXT NOT NULL,
  quantity NUMERIC(18,6),
  unit_price NUMERIC(18,6),
  discount NUMERIC(18,6),
  subtotal NUMERIC(18,6),
  tax_code TEXT,
  tax_percentage_code TEXT,
  tax_rate NUMERIC(10,4),
  tax_base NUMERIC(18,6),
  tax_amount NUMERIC(18,6),
  suggested_category TEXT,
  category_confidence NUMERIC(5,4),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (invoice_id, line_number)
);

CREATE INDEX IF NOT EXISTS idx_travel_allowance_invoice_lines_invoice
  ON travel_allowance_invoice_lines (invoice_id, line_number);

CREATE INDEX IF NOT EXISTS idx_travel_allowance_invoices_sri_enrichment
  ON travel_allowance_invoices (sri_enrichment_status, sri_enrichment_next_retry_at)
  WHERE access_key IS NOT NULL;
