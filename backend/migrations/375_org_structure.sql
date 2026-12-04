-- Estructura de la compañía (organigrama): áreas, cargos, quién los ocupa y líneas de comunicación.
-- La mantienen Talento Humano y gerencia; todos los usuarios la consultan. Carga inicial desde el
-- organigrama "PRESENTACIÓN ORGANIGRAMA" (2026-11). Idempotente.
BEGIN;

CREATE TABLE IF NOT EXISTS public.org_areas (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE,
  name TEXT NOT NULL,
  name_es TEXT,
  color TEXT NOT NULL DEFAULT '#2563eb',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.org_positions (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE,
  area_id INTEGER REFERENCES public.org_areas(id) ON DELETE SET NULL,
  parent_id INTEGER REFERENCES public.org_positions(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  title_es TEXT,
  country TEXT NOT NULL DEFAULT 'ec' CHECK (country IN ('ec','pe','both')),
  mission TEXT,
  functions TEXT[] NOT NULL DEFAULT '{}',
  scope TEXT,
  profile_doc_drive_id TEXT,
  profile_doc_url TEXT,
  profile_doc_name TEXT,
  profile_doc_uploaded_at TIMESTAMPTZ,
  profile_doc_uploaded_by TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX IF NOT EXISTS idx_org_positions_parent ON public.org_positions(parent_id);
CREATE INDEX IF NOT EXISTS idx_org_positions_area ON public.org_positions(area_id);

-- Un cargo puede tener varias personas (Customer Lead) y una persona varios cargos.
-- display_name se muestra aunque la persona aún no esté enlazada a un usuario de SPI.
CREATE TABLE IF NOT EXISTS public.org_position_holders (
  id SERIAL PRIMARY KEY,
  position_id INTEGER NOT NULL REFERENCES public.org_positions(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_org_holder_user ON public.org_position_holders(position_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_org_holders_position ON public.org_position_holders(position_id);

CREATE TABLE IF NOT EXISTS public.org_comm_links (
  id SERIAL PRIMARY KEY,
  from_position_id INTEGER NOT NULL REFERENCES public.org_positions(id) ON DELETE CASCADE,
  to_position_id INTEGER NOT NULL REFERENCES public.org_positions(id) ON DELETE CASCADE,
  description TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_position_id <> to_position_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_org_comm_pair
  ON public.org_comm_links (LEAST(from_position_id, to_position_id), GREATEST(from_position_id, to_position_id));

-- ── Carga inicial ────────────────────────────────────────────────────────────
INSERT INTO public.org_areas (code, name, name_es, color, sort) VALUES
  ('commercial', 'Commercial', 'Comercial', '#2563eb', 1),
  ('strategy', 'Strategy & Business Innovation', 'Estrategia e innovación', '#7c3aed', 2),
  ('quality', 'Quality', 'Calidad', '#059669', 3),
  ('service', 'Service', 'Servicio técnico', '#0891b2', 4),
  ('compliance', 'Compliance', 'Cumplimiento, legal y SHE', '#d97706', 5),
  ('finance', 'Finance & Business Operations', 'Finanzas y operaciones', '#db2777', 6),
  ('it', 'Enterprise IT Operations', 'Tecnología (TI)', '#4f46e5', 7)
ON CONFLICT (code) DO NOTHING;

CREATE TEMP TABLE seed_pos (code TEXT, area TEXT, parent TEXT, title TEXT, title_es TEXT, country TEXT, sort INT) ON COMMIT DROP;
INSERT INTO seed_pos VALUES
  ('ceo', NULL, NULL, 'General Manager', 'Gerente General', 'both', 0),
  ('com-head', 'commercial', 'ceo', 'Commercial Head', 'Jefa Comercial', 'both', 1),
  ('sales-mgr', 'commercial', 'com-head', 'Sales Manager', 'Gerente de Ventas', 'ec', 1),
  ('biz-lead', 'commercial', 'sales-mgr', 'Comercial Business Lead', 'Líder de Negocio Comercial', 'both', 1),
  ('cust-lead', 'commercial', 'sales-mgr', 'Customer Lead', 'Asesor/a de Clientes', 'ec', 2),
  ('contract', 'commercial', 'sales-mgr', 'Contract & Offers Lead Public', 'Líder de Contratos y Ofertas Públicas', 'ec', 3),
  ('corp-comm', 'commercial', 'sales-mgr', 'Lead of Corporate Communications and Public Affairs', 'Líder de Comunicación Corporativa', 'ec', 4),
  ('str-head', 'strategy', 'ceo', 'Strategy & Business Innovation Head', 'Jefe/a de Estrategia e Innovación', 'both', 2),
  ('ins-mgr', 'strategy', 'str-head', 'Strategic Insights Manager', 'Gerente de Inteligencia Estratégica', 'pe', 1),
  ('ins-partner', 'strategy', 'ins-mgr', 'Strategic Insights Partner', 'Analista de Inteligencia Estratégica', 'pe', 1),
  ('cs-expert', 'strategy', 'ins-mgr', 'Customer Success Expert', 'Especialista en Éxito del Cliente', 'pe', 2),
  ('disease', 'strategy', 'str-head', 'Disease Specialist', 'Especialista en Patologías', 'pe', 2),
  ('str-tbd', 'strategy', 'str-head', 'Cargo por definir', 'Pendiente de nombre del cargo', 'ec', 3),
  ('qa-lead', 'quality', 'ceo', 'Technical Lead / Quality Compliance & Policy Regulatory Lead', 'Directora Técnica y de Calidad Regulatoria', 'both', 3),
  ('reg-spec', 'quality', 'qa-lead', 'Regulatory Specialist', 'Especialista Regulatorio', 'ec', 1),
  ('qa-analyst', 'quality', 'qa-lead', 'Quality Analyst', 'Analista de Calidad', 'ec', 2),
  ('qp-analyst', 'quality', 'qa-lead', 'Quality & Process Analyst', 'Analista de Calidad y Procesos', 'ec', 3),
  ('svc-head', 'service', 'ceo', 'Service Head', 'Jefe/a de Servicio', 'both', 4),
  ('svc-exp', 'service', 'svc-head', 'Service Experience Lead', 'Líder de Experiencia de Servicio', 'both', 1),
  ('fse-sur', 'service', 'svc-exp', 'Field Service Engineer - Sur', 'Ingeniero de Servicio de Campo (Sur)', 'ec', 1),
  ('fsa-centro', 'service', 'svc-exp', 'Field Service Applications Specialist - Centro', 'Especialista de Aplicaciones (Centro)', 'ec', 2),
  ('fse-centro-1', 'service', 'svc-exp', 'Field Service Engineer - Centro', 'Ingeniero de Servicio de Campo (Centro)', 'ec', 3),
  ('fse-centro-2', 'service', 'svc-exp', 'Field Service Engineer - Centro', 'Ingeniero de Servicio de Campo (Centro)', 'ec', 4),
  ('cmp-head', 'compliance', 'ceo', 'Compliance, Legal & SHE Head', 'Jefe/a de Cumplimiento, Legal y SHE', 'both', 5),
  ('legal', 'compliance', 'cmp-head', 'Legal & Compliance Expert', 'Especialista Legal y de Cumplimiento', 'both', 1),
  ('wellbeing', 'compliance', 'cmp-head', 'Bienestar y Cultural Partner', 'Socia de Bienestar y Cultura', 'ec', 2),
  ('she', 'compliance', 'cmp-head', 'SHE Business Partner', 'Socio de Seguridad, Salud y Ambiente', 'ec', 3),
  ('fin-head', 'finance', 'ceo', 'Finance & Business Operations Head', 'Jefa de Finanzas y Operaciones', 'both', 6),
  ('fin-ent', 'finance', 'fin-head', 'Finance Enterprise Partner Lead', 'Líder Financiero Empresarial', 'ec', 1),
  ('fin-exc', 'finance', 'fin-head', 'Finance Excellence Partner', 'Socio de Excelencia Financiera', 'ec', 2),
  ('ctrl-cont', 'finance', 'fin-exc', 'Finance Controller Contable', 'Contador/a', 'ec', 1),
  ('ctrl-ar', 'finance', 'fin-exc', 'Finance Controller Accounts Receivable', 'Cuentas por Cobrar', 'ec', 2),
  ('scm', 'finance', 'fin-head', 'Supply Chain Manager', 'Gerente de Cadena de Suministro', 'both', 3),
  ('sdp', 'finance', 'scm', 'Supply and Demand Planning Lead', 'Líder de Planificación de Demanda', 'both', 1),
  ('wh-lead', 'finance', 'scm', 'Warehouse-Distribution Lead', 'Líder de Bodega y Distribución', 'ec', 2),
  ('wh-coord', 'finance', 'wh-lead', 'Warehouse-Distribution Coordinator', 'Coordinador de Bodega y Distribución', 'ec', 1),
  ('wh-asst', 'finance', 'wh-coord', 'Warehouse Assistant', 'Asistente de Bodega', 'ec', 1),
  ('order-mgmt', 'finance', 'scm', 'Order Management Specialist', 'Especialista en Gestión de Pedidos', 'ec', 3),
  ('it-head', 'it', 'ceo', 'Enterprise IT Operations Head', 'Jefe/a de Operaciones de TI', 'both', 7),
  ('it-lead', 'it', 'it-head', 'Enterprise & Core IT Lead', 'Líder de TI Empresarial', 'both', 1),
  ('it-digital', 'it', 'it-head', 'Digital Solutions Service Engineer', 'Ingeniero de Soluciones Digitales', 'ec', 2);

-- Primero sin jefe, luego se enlaza el "reporta a" (el orden de inserción no importa).
INSERT INTO public.org_positions (code, area_id, title, title_es, country, sort)
SELECT s.code, a.id, s.title, s.title_es, s.country, s.sort
  FROM seed_pos s LEFT JOIN public.org_areas a ON a.code = s.area
ON CONFLICT (code) DO NOTHING;

UPDATE public.org_positions p
   SET parent_id = parent.id
  FROM seed_pos s JOIN public.org_positions parent ON parent.code = s.parent
 WHERE p.code = s.code AND p.parent_id IS NULL AND s.parent IS NOT NULL;

-- Personas del organigrama. Se enlazan con su usuario de SPI solo si apellido y nombre
-- coinciden con un único usuario (fullname viene como "APELLIDOS NOMBRES"); si no, queda el nombre
-- y Talento Humano lo enlaza desde la pantalla.
CREATE TEMP TABLE seed_holders (code TEXT, display_name TEXT, surname TEXT, given TEXT, sort INT) ON COMMIT DROP;
INSERT INTO seed_holders VALUES
  ('ceo', 'Pamela Altamirano', 'ALTAMIRANO', 'PAMELA', 0),
  ('com-head', 'Liliana Romero', 'ROMERO', 'LILIANA', 0),
  ('sales-mgr', 'Alex Fariño', 'FARINO', 'ALEX', 0),
  ('cust-lead', 'José Morales', 'MORALES', 'JOSE ANDRES', 0),
  ('cust-lead', 'Galo León', 'LEON', 'GALO', 1),
  ('cust-lead', 'Karen Barberan', 'BARBERAN', 'KAREN', 2),
  ('contract', 'Evelyn Rojas', 'ROJAS', 'EVELYN', 0),
  ('corp-comm', 'Eric Gavilanes', 'GAVILANES', 'ERIC', 0),
  ('str-tbd', 'Daniela Altamirano', 'ALTAMIRANO', 'DANIELA', 0),
  ('qa-lead', 'Verónica Medina', 'MEDINA', 'VERONICA', 0),
  ('svc-exp', 'Kevin Lalaleo', 'LALALEO', 'KEVIN', 0),
  ('fse-sur', 'Andrés Piedra', 'PIEDRA', 'ANDRES', 0),
  ('fsa-centro', 'Clara Arroyo', 'ARROYO', 'CLARA', 0),
  ('fse-centro-1', 'Jefferson González', 'GONZALEZ', 'JEFFERSON', 0),
  ('fse-centro-2', 'Bryan Chicaiza', 'CHICAIZA', 'BRYAN', 0),
  ('wellbeing', 'Evelyn Revelo', 'REVELO', 'EVELYN', 0),
  ('fin-head', 'Alexandra Molina', 'MOLINA', 'ALEXANDRA', 0),
  ('ctrl-ar', 'Lorena Loaiza', 'LOAIZA', 'LORENA', 0),
  ('sdp', 'Luis Cepeda', 'CEPEDA', 'LUIS', 0),
  ('wh-lead', 'Flavio Acosta', 'ACOSTA', 'FLAVIO', 0),
  ('wh-coord', 'Christian Calapiña', 'CALAPINA', 'CHRISTIAN', 0),
  ('order-mgmt', 'Karen Albuja', 'ALBUJA', 'KAREN', 0),
  ('it-lead', 'Rafael Ortiz', 'ORTIZ', 'RAFAEL', 0),
  ('it-digital', 'Rafael Ortiz', 'ORTIZ', 'RAFAEL', 0);

INSERT INTO public.org_position_holders (position_id, user_id, display_name, sort)
SELECT p.id,
       (SELECT CASE WHEN count(*) = 1 THEN min(u.id) END
          FROM public.users u
         WHERE translate(upper(u.fullname), 'ÁÉÍÓÚÑÜ', 'AEIOUNU') LIKE '%' || h.surname || '%'
           AND translate(upper(u.fullname), 'ÁÉÍÓÚÑÜ', 'AEIOUNU') LIKE '%' || h.given || '%'),
       h.display_name, h.sort
  FROM seed_holders h
  JOIN public.org_positions p ON p.code = h.code
 WHERE NOT EXISTS (
   SELECT 1 FROM public.org_position_holders x WHERE x.position_id = p.id AND x.display_name = h.display_name
 );

COMMIT;
