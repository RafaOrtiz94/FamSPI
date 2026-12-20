ALTER TABLE public.consumable_dispatch_lines
  ADD COLUMN IF NOT EXISTS erp_product_code TEXT,
  ADD COLUMN IF NOT EXISTS dispatch_mode TEXT;

ALTER TABLE public.consumable_dispatch_lines
  DROP CONSTRAINT IF EXISTS chk_consumable_dispatch_lines_mode;
ALTER TABLE public.consumable_dispatch_lines
  ADD CONSTRAINT chk_consumable_dispatch_lines_mode
  CHECK (dispatch_mode IS NULL OR dispatch_mode IN ('kit', 'unit'));
ALTER TABLE public.consumable_dispatch_lines
  DROP CONSTRAINT IF EXISTS chk_consumable_dispatch_lines_mode;
ALTER TABLE 
