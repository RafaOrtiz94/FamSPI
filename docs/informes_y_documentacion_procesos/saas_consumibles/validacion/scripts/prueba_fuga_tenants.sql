-- OQ-LC-SEC-001 · Prueba de fuga entre tenants (RLS). Ejecuta como usuario NO superusuario miembro de lc_app.
-- Requiere: tenants A y B sembrados por el script runner. Cada caso imprime PASS o FAIL.
\set ON_ERROR_STOP off
\pset tuples_only on
\pset format unaligned

-- Siembra (una sede por tenant)
BEGIN; SELECT set_config('app.tenant_id','aaaaaaaa-0000-0000-0000-000000000001',true) \g /dev/null
INSERT INTO core.sites(tenant_id,name) VALUES (lc_current_tenant(),'Sede A'); COMMIT;
BEGIN; SELECT set_config('app.tenant_id','bbbbbbbb-0000-0000-0000-000000000002',true) \g /dev/null
INSERT INTO core.sites(tenant_id,name) VALUES (lc_current_tenant(),'Sede B'); COMMIT;

BEGIN;
SELECT set_config('app.tenant_id','aaaaaaaa-0000-0000-0000-000000000001',true) \g /dev/null
SELECT 'C1 SELECT sites como A solo ve A: ' || CASE WHEN string_agg(name,',') = 'Sede A' THEN 'PASS' ELSE 'FAIL ('||coalesce(string_agg(name,','),'∅')||')' END FROM core.sites;
SELECT 'C2 SELECT tenants como A ve 1: ' || CASE WHEN count(*) = 1 THEN 'PASS' ELSE 'FAIL ('||count(*)||')' END FROM core.tenants;
WITH u AS (UPDATE core.sites SET name='X' WHERE name='Sede B' RETURNING 1)
SELECT 'C3 UPDATE sede de B como A afecta 0: ' || CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END FROM u;
WITH d AS (DELETE FROM core.sites WHERE name='Sede B' RETURNING 1)
SELECT 'C4 DELETE sede de B como A afecta 0: ' || CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END FROM d;
COMMIT;

BEGIN;
SELECT set_config('app.tenant_id','aaaaaaaa-0000-0000-0000-000000000001',true) \g /dev/null
SAVEPOINT s;
DO $$ BEGIN
  INSERT INTO core.sites(tenant_id,name) VALUES ('bbbbbbbb-0000-0000-0000-000000000002','intruso');
  RAISE NOTICE 'C5 INSERT con tenant B estando en A es rechazado: FAIL';
EXCEPTION WHEN insufficient_privilege OR check_violation THEN
  RAISE NOTICE 'C5 INSERT con tenant B estando en A es rechazado: PASS';
END $$;
ROLLBACK;

SELECT 'C6 Sin tenant no ve sites: ' || CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL ('||count(*)||')' END FROM core.sites;
SELECT 'C7 Sin tenant no ve tenants: ' || CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL ('||count(*)||')' END FROM core.tenants;

DO $$ BEGIN
  DELETE FROM audit.logs;
  RAISE NOTICE 'C8 La app no puede borrar audit.logs: FAIL';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'C8 La app no puede borrar audit.logs: PASS';
END $$;
