-- "En camino a…": a dónde va la persona en el tramo actual de una salida (tras salir de un cliente/destino).
-- Vale solo mientras la salida está en ACTIVE (en camino) o RETURNING (a la oficina); al llegar se limpia.
ALTER TABLE attendance_exceptions
  ADD COLUMN IF NOT EXISTS heading_kind TEXT,
  ADD COLUMN IF NOT EXISTS heading_label TEXT,
  ADD COLUMN IF NOT EXISTS heading_city TEXT,
  ADD COLUMN IF NOT EXISTS heading_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_attendance_exceptions_heading_kind') THEN
    ALTER TABLE attendance_exceptions
      ADD CONSTRAINT chk_attendance_exceptions_heading_kind
      CHECK (heading_kind IS NULL OR heading_kind IN ('cliente', 'gestion', 'almuerzo', 'oficina'));
  END IF;
END $$;
