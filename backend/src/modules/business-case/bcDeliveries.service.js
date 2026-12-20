const db = require('../../config/db');
const logger = require('../../config/logger');

/**
 * BC Deliveries Service
 * Manages Business Case delivery information
 */

// "Determinacion efectiva" no se elige dos veces: si Datos generales tiene objeto de
// contrato, manda el (DETERMINACION EFECTIVA => true, cualquier otro => false). Sin objeto
// de contrato vale lo que se marco en Requerimiento. La hoja y el motor leen bc_deliveries.
const CONTRACT_TYPE_SQL = `NULLIF(UPPER(TRIM(COALESCE(
  e.modern_bc_metadata->'general_data'->>'contract_object_type',
  e.modern_bc_metadata->>'contract_object_type'))), '')`;

async function createDeliveries(businessCaseId, data) {
    const { delivery_type, effective_determination } = data;
    // Solo cuenta con entrega parcial por tiempo; en otro tipo se limpia.
    const partialCount = Number.parseInt(data.partial_deliveries, 10);
    const partial_deliveries = delivery_type === 'partial_time' && partialCount >= 1 ? partialCount : null;

    const query = `
    INSERT INTO bc_deliveries (
      business_case_id,
      delivery_type,
      effective_determination,
      partial_deliveries
    )
    SELECT $1::uuid, $2,
           CASE WHEN ct.contract_type IS NULL THEN $3::boolean
                ELSE ct.contract_type = 'DETERMINACION EFECTIVA' END,
           $4::integer
      FROM (SELECT (SELECT ${CONTRACT_TYPE_SQL} FROM equipment_purchase_requests e WHERE e.id = $1) AS contract_type) ct
    ON CONFLICT (business_case_id)
    DO UPDATE SET
      delivery_type = EXCLUDED.delivery_type,
      effective_determination = EXCLUDED.effective_determination,
      partial_deliveries = EXCLUDED.partial_deliveries,
      updated_at = now()
    RETURNING *;
  `;

    const { rows } = await db.query(query, [
        businessCaseId,
        delivery_type,
        effective_determination,
        partial_deliveries
    ]);

    return rows[0];
}

// Tras guardar Datos generales: alinea una fila de entregas ya existente con el objeto de contrato.
async function syncEffectiveDeterminationFromContract(businessCaseId) {
    const { rows } = await db.query(
        `UPDATE bc_deliveries d
            SET effective_determination = (${CONTRACT_TYPE_SQL} = 'DETERMINACION EFECTIVA'),
                updated_at = now()
           FROM equipment_purchase_requests e
          WHERE e.id = d.business_case_id
            AND d.business_case_id = $1
            AND ${CONTRACT_TYPE_SQL} IS NOT NULL
            AND d.effective_determination IS DISTINCT FROM (${CONTRACT_TYPE_SQL} = 'DETERMINACION EFECTIVA')
        RETURNING d.effective_determination`,
        [businessCaseId]
    );
    return rows[0] || null;
}

async function getDeliveries(businessCaseId) {
    const { rows } = await db.query(
        'SELECT * FROM bc_deliveries WHERE business_case_id = $1',
        [businessCaseId]
    );
    return rows[0] || null;
}

async function updateDeliveries(businessCaseId, data) {
    return createDeliveries(businessCaseId, data); // Uses UPSERT
}

async function deleteDeliveries(businessCaseId) {
    const { rowCount } = await db.query(
        'DELETE FROM bc_deliveries WHERE business_case_id = $1',
        [businessCaseId]
    );
    return rowCount > 0;
}

module.exports = {
    createDeliveries,
    getDeliveries,
    syncEffectiveDeterminationFromContract,
    updateDeliveries,
    deleteDeliveries
};
