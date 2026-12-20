-- Avances de tickets TI visibles para el solicitante: TI publica un avance (mensaje + % opcional).
-- El avance vive como evento 'progress' del historial; el ticket guarda el ultimo para mostrar la barra.
ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS progress_pct SMALLINT CHECK (progress_pct BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS last_progress_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_progress_note TEXT;

ALTER TABLE public.support_ticket_events
  ADD COLUMN IF NOT EXISTS progress_pct SMALLINT CHECK (progress_pct BETWEEN 0 AND 100);
