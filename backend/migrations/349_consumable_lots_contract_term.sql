-- 349 - Fase 1 v2 de control de consumibles.
-- Lote y vencimiento por linea de despacho (trazabilidad lote -> cliente/egreso; sugerencia FEFO
-- desde el inventario del ERP en la UI) y plazo del contrato del expediente (proyeccion de consumo).
ALTER TABLE public.consumable_dispatch_lines
  ADD COLUMN IF NOT EXISTS lot TEXT NULL,
  ADD COLUMN IF NOT EXISTS lot_expires_at DATE NULL;

CREATE INDEX IF NOT EXISTS idx_consumable_dispatch_lines_lot
  ON public.consumable_dispatch_lines (UPPER(lot)) WHERE lot IS NOT NULL;

ALTER TABLE public.consumable_files
  ADD COLUMN IF NOT EXISTS contract_start DATE NULL,
  ADD COLUMN IF NOT EXISTS contract_end DATE NULL;

ALTER TABLE public.consumable_files DROP CONSTRAINT IF EXISTS consumable_files_contract_term_check;
ALTER TABLE public.consumable_files
  ADD CONSTRAINT consumable_files_contract_term_check
  CHECK (contract_start IS NULL OR contract_end IS NULL OR contract_end >= contract_start);
