/*
 * Backfill idempotente: Business Case factibles cuya oferta quedo sin pasar a compras.
 *  1. BC factible sin expediente de compras (la factibilidad la decidio alguien que no era ACP):
 *     se crea el expediente a nombre de quien decidio la factibilidad.
 *  2. BC con expediente y oferta enviada que no avanzo (expediente creado despues del envio,
 *     ofertas por equipo, expediente en pending_backoffice): el expediente pasa a "Oferta enviada".
 * Las nuevas ya se sincronizan solas.
 *
 * Uso:
 *   node scripts/backfill_bc_offer_purchase_handoff.js --dry-run
 *   node scripts/backfill_bc_offer_purchase_handoff.js --apply
 *   --as <correo>: usuario a usar cuando el decisor no existe (staging saneado: prueba.jefe_comercial@staging.invalid)
 */
const db = require("../src/config/db");
const { ensurePurchaseWorkspaceForFeasibleBusinessCase } = require("../src/modules/business-case/businessCasePurchaseHandoff.service");
const { syncSentOffersToLinkedPurchases } = require("../src/modules/business-case/businessCaseOffer.service");

const APPLY = process.argv.includes("--apply");
const AS_INDEX = process.argv.indexOf("--as");
const AS_EMAIL = AS_INDEX > 0 ? process.argv[AS_INDEX + 1] : null;

async function processRow(row, user, summary) {
  const label = `${row.id} ${row.bc_purchase_type} "${row.client_name}"`;
  if (!row.has_purchase) {
    if (!user) {
      summary.skipped += 1;
      console.log(`OMITIDO sin usuario decisor: ${label}`);
      return;
    }
    console.log(`CREAR expediente (${user.email}): ${label}`);
    if (APPLY) console.log("   ->", JSON.stringify(await ensurePurchaseWorkspaceForFeasibleBusinessCase({ businessCaseId: row.id, user })));
    summary.created += 1;
  } else if (row.has_sent_offer) {
    console.log(`SINCRONIZAR oferta enviada: ${label}`);
    if (APPLY) await syncSentOffersToLinkedPurchases(row.id, user);
    summary.synced += 1;
  }
}

async function main() {
  let fallbackUser = null;
  if (AS_EMAIL) {
    const { rows } = await db.query("SELECT id, email, role FROM users WHERE lower(email) = lower($1)", [AS_EMAIL]);
    if (!rows[0]) throw new Error(`Usuario --as no encontrado: ${AS_EMAIL}`);
    fallbackUser = { ...rows[0], roles: [rows[0].role] };
  }

  const { rows } = await db.query(
    `SELECT bc.id, bc.client_name, bc.bc_purchase_type,
            u.id AS user_id, u.email, u.role,
            EXISTS (SELECT 1 FROM private_purchase_requests p WHERE p.business_case_id = bc.id)
              OR EXISTS (SELECT 1 FROM equipment_purchase_requests x
                          WHERE (x.business_case_id = bc.id OR x.extra->>'business_case_id' = bc.id::text)
                            AND COALESCE(x.request_type, 'purchase') <> 'business_case') AS has_purchase,
            EXISTS (SELECT 1 FROM bc_offer_versions o WHERE o.business_case_id = bc.id AND o.status = 'sent') AS has_sent_offer
       FROM equipment_purchase_requests bc
       LEFT JOIN users u ON lower(u.email) = lower(bc.modern_bc_metadata->'feasibility'->'decision'->>'decided_by_email')
      WHERE COALESCE(bc.request_type, 'purchase') = 'business_case'
        AND bc.bc_stage = 'factible'
        AND (bc.modern_bc_metadata->'feasibility'->'decision'->>'is_feasible')::boolean IS TRUE
      ORDER BY bc.created_at`,
  );

  const summary = { created: 0, synced: 0, skipped: 0, failed: 0 };
  for (const row of rows) {
    const user = row.user_id ? { id: row.user_id, email: row.email, role: row.role, roles: [row.role] } : fallbackUser;
    try {
      await processRow(row, user, summary);
    } catch (error) {
      summary.failed += 1;
      console.log(`   FALLO ${row.id}: ${error.message}`);
    }
  }
  return summary;
}

main()
  .then((summary) => {
    console.log(APPLY ? "APLICADO" : "SIMULACION (usa --apply para escribir)");
    console.log(`Expedientes creados: ${summary.created} | ofertas sincronizadas: ${summary.synced} | omitidos: ${summary.skipped} | fallidos: ${summary.failed}`);
  })
  .catch((err) => { console.error("FALLO:", err.message); process.exitCode = 1; })
  .finally(() => setTimeout(() => process.exit(), 200));
