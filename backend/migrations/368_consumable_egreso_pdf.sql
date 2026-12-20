-- El PDF del egreso es obligatorio para nuevos registros desde backoffice_comercial.
-- Las columnas permanecen nullable para conservar el historial anterior a esta regla.
ALTER TABLE public.consumable_dispatch_shipments
  ADD COLUMN IF NOT EXISTS egreso_pdf_file_id TEXT,
  ADD COLUMN IF NOT EXISTS egreso_pdf_file_name TEXT,
  ADD COLUMN IF NOT EXISTS egreso_pdf_url TEXT,
  ADD COLUMN IF NOT EXISTS egreso_pdf_uploaded_by INTEGER REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS egreso_pdf_uploaded_at TIMESTAMPTZ;
