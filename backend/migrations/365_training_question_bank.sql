-- F.ST-08: banco de preguntas por equipo y nivel (lo carga jefe_servicio).
-- El servicio también la crea al vuelo (ensureQuestionBankTable), igual que las demás tablas de entrenamiento.
CREATE SCHEMA IF NOT EXISTS servicio;
CREATE TABLE IF NOT EXISTS servicio.training_question_bank (
  id SERIAL PRIMARY KEY,
  equipment TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('basico', 'medio', 'avanzado')),
  question TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_training_question_bank_equipment_level
  ON servicio.training_question_bank (lower(equipment), level) WHERE active;
