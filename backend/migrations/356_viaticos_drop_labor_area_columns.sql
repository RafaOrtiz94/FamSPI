-- 356: Viaticos sin "area" (parte 2, esquema). El area deja de existir en la base.
--
-- APLICAR SOLO DESPUES DE DESPLEGAR EL BACKEND que ya no usa outside_labor_area ni las zonas:
-- el backend anterior consulta estas columnas y su ensureSchema las vuelve a crear al arrancar.
-- Idempotente.

BEGIN;

ALTER TABLE travel_allowances DROP COLUMN IF EXISTS outside_labor_area;
ALTER TABLE travel_allowances DROP COLUMN IF EXISTS outside_labor_area_reason;
ALTER TABLE IF EXISTS travel_allowance_fixed_profiles DROP COLUMN IF EXISTS zona_cubierta_id;
DROP TABLE IF EXISTS travel_allowance_zones;

COMMIT;
