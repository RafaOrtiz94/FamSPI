/**
 * Expedientes persistentes para demostrar el flujo completo de viaticos.
 * Solo admite la base local famspi_staging; nunca puede ejecutarse contra Neon.
 * Es idempotente y reemplaza exclusivamente registros marcados [DEMO-VIATICOS].
 */
const { Client } = require("pg");

const MARKER = "[DEMO-VIATICOS]";

function localTarget() {
  const raw = process.env.STAGING_DATABASE_URL;
  if (!raw) throw new Error("Falta STAGING_DATABASE_URL");
  const target = new URL(raw);
  if (!["localhost", "127.0.0.1"].includes(target.hostname) || target.pathname !== "/famspi_staging") {
    throw new Error("Este seed solo se permite en localhost/famspi_staging");
  }
  return target;
}

async function main() {
  const target = localTarget();
  const client = new Client({ connectionString: target.toString(), ssl: false });
  await client.connect();
  await client.query("BEGIN");
  try {
    const users = await client.query(
      `SELECT id, username, email, role FROM users
        WHERE username = ANY($1::text[])`,
      [["prueba.comercial", "prueba.acp_comercial", "prueba.ing_servicio", "prueba.jefe_comercial", "prueba.talento_humano", "prueba.financiero", "prueba.jefe_financiero"]],
    );
    const byRole = Object.fromEntries(users.rows.map((u) => [u.role, u]));
    const byUsername = Object.fromEntries(users.rows.map((u) => [u.username, u]));
    for (const role of ["comercial", "jefe_comercial", "talento_humano", "financiero", "jefe_financiero"]) {
      if (!byRole[role]) throw new Error(`Falta la cuenta local prueba.${role}`);
    }
    for (const username of ["prueba.comercial", "prueba.acp_comercial", "prueba.ing_servicio"]) {
      if (!byUsername[username]) throw new Error(`Falta la cuenta local ${username}`);
    }

    // Restablece tambien la bandeja automatica del caso en vivo. La carga TXT
    // persiste aqui aunque el expediente sea reconstruido, y volveria a mostrar
    // o reasignar las facturas durante la presentacion.
    const clearedLiveInbox = await client.query(
      `DELETE FROM travel_allowance_invoice_inbox
        WHERE user_id = $1 AND source = 'txt'
          AND issue_date BETWEEN DATE '2026-09-01' AND DATE '2026-09-30'`,
      [byUsername["prueba.comercial"].id],
    );

    const old = await client.query("SELECT id, source_id FROM travel_allowances WHERE notes LIKE $1", [`${MARKER}%`]);
    const ids = old.rows.map((r) => r.id);
    const sourceIds = old.rows.map((r) => r.source_id).filter(Boolean);
    if (ids.length) {
      await client.query("DELETE FROM travel_allowance_segment_events WHERE segment_id IN (SELECT id FROM travel_allowance_segments WHERE allowance_id = ANY($1::bigint[]))", [ids]);
      await client.query("DELETE FROM travel_allowance_segments WHERE allowance_id = ANY($1::bigint[])", [ids]);
      await client.query("DELETE FROM travel_allowance_invoices WHERE allowance_id = ANY($1::bigint[])", [ids]);
      await client.query("DELETE FROM travel_allowances WHERE id = ANY($1::bigint[])", [ids]);
    }
    if (sourceIds.length) await client.query("DELETE FROM attendance_exceptions WHERE id = ANY($1::bigint[])", [sourceIds]);
    await client.query("DELETE FROM attendance_exceptions WHERE description LIKE $1", [`${MARKER}%`]);

    const talento = byRole.talento_humano;
    const financiero = byRole.financiero;
    const jefe = byRole.jefe_comercial;

    async function exit({ day, returnDay = null, city, category = "visita_cliente", personal = false }, requester) {
      const result = await client.query(
        `INSERT INTO attendance_exceptions
          (user_id, date, type, description, status, start_time, start_location, return_time, return_location,
           operational_scope, operational_category, operational_destination_label, operational_destination_city,
           uses_personal_vehicle, odometer_start_km, odometer_end_km)
         VALUES ($1, $2::date, 'operacion_campo', $3, 'COMPLETED', $2::date + time '07:30', 'Oficina Quito',
                 COALESCE($9::date, $2::date) + time '23:00', $4, NULL, $5, $4, $4, $6, $7, $8)
         RETURNING id`,
        [requester.id, day, `${MARKER} Presentacion - ${city}`, city, category, personal, personal ? 12400 : null, personal ? 12520 : null, returnDay],
      );
      return result.rows[0].id;
    }

    async function allowance(spec) {
      const requester = byUsername[spec.ownerUsername || "prueba.comercial"];
      const sourceId = await exit(spec, requester);
      const row = await client.query(
        `INSERT INTO travel_allowances
          (source_type, source_id, requester_email, requester_user_id, visit_date, city, status, amount,
           workflow_status, classification_completed, processing_state, notes,
           requires_finance_approval, requires_talento_approval, finance_approval_status, talento_approval_status,
           finance_approved_by_user_id, finance_approved_at, talento_approved_by_user_id, talento_approved_at,
           payment_date, payment_reference, km_reimbursement_amount, km_rate_applied, updated_at)
         VALUES ('operational_exit', $1, $2, $3, $4::date, $5, $6, $7, $8, true, $9, $10,
                 $11, $12, $13, $14, $15, $16, $17, $18, $19::date, $20, $21, $22, NOW()) RETURNING id`,
        [sourceId, requester.email, requester.id, spec.day, spec.city, spec.status, spec.amount, spec.workflow,
         spec.processing, `${MARKER} ${spec.code} - ${spec.label}`, spec.finance, spec.talento,
         spec.financeStatus, spec.talentoStatus, spec.financeStatus === "approved" ? financiero.id : null,
         spec.financeStatus === "approved" ? new Date() : null, spec.talentoStatus === "approved" ? talento.id : null,
         spec.talentoStatus === "approved" ? new Date() : null, spec.paymentDate || null, spec.paymentRef || null,
         spec.km || 0, spec.km ? 0.4 : null],
      );
      return row.rows[0].id;
    }

    async function invoice(allowanceId, n, mode, category, total, supplier) {
      const ruc = `17900${String(70000 + n).padStart(5, "0")}001`;
      await client.query(
        `INSERT INTO travel_allowance_invoices
          (allowance_id, supplier_ruc, supplier_name, issue_date, access_key, establishment, emission_point,
           sequential, subtotal, iva, total, category, category_source, allowed_category,
                 expense_mode, expense_mode_source, status, created_at, updated_at)
         VALUES ($1,$2,$3,(SELECT visit_date FROM travel_allowances WHERE id=$1),$4,'001','001',$5,$6,0,$6,$7,
                 'demo',true,$8,'demo','clasificada',NOW(),NOW())`,
        [allowanceId, ruc, supplier, `${String(n).padStart(10, "0")}123456789012345678901234567890123456789`, String(n).padStart(9, "0"), total, category, mode],
      );
    }

    async function segment(allowanceId, type, workflow, total, approvedBy = null) {
      await client.query(
        `INSERT INTO travel_allowance_segments
          (allowance_id, segment_type, workflow_status, submitted_at, review_started_at, approved_at,
           reviewed_by_user_id, approved_by_user_id, calculated_total, approved_total, created_at, updated_at)
         VALUES ($1,$2,$3,NOW(),CASE WHEN $4::bigint IS NULL THEN NULL ELSE NOW() END,
                 CASE WHEN $4::bigint IS NULL THEN NULL ELSE NOW() END,$4,$4,$5,$5,NOW(),NOW())`,
        [allowanceId, type, workflow, approvedBy, total],
      );
    }

    const specs = [
      { code:"AUG-01", label:"Historico cerrado", day:"2026-08-12", city:"Esmeraldas", status:"paid", amount:83.6, workflow:"cerrado", processing:"liquidado_total", finance:true, talento:true, financeStatus:"approved", talentoStatus:"approved", paymentDate:"2026-08-18", paymentRef:"DEMO-TRX-20260818" },
      { code:"AUG-02", label:"Historico pagado", day:"2026-08-21", city:"Otavalo", status:"paid", amount:36.9, workflow:"cierre_mixto_registrado", processing:"parcial", finance:true, talento:true, financeStatus:"approved", talentoStatus:"approved", paymentDate:"2026-08-27", paymentRef:"DEMO-TRX-20260827" },
      { code:"AUG-03", ownerUsername:"prueba.ing_servicio", label:"Revision mixta de servicio", day:"2026-08-26", city:"Tulcán", status:"pending", amount:57.4, workflow:"pendiente_aprobacion_mixta", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"pending" },
      { code:"SEP-LIVE-TXT", liveTxt:true, label:"PROCESAR EN VIVO - TXT SEPTIEMBRE 2026", day:"2026-09-01", returnDay:"2026-09-30", city:"Gira nacional demo TXT", status:"pending", amount:0, workflow:"enviado_por_completar", processing:"sin_procesar", finance:false, talento:false, financeStatus:"not_required", talentoStatus:"not_required" },
      { code:"SEP-01", ownerUsername:"prueba.acp_comercial", label:"Aprobado y listo para pago", day:"2026-09-08", city:"Puyo", status:"approved", amount:61.25, workflow:"aprobado_mixto", processing:"parcial", finance:true, talento:true, financeStatus:"approved", talentoStatus:"approved" },
      { code:"SEP-02", ownerUsername:"prueba.ing_servicio", label:"Talento aprobado; Finanzas pendiente", day:"2026-09-17", city:"Cuenca", status:"pending", amount:49.8, workflow:"pendiente_aprobacion_financiera", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"approved" },
      { code:"SEP-03", ownerUsername:"prueba.acp_comercial", label:"Revision mixta de ACP", day:"2026-09-24", city:"Azogues", status:"pending", amount:46.3, workflow:"pendiente_aprobacion_mixta", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"pending" },
      { code:"OCT-01", ownerUsername:"prueba.acp_comercial", label:"Revision paralela Talento y Finanzas", day:"2026-10-06", city:"Manta", status:"pending", amount:72.4, workflow:"pendiente_aprobacion_mixta", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"pending" },
      { code:"OCT-02", label:"Revision del jefe inmediato", day:"2026-10-15", city:"Loja", status:"pending", amount:44.1, workflow:"pendiente_revision", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"pending" },
      { code:"OCT-03", label:"Colaborador completa facturas", day:"2026-10-23", city:"Guayaquil", status:"pending", amount:29.75, workflow:"enviado_por_completar", processing:"sin_procesar", finance:true, talento:true, financeStatus:"pending", talentoStatus:"pending" },
      { code:"ROL-COL", label:"Accion del colaborador: completar expediente", day:"2026-11-01", city:"Cayambe", status:"pending", amount:33.2, workflow:"enviado_por_completar", processing:"sin_procesar", finance:true, talento:true, financeStatus:"pending", talentoStatus:"pending" },
      { code:"ROL-JEFE", label:"Accion del jefe comercial: aprobar salida", day:"2026-11-02", city:"Machachi", status:"pending", amount:41.6, workflow:"pendiente_revision", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"pending" },
      { code:"ROL-TH", ownerUsername:"prueba.ing_servicio", label:"Accion de Talento Humano: aprobar sin tarjeta", day:"2026-11-03", city:"Baños", status:"pending", amount:58.3, workflow:"pendiente_aprobacion_mixta", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"pending" },
      { code:"ROL-FIN", label:"Accion de financiero: aprobar con tarjeta", day:"2026-11-04", city:"Salcedo", status:"pending", amount:64.9, workflow:"pendiente_aprobacion_financiera", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"approved" },
      { code:"ROL-JFIN", label:"Accion del jefe financiero: pago mensual", day:"2026-11-05", city:"Quevedo", status:"pending", amount:52.7, workflow:"pendiente_aprobacion_financiera", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"approved" },
      { code:"01", label:"Colaborador completa facturas", day:"2026-11-03", city:"Ibarra", status:"pending", amount:31.5, workflow:"enviado_por_completar", processing:"sin_procesar", finance:true, talento:true, financeStatus:"pending", talentoStatus:"pending" },
      { code:"02", label:"Revision del jefe inmediato", day:"2026-11-04", city:"Latacunga", status:"pending", amount:27, workflow:"pendiente_revision", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"pending" },
      { code:"03", label:"Revision paralela Talento y Finanzas", day:"2026-11-05", city:"Ambato", status:"pending", amount:54.75, workflow:"pendiente_aprobacion_mixta", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"pending" },
      { code:"04", label:"Talento aprobado; Finanzas pendiente", day:"2026-11-06", city:"Riobamba", status:"pending", amount:42, workflow:"pendiente_aprobacion_financiera", processing:"parcial", finance:true, talento:true, financeStatus:"pending", talentoStatus:"approved" },
      { code:"05", label:"Aprobado y listo para pago", day:"2026-11-07", city:"Puyo", status:"approved", amount:68.4, workflow:"aprobado_mixto", processing:"parcial", finance:true, talento:true, financeStatus:"approved", talentoStatus:"approved", personal:true, km:48 },
      { code:"06", label:"Pagado; comprobante pendiente", day:"2026-11-08", city:"Tena", status:"paid", amount:39.8, workflow:"cierre_mixto_registrado", processing:"parcial", finance:true, talento:true, financeStatus:"approved", talentoStatus:"approved", paymentDate:"2026-11-10", paymentRef:"DEMO-TRX-20261110" },
      { code:"07", label:"Expediente cerrado", day:"2026-11-09", city:"Santo Domingo", status:"paid", amount:47.25, workflow:"cerrado", processing:"liquidado_total", finance:true, talento:true, financeStatus:"approved", talentoStatus:"approved", paymentDate:"2026-11-10", paymentRef:"DEMO-TRX-20261111" },
    ];
    const created = [];
    for (const spec of specs) {
      const id = await allowance(spec);
      const invoiceSeed = created.length + 1;
      if (!spec.liveTxt) {
        await invoice(id, 100 + invoiceSeed * 2, "without_card", "alimentacion", spec.amount > 20 ? 20 : spec.amount, "RESTAURANTE DEMOSTRACION S.A.");
        await invoice(id, 101 + invoiceSeed * 2, "with_card", "hospedaje", Math.max(7, spec.amount - 20), "HOTEL PRESENTACION CIA. LTDA.");
      }
      if (!spec.liveTxt && !["enviado_por_completar", "pendiente_revision"].includes(spec.workflow)) {
        await segment(id, "without_card", spec.talentoStatus === "approved" ? "aprobado" : "enviado", 20, spec.talentoStatus === "approved" ? talento.id : null);
        await segment(id, "with_card", spec.financeStatus === "approved" ? "liquidado" : "enviado", Math.max(7, spec.amount - 20), spec.financeStatus === "approved" ? financiero.id : null);
      }
      created.push({ expediente: `DEMO-${spec.code}`, id, etapa: spec.label, ciudad: spec.city });
    }

    // Caso negativo visible en asistencia: teletrabajo terminado, deliberadamente sin viatico.
    await exit({ day: "2026-11-10", city: "Domicilio", category: "teletrabajo" }, byUsername["prueba.comercial"]);
    await client.query("COMMIT");
    console.log(`Destino local: ${target.hostname}${target.pathname}`);
    console.table(created);
    console.log(`Bandeja TXT septiembre restablecida: ${clearedLiveInbox.rowCount} registro(s) eliminado(s).`);
    console.log("Control: teletrabajo creado sin expediente de viatico.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => { console.error("ERROR:", error.message); process.exit(1); });
