-- ADR-005: un egreso de Silver repartido a mano entre varios pedidos del mismo expediente.
-- dispatch_batch_ids guarda todos los egresos de SPI creados; dispatch_batch_id sigue siendo el primero.
ALTER TABLE public.erp_dispatch_docs ADD COLUMN IF NOT EXISTS dispatch_batch_ids uuid[] NOT NULL DEFAULT '{}';
UPDATE public.erp_dispatch_docs SET dispatch_batch_ids = ARRAY[dispatch_batch_id]
 WHERE dispatch_batch_id IS NOT NULL AND cardinality(dispatch_batch_ids) = 0;
