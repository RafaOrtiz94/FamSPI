-- Numero de pedido correlativo por expediente (Pedido 1, 2, 3... dentro de cada expediente).
-- El id de consumable_orders es global y no dice nada al usuario; order_number es el que se muestra.
ALTER TABLE public.consumable_orders ADD COLUMN IF NOT EXISTS order_number INTEGER;

-- Pedidos existentes: en orden cronologico dentro de cada expediente.
UPDATE public.consumable_orders o
   SET order_number = n.rn
  FROM (
    SELECT id, ROW_NUMBER() OVER (
             PARTITION BY consumable_file_id
             ORDER BY COALESCE(submitted_at, created_at), created_at, id
           ) AS rn
      FROM public.consumable_orders
  ) n
 WHERE n.id = o.id AND o.order_number IS NULL;

-- Pedidos nuevos: siguiente numero del expediente. El candado por expediente evita numeros repetidos en inserciones simultaneas.
CREATE OR REPLACE FUNCTION public.consumable_orders_assign_number() RETURNS trigger AS $$
BEGIN
  IF NEW.order_number IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('consumable_orders:' || NEW.consumable_file_id::text));
    SELECT COALESCE(MAX(order_number), 0) + 1 INTO NEW.order_number
      FROM public.consumable_orders
     WHERE consumable_file_id = NEW.consumable_file_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_consumable_orders_assign_number ON public.consumable_orders;
CREATE TRIGGER trg_consumable_orders_assign_number
  BEFORE INSERT ON public.consumable_orders
  FOR EACH ROW EXECUTE FUNCTION public.consumable_orders_assign_number();

ALTER TABLE public.consumable_orders ALTER COLUMN order_number SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_consumable_orders_file_number
  ON public.consumable_orders (consumable_file_id, order_number);
