-- 359: Consumo de combustible por salida (vehiculo personal), precio del galon por tipo y topes de gasto.
-- - Asistencia guarda el consumo promedio (L/100 km) y el tipo de combustible de la salida (opcional por ahora).
-- - Con consumo, la salida deja de pagarse por km: la factura de combustible se reembolsa hasta
--   km x L/100km / 100 / 3.785411784 x precio del galon vigente (travel_allowance_fuel_prices).
-- - Alimentacion: tope diario por colaborador (VIATICOS_FOOD_DAILY_LIMIT, $20). El excedente se muestra y no se paga.
-- reimbursable_amount NULL = se reconoce el total del documento.

ALTER TABLE attendance_exceptions
  ADD COLUMN IF NOT EXISTS fuel_consumption_l_100km NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS fuel_type TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_exceptions_fuel_type_check') THEN
    ALTER TABLE attendance_exceptions
      ADD CONSTRAINT attendance_exceptions_fuel_type_check
      CHECK (fuel_type IS NULL OR fuel_type IN ('extra', 'ecopais', 'super', 'diesel'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS travel_allowance_fuel_prices (
  id BIGSERIAL PRIMARY KEY,
  fuel_type TEXT NOT NULL CHECK (fuel_type IN ('extra', 'ecopais', 'super', 'diesel')),
  price_per_gallon NUMERIC(8,3) NOT NULL CHECK (price_per_gallon > 0),
  valid_from DATE NOT NULL,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (fuel_type, valid_from)
);

ALTER TABLE travel_allowances
  ADD COLUMN IF NOT EXISTS fuel_consumption_l_100km NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS fuel_type TEXT,
  ADD COLUMN IF NOT EXISTS fuel_price_per_gallon NUMERIC(8,3),
  ADD COLUMN IF NOT EXISTS fuel_gallons NUMERIC(10,3),
  ADD COLUMN IF NOT EXISTS fuel_budget_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS limit_excess_amount NUMERIC(12,2) NOT NULL DEFAULT 0;

ALTER TABLE travel_allowance_invoices
  ADD COLUMN IF NOT EXISTS reimbursable_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS limit_note TEXT;

ALTER TABLE travel_allowance_purchases_no_invoice
  ADD COLUMN IF NOT EXISTS reimbursable_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS limit_note TEXT;
