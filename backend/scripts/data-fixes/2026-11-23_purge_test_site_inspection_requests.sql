-- Limpieza de datos · borrar solicitudes de inspección de ambiente (F.ST-20) de prueba.
-- Verificado en Neon (solo lectura) el 23/11/2026: ids 82–114 (30) creadas por rafael.ortiz / administrador
-- con clientes de prueba. Las 115+ son de asesores reales y NO se tocan. Confirmado por el usuario.
-- Una sola transacción: si una verificación falla, no cambia nada.

BEGIN;

CREATE TEMP TABLE purge_ids ON COMMIT DROP AS
SELECT r.id
FROM public.requests r
JOIN public.request_types rt ON rt.id = r.request_type_id
JOIN public.users u ON u.id = r.requester_id
WHERE rt.code = 'F.ST-20'
  AND r.id BETWEEN 82 AND 114
  AND u.email IN ('rafael.ortiz@fam-project.com', 'administrador@fam-project.com');

DO $$ BEGIN
  IF (SELECT count(*) FROM purge_ids) <> 30 THEN
    RAISE EXCEPTION 'Se esperaban 30 solicitudes de prueba, hay %', (SELECT count(*) FROM purge_ids);
  END IF;
END $$;

-- Referencias sin FK: se desvinculan (el workflow pertenece a la compra privada de prueba)
UPDATE servicio.workflows          SET request_id = NULL WHERE request_id IN (SELECT id FROM purge_ids);
UPDATE servicio.workflow_documents SET request_id = NULL WHERE request_id IN (SELECT id FROM purge_ids);
DELETE FROM public.equipos_historial WHERE request_id IN (SELECT id FROM purge_ids);

-- Dependientes con FK sin cascada
DELETE FROM public.request_approvals   WHERE request_id IN (SELECT id FROM purge_ids);
DELETE FROM public.request_attachments WHERE request_id IN (SELECT id FROM purge_ids);
DELETE FROM public.request_versions    WHERE request_id IN (SELECT id FROM purge_ids);
UPDATE public.equipment_purchase_requests SET v2_request_id = NULL WHERE v2_request_id IN (SELECT id FROM purge_ids);

-- documents y request_status_history caen por ON DELETE CASCADE; equipos_unidad / cronograma por SET NULL
DELETE FROM public.requests WHERE id IN (SELECT id FROM purge_ids);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.requests r JOIN public.request_types rt ON rt.id = r.request_type_id
             WHERE rt.code = 'F.ST-20' AND r.id BETWEEN 82 AND 114) THEN
    RAISE EXCEPTION 'Quedaron solicitudes de prueba';
  END IF;
END $$;

COMMIT;
