-- ADR-005 fase 3: egresos de Silver anulados despues de vincularse.
-- Sin despachar: se desvinculan solos (annul_handled_at). Ya despachados: alerta hasta que backoffice la resuelva.
ALTER TABLE public.erp_dispatch_docs ADD COLUMN IF NOT EXISTS annul_handled_at timestamptz;
ALTER TABLE public.erp_dispatch_docs ADD COLUMN IF NOT EXISTS annul_alert boolean NOT NULL DEFAULT false;
ALTER TABLE public.erp_dispatch_docs ADD COLUMN IF NOT EXISTS annul_resolution text;
ALTER TABLE public.erp_dispatch_docs ADD COLUMN IF NOT EXISTS annul_resolved_by integer;
ALTER TABLE public.erp_dispatch_docs ADD COLUMN IF NOT EXISTS annul_resolved_at timestamptz;
