-- Privacidad en el chat del proceso: una nota o correo puede ser visible para todos los
-- participantes (visibility='all', comportamiento previo) o solo para su autor y las personas
-- elegidas (visibility='restricted' + visible_to_user_ids). Se fija al crear la nota: la tabla
-- es append-only y la privacidad tampoco se edita despues.
-- ADD COLUMN con DEFAULT no dispara el trigger BEFORE UPDATE de append-only.
ALTER TABLE public.process_notes
  ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS visible_to_user_ids INTEGER[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'process_notes_visibility_check') THEN
    ALTER TABLE public.process_notes
      ADD CONSTRAINT process_notes_visibility_check CHECK (visibility IN ('all', 'restricted'));
  END IF;
END $$;
