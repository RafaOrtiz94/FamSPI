-- LC-001 · lc_meta + core + RLS base (BORRADOR Fase 0, no aplicar hasta la Fase 1)
-- Repositorio destino: fam-labcontrol/migrations/LC-001_lc_meta_core_rls.sql
-- Ejecuta: lc_owner. Idempotente.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE SCHEMA IF NOT EXISTS lc_meta;
CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS audit;

CREATE TABLE IF NOT EXISTS lc_meta.migrations (
  code        text PRIMARY KEY,              -- 'LC-001'
  checksum    text NOT NULL,
  applied_at  timestamptz NOT NULL DEFAULT now(),
  applied_by  text NOT NULL DEFAULT current_user
);

-- Tenant actual: NULL si no se fijó → ninguna fila visible.
CREATE OR REPLACE FUNCTION lc_current_tenant() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

CREATE TABLE IF NOT EXISTS core.tenants (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spi_client_id  integer UNIQUE NOT NULL,
  name           text NOT NULL,
  ruc            text,
  sector         text CHECK (sector IN ('publico', 'privado', 'mixto')),
  timezone       text NOT NULL DEFAULT 'America/Guayaquil',
  accent_color   text CHECK (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  logo_url       text,
  status         text NOT NULL DEFAULT 'onboarding' CHECK (status IN ('onboarding', 'active', 'suspended', 'closed')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS core.users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          citext UNIQUE NOT NULL,
  full_name      text NOT NULL,
  password_hash  text,                       -- NULL si solo entra con Google
  mfa_secret_enc bytea,
  is_fam_staff   boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS core.memberships (
  tenant_id  uuid NOT NULL REFERENCES core.tenants(id),
  user_id    uuid NOT NULL REFERENCES core.users(id),
  role       text NOT NULL CHECK (role IN ('admin_cliente', 'jefe_lab', 'analista', 'bodega', 'lectura',
                                           'fam_soporte', 'fam_asesor', 'fam_operaciones', 'fam_logistica')),
  site_id    uuid,                            -- NULL = todas las sedes
  active     boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id, user_id, role)
);

CREATE TABLE IF NOT EXISTS core.sites (
  tenant_id        uuid NOT NULL REFERENCES core.tenants(id),
  id               uuid NOT NULL DEFAULT gen_random_uuid(),
  spi_location_id  integer,
  name             text NOT NULL,
  address          text,
  is_main          boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS core.areas (
  tenant_id      uuid NOT NULL,
  id             uuid NOT NULL DEFAULT gen_random_uuid(),
  site_id        uuid NOT NULL,
  spi_area_code  text,
  name           text NOT NULL,
  icon           text NOT NULL DEFAULT 'flask-conical',   -- nombre Lucide
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, site_id) REFERENCES core.sites(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS core.storage_locations (
  tenant_id    uuid NOT NULL,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  area_id      uuid NOT NULL,
  name         text NOT NULL,
  temperature  text NOT NULL CHECK (temperature IN ('ambiente', '2_8', 'congelado')),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, area_id) REFERENCES core.areas(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS core.equipment (
  tenant_id               uuid NOT NULL,
  id                      uuid NOT NULL DEFAULT gen_random_uuid(),
  area_id                 uuid NOT NULL,
  spi_equipment_asset_id  bigint,
  name                    text NOT NULL,
  serial_number           text,
  ownership               text NOT NULL CHECK (ownership IN ('comodato', 'propio', 'arriendo')),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, area_id) REFERENCES core.areas(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS core.processes (
  tenant_id               uuid NOT NULL,
  id                      uuid NOT NULL DEFAULT gen_random_uuid(),
  spi_consumable_file_id  uuid UNIQUE,
  spi_business_case_id    uuid,
  name                    text NOT NULL,
  purchase_type           text NOT NULL CHECK (purchase_type IN ('publica', 'privada')),
  valid_from              date,
  valid_to                date,
  status                  text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS core.process_conditions (
  tenant_id            uuid NOT NULL,
  process_id           uuid NOT NULL,
  work_days            smallint[] NOT NULL DEFAULT '{1,2,3,4,5}',   -- ISO: 1 = lunes
  shifts_per_day       smallint NOT NULL DEFAULT 1,
  qc_levels            smallint,
  qc_runs_per_day      smallint,
  calibration_days     smallint,
  accepted_waste_pct   numeric(5,2) NOT NULL DEFAULT 0,
  order_lead_days      smallint NOT NULL DEFAULT 7,
  safety_service_level numeric(4,3) NOT NULL DEFAULT 0.95,
  PRIMARY KEY (tenant_id, process_id),
  FOREIGN KEY (tenant_id, process_id) REFERENCES core.processes(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS audit.logs (
  tenant_id   uuid,
  id          bigserial PRIMARY KEY,
  user_id     uuid,
  action      text NOT NULL,
  entity      text NOT NULL,
  entity_id   text,
  diff        jsonb,
  at          timestamptz NOT NULL DEFAULT now()
);

-- RLS: activar y forzar en todas las tablas con tenant_id del esquema core y audit.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.table_schema, c.table_name
      FROM information_schema.columns c
     WHERE c.column_name = 'tenant_id'
       AND c.table_schema IN ('core', 'audit')
       AND c.table_name <> 'tenants'
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', t.table_schema, t.table_name);
    EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', t.table_schema, t.table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I.%I', t.table_schema, t.table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I.%I USING (tenant_id = lc_current_tenant()) WITH CHECK (tenant_id = lc_current_tenant())',
                   t.table_schema, t.table_name);
  END LOOP;
END $$;

-- tenants: cada sesión solo ve su propio tenant.
ALTER TABLE core.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.tenants FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_self ON core.tenants;
CREATE POLICY tenant_self ON core.tenants USING (id = lc_current_tenant());

-- Roles (se crean una vez por entorno; contraseñas en Secret Manager, nunca aquí).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lc_app')  THEN CREATE ROLE lc_app  NOLOGIN NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lc_jobs') THEN CREATE ROLE lc_jobs NOLOGIN NOBYPASSRLS; END IF;
END $$;

GRANT USAGE ON SCHEMA core, audit TO lc_app, lc_jobs;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA core TO lc_app, lc_jobs;
GRANT INSERT, SELECT ON audit.logs TO lc_app, lc_jobs;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA audit TO lc_app, lc_jobs;
REVOKE UPDATE, DELETE ON audit.logs FROM lc_app, lc_jobs;

INSERT INTO lc_meta.migrations (code, checksum) VALUES ('LC-001', 'pendiente')
ON CONFLICT (code) DO NOTHING;

COMMIT;

-- Prueba de fuga: tablas con tenant_id que NO tienen RLS forzada (debe devolver 0 filas).
-- SELECT n.nspname, c.relname
--   FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--   JOIN information_schema.columns col ON col.table_schema = n.nspname AND col.table_name = c.relname AND col.column_name = 'tenant_id'
--  WHERE c.relkind = 'r' AND NOT (c.relrowsecurity AND c.relforcerowsecurity);
