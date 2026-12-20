-- Productos sin stock para pedidos de consumibles: fecha estimada de llegada que informa jefe_operaciones.
-- Una fila por producto (raiz del catalogo), vale para todos los pedidos que lo esperan. Se borra sola cuando
-- el inventario de Silver ya cubre lo pendiente (llego el producto).
CREATE TABLE IF NOT EXISTS public.consumable_supply_eta (
  root_id integer PRIMARY KEY,
  eta date NOT NULL,
  note text,
  updated_by integer,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Aviso a jefe_operaciones: una vez por pedido mientras siga sin stock (se limpia al completarse).
ALTER TABLE public.consumable_orders ADD COLUMN IF NOT EXISTS stock_short_notified_at timestamptz;
