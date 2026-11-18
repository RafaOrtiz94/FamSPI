-- 348 - Canjes de saldo entre lineas de un expediente de consumibles.
-- Un item que necesita mas unidades (receptor) se compensa cediendo saldo no usado de otros
-- items del mismo expediente. Valor = precio unitario de la linea. Lo cedido debe cubrir
-- al menos el 100 % del valor del receptor. Lo solicita comercial y lo aprueba jefe_operaciones;
-- al aprobar se ajusta max_units de las lineas (unica excepcion controlada a la inmutabilidad).

CREATE TABLE IF NOT EXISTS public.consumable_swaps (
  id SERIAL PRIMARY KEY,
  consumable_file_id UUID NOT NULL REFERENCES public.consumable_files(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  target_line_id BIGINT NOT NULL REFERENCES public.consumable_file_lines(id),
  target_units NUMERIC(14, 3) NOT NULL CHECK (target_units > 0),
  target_unit_price NUMERIC(14, 4) NOT NULL CHECK (target_unit_price > 0),
  target_value NUMERIC(14, 2) NOT NULL,
  given_value NUMERIC(14, 2) NOT NULL,
  reason TEXT,
  requested_by INTEGER REFERENCES public.users(id),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by INTEGER REFERENCES public.users(id),
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_consumable_swaps_file ON public.consumable_swaps (consumable_file_id, status);

CREATE TABLE IF NOT EXISTS public.consumable_swap_lines (
  id SERIAL PRIMARY KEY,
  swap_id INTEGER NOT NULL REFERENCES public.consumable_swaps(id) ON DELETE CASCADE,
  source_line_id BIGINT NOT NULL REFERENCES public.consumable_file_lines(id),
  units NUMERIC(14, 3) NOT NULL CHECK (units > 0),
  unit_price NUMERIC(14, 4) NOT NULL CHECK (unit_price > 0),
  value NUMERIC(14, 2) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_consumable_swap_lines_swap ON public.consumable_swap_lines (swap_id);
