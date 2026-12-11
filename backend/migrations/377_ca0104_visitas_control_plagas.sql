-- CA-01-04 Control de plagas: las visitas del procedimiento (V09, punto 7.2.4)
-- Bodega 4 veces al año (2 proveedor externo + 2 control interno) y camioneta 2 veces al año.
-- En cada visita se revisa la lámpara, las trampas y la ausencia de plagas; el informe lo revisa el responsable técnico.
-- Idempotente: se puede correr más de una vez.

ALTER TABLE public.ca0104_inspections ALTER COLUMN traps_map_id DROP NOT NULL;

ALTER TABLE public.ca0104_inspections
  ADD COLUMN IF NOT EXISTS site VARCHAR(20) NOT NULL DEFAULT 'bodega',
  ADD COLUMN IF NOT EXISTS visit_type VARCHAR(30) NOT NULL DEFAULT 'proveedor_externo',
  ADD COLUMN IF NOT EXISTS checks JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS report_url TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ca0104_inspections_site_check') THEN
    ALTER TABLE public.ca0104_inspections
      ADD CONSTRAINT ca0104_inspections_site_check CHECK (site IN ('bodega', 'camioneta'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ca0104_inspections_visit_type_check') THEN
    ALTER TABLE public.ca0104_inspections
      ADD CONSTRAINT ca0104_inspections_visit_type_check CHECK (visit_type IN ('proveedor_externo', 'control_interno'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_ca0104_inspections_date ON public.ca0104_inspections (inspection_date DESC) WHERE deleted_at IS NULL;
