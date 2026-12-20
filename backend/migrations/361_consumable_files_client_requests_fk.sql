-- 361 · consumable_files.client_id pasa a referenciar al cliente real (public.client_requests).
-- Antes apuntaba a public.clients (legacy, 0 filas): por eso el formulario guardaba el cliente solo en
-- metadata.standalone.client_id y la columna quedaba vacía en todos los expedientes (verificado en Neon el 22/11/2026).
-- Seguro: los 12 expedientes tienen client_id NULL. Idempotente.

DO $$
DECLARE fk text;
BEGIN
  FOR fk IN
    SELECT tc.constraint_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name AND kcu.table_name = tc.table_name
      JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
     WHERE tc.table_schema = 'public' AND tc.table_name = 'consumable_files' AND tc.constraint_type = 'FOREIGN KEY'
       AND kcu.column_name = 'client_id' AND ccu.table_name = 'clients'
  LOOP
    EXECUTE format('ALTER TABLE public.consumable_files DROP CONSTRAINT %I', fk);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
     WHERE table_schema = 'public' AND table_name = 'consumable_files' AND constraint_name = 'consumable_files_client_request_fk'
  ) THEN
    ALTER TABLE public.consumable_files
      ADD CONSTRAINT consumable_files_client_request_fk
      FOREIGN KEY (client_id) REFERENCES public.client_requests(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_consumable_files_client_id ON public.consumable_files (client_id);
