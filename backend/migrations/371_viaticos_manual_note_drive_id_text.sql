-- Los IDs de Drive pueden ser alfanumericos (por ejemplo, el simulador local usa
-- valores local-*). No son IDs de travel_allowance_documents.
ALTER TABLE public.travel_allowance_invoices
  DROP CONSTRAINT IF EXISTS travel_allowance_invoices_drive_file_id_fkey;

ALTER TABLE public.travel_allowance_invoices
  ALTER COLUMN drive_file_id TYPE TEXT
  USING drive_file_id::text;
