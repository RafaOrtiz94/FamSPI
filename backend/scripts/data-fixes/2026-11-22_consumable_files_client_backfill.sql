-- Corrección de datos · vincular expedientes de Control de Consumibles con su cliente real (client_requests).
-- Contexto: verificado en Neon (solo lectura) el 22/11/2026: los 12 expedientes tienen client_id NULL y el "cliente"
-- es texto libre en metadata.standalone. Decisión del EITOH: corregir primero el SPI (CC-LC-008).
-- REQUISITOS: migración 361 aplicada (FK a client_requests) y el MAPEO CONFIRMADO por el EITOH / Operaciones.
-- Ejecutar en una sola transacción: si cualquier verificación falla, no cambia nada.

BEGIN;

CREATE TEMP TABLE fix_map (process_name text PRIMARY KEY, client_request_id integer NOT NULL) ON COMMIT DROP;
INSERT INTO fix_map VALUES
  ('HGP Consumibles Inmunoquímica 2026',             1463),  -- HOSPITAL GENERAL PUYO
  ('HGP Consumibles Hematología 2025',               1463),  -- HOSPITAL GENERAL PUYO
  ('HANM Consumibles Química e Inmunologia 2026',    858),   -- HOSPITAL PROVINCIAL ALFREDO NOBOA MONTENEGRO (858; el 3801 es duplicado de la importación de cartera)
  ('HJMVI Consumibles Inmunoquímica 2026',           757),   -- HOSPITAL JOSE MARIA VELASCO IBARRA DE TENA
  ('HJMVI Consumibles Gasometrías  2026',            757),   -- (el nombre tiene dos espacios antes de 2026)
  ('FUNDACION HOGAR DEL ECUADOR QUIMICA 16_07_2026', 1471),  -- FUNDACION HOGAR DEL ECUADOR (1471; el 3779 es duplicado)
  ('Luis G Davila Inmuno 2026',                      1458),  -- HOSPITAL GENERAL PROVINCIAL LUIS G. DAVILA
  ('OCHOA Latacunga Consumibles Hematología 2025',   3353),  -- LABORATORIOS DE ESPECIALIDADES MEDICAS OCHOA & OCHOA (ciudad del cliente: Ambato) · CONFIRMAR
  ('LABORATORIO SER HEMATOLOGIA LOJA 17_07_2026',    3682);  -- LABSER LABORATORIO SER S.A.S.

-- Verificación 1: todos los clientes existen y están aprobados
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM fix_map m LEFT JOIN public.client_requests c ON c.id = m.client_request_id AND c.status = 'approved' WHERE c.id IS NULL) THEN
    RAISE EXCEPTION 'Hay un client_request_id inexistente o no aprobado en el mapeo';
  END IF;
END $$;

-- Verificación 2: cada nombre de proceso identifica exactamente un expediente registrado y sin cliente
DO $$ BEGIN
  IF (SELECT count(*) FROM fix_map m JOIN public.consumable_files f ON f.process_name = m.process_name AND f.status = 'registered' AND f.client_id IS NULL) <> 9 THEN
    RAISE EXCEPTION 'El mapeo no coincide con exactamente 9 expedientes registrados sin cliente';
  END IF;
END $$;

-- Corrección: columna + metadata (se conserva el texto original en client_name_original)
UPDATE public.consumable_files f
   SET client_id = m.client_request_id,
       metadata = jsonb_set(
         jsonb_set(
           jsonb_set(f.metadata, '{standalone,client_id}', to_jsonb(m.client_request_id)),
           '{standalone,client_name_original}', COALESCE(f.metadata->'standalone'->'client_name', 'null'::jsonb)),
         '{standalone,client_name}', to_jsonb(c.commercial_name)),
       updated_at = NOW()
  FROM fix_map m JOIN public.client_requests c ON c.id = m.client_request_id
 WHERE f.process_name = m.process_name AND f.status = 'registered' AND f.client_id IS NULL;

-- Resultado para el registro de la corrección
SELECT f.process_name, f.client_id, c.commercial_name, f.metadata->'standalone'->>'client_name_original' AS antes
  FROM public.consumable_files f JOIN public.client_requests c ON c.id = f.client_id ORDER BY f.process_name;

COMMIT;
