-- ADR-005: egresos (salidas SA) de Oracle Silver que envia el agente, para cotejarlos con los pedidos de consumibles.
-- Copia de solo lectura; corte 2026-12-10 (sin historico). Fase 1: solo se coteja, no se vincula.
CREATE TABLE IF NOT EXISTS public.erp_dispatch_docs (
  id                 bigserial PRIMARY KEY,
  source_key         text NOT NULL UNIQUE,          -- FAMP|001|SA|16060
  company            text NOT NULL,
  office             text NOT NULL,
  doc_type           text NOT NULL,
  doc_number         text NOT NULL,
  doc_date           timestamptz NOT NULL,
  status             text NOT NULL,                 -- VG vigente / AN anulado (Silver)
  transaction_code   text,
  client_silver_id   text,
  client_ruc         text,
  invoice_number     text,
  observation        text,
  transformation_ref text,
  annulled_at        timestamptz,
  first_seen_at      timestamptz NOT NULL DEFAULT now(),
  last_seen_at       timestamptz NOT NULL DEFAULT now(),
  match_status       text NOT NULL DEFAULT 'pending_review',
  match_reasons      jsonb NOT NULL DEFAULT '[]'::jsonb,
  match_file_id      uuid,
  match_order_id     bigint,
  matched_at         timestamptz,
  dispatch_batch_id  uuid,
  linked_by          integer,
  linked_at          timestamptz,
  ignored_reason     text,
  ignored_by         integer,
  ignored_at         timestamptz
);
CREATE INDEX IF NOT EXISTS idx_erp_dispatch_docs_status ON public.erp_dispatch_docs (match_status, doc_date DESC);
CREATE INDEX IF NOT EXISTS idx_erp_dispatch_docs_ruc ON public.erp_dispatch_docs (client_ruc);

-- Una fila por linea y lote del egreso.
CREATE TABLE IF NOT EXISTS public.erp_dispatch_doc_lines (
  id                    bigserial PRIMARY KEY,
  doc_id                bigint NOT NULL REFERENCES public.erp_dispatch_docs(id) ON DELETE CASCADE,
  dtmv_id               bigint NOT NULL,
  product_code          text NOT NULL,
  quantity              numeric(18,3) NOT NULL,
  unit                  text,
  warehouse             text,
  lot                   text,
  expires_at            date,
  catalog_consumable_id integer,
  base_units            numeric(18,3)
);
CREATE INDEX IF NOT EXISTS idx_erp_dispatch_doc_lines_doc ON public.erp_dispatch_doc_lines (doc_id);

-- Estado de la ultima sincronizacion de egresos (una fila).
CREATE TABLE IF NOT EXISTS public.erp_dispatch_sync_state (
  id          integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  synced_at   timestamptz NOT NULL,
  agent       text,
  received    integer NOT NULL DEFAULT 0,
  result      jsonb
);
