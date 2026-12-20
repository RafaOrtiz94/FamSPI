-- Nombre del articulo en Silver (alm_articulos.nombre) por linea de egreso.
-- Las sueltas -FAM1/-FAM2 traen el nivel en el nombre (p. ej. "FT4 G4 CALSET ... .L1").
ALTER TABLE public.erp_dispatch_doc_lines ADD COLUMN IF NOT EXISTS product_name text;
