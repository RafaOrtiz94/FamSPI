-- 354: El Blue Sheet pasa a ser UNO POR CLIENTE (cuenta), no uno por oportunidad.
-- opportunity_id queda como dato historico ("oportunidad de origen"), ya no es unico ni obligatorio.
-- Las tablas hijas siguen colgando de blue_sheet_id, no cambian.
-- Idempotente: se puede ejecutar mas de una vez.

BEGIN;

ALTER TABLE crm.crm_blue_sheets
  ADD COLUMN IF NOT EXISTS account_id uuid REFERENCES crm.crm_accounts(id);

-- 1. Backfill desde la oportunidad.
UPDATE crm.crm_blue_sheets bs
   SET account_id = o.account_id
  FROM crm.crm_opportunities o
 WHERE o.id = bs.opportunity_id AND bs.account_id IS NULL AND o.account_id IS NOT NULL;

-- 2. Si una cuenta tiene varios Blue Sheets vivos, queda el mas avanzado (luego el mas reciente);
--    los hijos de los demas se mueven al ganador y los demas se dan de baja (soft delete).
CREATE TEMP TABLE _bs_merge ON COMMIT DROP AS
WITH ranked AS (
  SELECT id, account_id,
         ROW_NUMBER() OVER (
           PARTITION BY account_id
           ORDER BY CASE status WHEN 'approved' THEN 1 WHEN 'ready_for_review' THEN 2 WHEN 'observed' THEN 3
                                WHEN 'needs_update' THEN 4 WHEN 'in_progress' THEN 5 ELSE 6 END,
                    updated_at DESC NULLS LAST
         ) AS rn
    FROM crm.crm_blue_sheets
   WHERE deleted_at IS NULL AND account_id IS NOT NULL
)
SELECT l.id AS loser_id, w.id AS winner_id
  FROM ranked l JOIN ranked w ON w.account_id = l.account_id AND w.rn = 1
 WHERE l.rn > 1;

-- Respuestas de scorecard: solo las de criterios que el ganador no tenga (UNIQUE blue_sheet_id+criterion_id).
UPDATE crm.crm_scorecard_answers sa SET blue_sheet_id = m.winner_id
  FROM _bs_merge m
 WHERE sa.blue_sheet_id = m.loser_id
   AND NOT EXISTS (SELECT 1 FROM crm.crm_scorecard_answers x WHERE x.blue_sheet_id = m.winner_id AND x.criterion_id = sa.criterion_id);

DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT table_name FROM information_schema.columns
     WHERE table_schema = 'crm' AND column_name = 'blue_sheet_id'
       AND table_name NOT IN ('crm_scorecard_answers', 'crm_blue_sheet_versions')
  LOOP
    EXECUTE format(
      'UPDATE crm.%I c SET blue_sheet_id = m.winner_id FROM _bs_merge m WHERE c.blue_sheet_id = m.loser_id', t);
  END LOOP;
END $$;

UPDATE crm.crm_blue_sheets bs SET deleted_at = now(), updated_at = now()
  FROM _bs_merge m WHERE bs.id = m.loser_id;

-- 3. Blue Sheets sin cliente ya no tienen sentido: se dan de baja.
UPDATE crm.crm_blue_sheets SET deleted_at = now(), updated_at = now()
 WHERE account_id IS NULL AND deleted_at IS NULL;

-- 4. Restricciones nuevas.
ALTER TABLE crm.crm_blue_sheets DROP CONSTRAINT IF EXISTS crm_blue_sheets_opportunity_id_key;
ALTER TABLE crm.crm_blue_sheets ALTER COLUMN opportunity_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_crm_blue_sheets_account_active
  ON crm.crm_blue_sheets (account_id) WHERE deleted_at IS NULL;

COMMENT ON COLUMN crm.crm_blue_sheets.account_id IS 'Cliente dueno del Blue Sheet (uno vivo por cuenta).';
COMMENT ON COLUMN crm.crm_blue_sheets.opportunity_id IS 'Oportunidad desde la que se inicio (historico, opcional).';

COMMIT;
