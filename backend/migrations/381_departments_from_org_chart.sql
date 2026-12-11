
.-- El organigrama (org_areas / org_positions / org_position_holders) es la fuente de verdad.
-- departments queda como espejo de org_areas (nombres en inglés) + "General Management" para el
-- cargo raíz. Los códigos existentes se conservan: permisos los usa como rol candidato y van en el JWT.
-- sync_departments_from_org() se llama aquí y cada vez que se edita el organigrama. Idempotente.
BEGIN;

ALTER TABLE public.departments
  ADD COLUMN IF NOT EXISTS org_area_id INTEGER UNIQUE REFERENCES public.org_areas(id) ON DELETE SET NULL;

-- Enlace inicial de los departamentos existentes con su área del organigrama.
UPDATE public.departments d SET org_area_id = a.id
  FROM public.org_areas a
 WHERE d.org_area_id IS NULL
   AND (d.code, a.code) IN (('comercial','commercial'), ('servicio','service'), ('it','it'),
                            ('CAL','quality'), ('finanzas','finance'))
   AND NOT EXISTS (SELECT 1 FROM public.departments x WHERE x.org_area_id = a.id);

CREATE OR REPLACE FUNCTION public.sync_departments_from_org() RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  -- 1. Un departamento activo por área, con el nombre en inglés del organigrama.
  INSERT INTO public.departments (code, name, status, org_area_id, created_at, updated_at)
  SELECT COALESCE(a.code, 'area-' || a.id), a.name, 'active', a.id, now(), now()
    FROM public.org_areas a
   WHERE NOT EXISTS (SELECT 1 FROM public.departments d WHERE d.org_area_id = a.id)
  ON CONFLICT (code) DO NOTHING;

  UPDATE public.departments d
     SET name = a.name, status = 'active', updated_at = now()
    FROM public.org_areas a
   WHERE d.org_area_id = a.id
     AND (d.name IS DISTINCT FROM a.name OR d.status IS DISTINCT FROM 'active');

  UPDATE public.departments
     SET name = 'General Management', status = 'active', updated_at = now()
   WHERE code = 'gerencia' AND (name <> 'General Management' OR status <> 'active');

  -- Departamentos que ya no son un área del organigrama: inactivos (se conservan por historial).
  UPDATE public.departments
     SET status = 'inactive', updated_at = now()
   WHERE org_area_id IS NULL AND code <> 'gerencia' AND status = 'active';

  -- 2. Cada persona con cargo en el organigrama: departamento, área y cargo (en inglés).
  --    Si ocupa varios cargos manda el más alto (raíz primero).
  CREATE TEMP TABLE IF NOT EXISTS _org_sync (user_id INT PRIMARY KEY, department_id INT, area TEXT, cargo TEXT) ON COMMIT DROP;
  TRUNCATE _org_sync;
  INSERT INTO _org_sync
  SELECT DISTINCT ON (h.user_id)
         h.user_id,
         COALESCE(d.id, (SELECT g.id FROM public.departments g WHERE g.code = 'gerencia')),
         COALESCE(a.name, 'General Management'),
         p.title
    FROM public.org_position_holders h
    JOIN public.org_positions p ON p.id = h.position_id
    LEFT JOIN public.org_areas a ON a.id = p.area_id
    LEFT JOIN public.departments d ON d.org_area_id = a.id
   WHERE h.user_id IS NOT NULL
   ORDER BY h.user_id, (p.parent_id IS NULL) DESC, h.sort, p.id;

  UPDATE public.users u SET department_id = s.department_id, updated_at = now()
    FROM _org_sync s
   WHERE u.id = s.user_id AND u.department_id IS DISTINCT FROM s.department_id;

  UPDATE public.collaborator_profiles cp
     SET profile = jsonb_set(COALESCE(cp.profile, '{}'::jsonb), '{laboral}',
                             COALESCE(cp.profile->'laboral', '{}'::jsonb)
                               || jsonb_build_object('area', s.area, 'cargo', s.cargo),
                             true),
         updated_at = now()
    FROM _org_sync s
   WHERE cp.user_id = s.user_id
     AND (cp.profile->'laboral'->>'area' IS DISTINCT FROM s.area
          OR cp.profile->'laboral'->>'cargo' IS DISTINCT FROM s.cargo);
END;
$$;

SELECT public.sync_departments_from_org();

COMMIT;
