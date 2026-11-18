-- 355: Viaticos sin "area" (parte 1, solo datos). Toda salida operacional genera viatico: con vehiculo personal
-- suma km x valor vigente; el viatico se completa con facturas de alimentacion y hospedaje, notas manuales y
-- compras sin factura. La eliminacion de columnas va en 356 (despues de desplegar el backend nuevo).
--
-- Compatible con el backend anterior: este solo cuenta salidas con outside_labor_area = TRUE, asi que no cambia nada
-- hasta que corre el backend nuevo. Idempotente.

BEGIN;

-- Salidas del mes en curso que quedaron "sin viatico" por el area: entran al flujo.
-- Los meses cerrados se dejan como estan (no se reabren ni se les aplica plazo de golpe).
UPDATE travel_allowances
   SET classification_completed = TRUE,
       updated_at = NOW()
 WHERE source_type = 'operational_exit'
   AND visit_date >= date_trunc('month', (NOW() AT TIME ZONE 'America/Guayaquil'))::date
   AND NOT COALESCE(classification_completed, FALSE)
   AND NOT COALESCE(annulled_manually, FALSE)
   AND COALESCE(workflow_status, 'borrador') IN ('borrador', '')
   AND COALESCE(processing_state, 'sin_procesar') NOT IN ('anulado', 'liquidado_total');

COMMIT;
