-- El id de mensaje de Gmail es distinto en cada buzón: si dos personas registran el mismo
-- correo, el proceso recibía la nota dos veces. La cabecera Message-ID (RFC 5322) es la misma
-- en todos los buzones y permite reutilizar la nota y el proceso ya elegidos.

ALTER TABLE public.gmail_context_communications
  ADD COLUMN IF NOT EXISTS rfc_message_id TEXT;

CREATE INDEX IF NOT EXISTS idx_gmail_context_communications_rfc_message
  ON public.gmail_context_communications (lower(rfc_message_id))
  WHERE rfc_message_id IS NOT NULL;
