-- Migration 352: re-normaliza bc_knowledge_matrix.supplier_code.
--
-- determinationPredictions.service guardaba el codigo con /D/g (quitaba la letra D, no los no-digitos).
-- La regla correcta: solo digitos, sin ceros a la izquierda (deja uno si es todo ceros); si no hay
-- digitos, el codigo tal cual. Si dos filas quedan con la misma clave, se conserva la mas reciente.

BEGIN;

CREATE TEMP TABLE knowledge_normalized ON COMMIT DROP AS
SELECT ctid AS row_id, business_case_id, equipment_id, item_type, created_at,
       CASE WHEN regexp_replace(supplier_code, '\D', '', 'g') = '' THEN btrim(supplier_code)
            ELSE regexp_replace(regexp_replace(supplier_code, '\D', '', 'g'), '^0+(?=\d)', '')
       END AS normalized
  FROM public.bc_knowledge_matrix;

-- Duplicados tras normalizar: se borra todo menos la fila mas reciente.
DELETE FROM public.bc_knowledge_matrix k
 USING (
   SELECT row_id, ROW_NUMBER() OVER (
            PARTITION BY business_case_id, equipment_id, item_type, normalized ORDER BY created_at DESC
          ) AS rn
     FROM knowledge_normalized
 ) d
 WHERE k.ctid = d.row_id AND d.rn > 1;

UPDATE public.bc_knowledge_matrix k
   SET supplier_code = n.normalized
  FROM knowledge_normalized n
 WHERE k.ctid = n.row_id AND k.supplier_code IS DISTINCT FROM n.normalized;

COMMIT;
