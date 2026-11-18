// E2E local: plazo semanal (domingo 23:59), reapertura por Talento Humano, verificacion SRI en la cola de Talento
// y RIDE de facturas dentro del PDF del expediente. Datos sinteticos propios; se limpian al final.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test, expect } = require("@playwright/test");
const { Pool } = require("../../backend/node_modules/pg");
const { PDFDocument } = require("../../backend/node_modules/pdf-lib");
const { loginAs } = require("./helpers/session");

const API = "http://localhost:8090/api/v1";
const passwordFile = `${process.env.LOCALAPPDATA || ""}/FamSPI-staging/db_password.txt`;
const RUNNER = process.env.VIATICOS_EXPIRY_RUNNER || path.resolve(__dirname, "../../backend/scripts/staging/run_viaticos_weekly_expiry.js");
const label = `E2E semanal ${Date.now()}`;
const KEY = "9".repeat(49);
let pool;
let comercial;
const created = { exits: [], allowances: [] };
let mantaInvoiceId = null;
let mantaBackup = null;

const AUTH_XML = `<autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${KEY}</numeroAutorizacion><fechaAutorizacion>2026-11-03T13:10:00-05:00</fechaAutorizacion><ambiente>PRODUCCIÓN</ambiente><comprobante><![CDATA[<?xml version="1.0"?><factura id="comprobante"><infoTributaria><ambiente>2</ambiente><razonSocial>HOTEL E2E S.A.</razonSocial><nombreComercial>Hotel E2E</nombreComercial><ruc>1790000000001</ruc><claveAcceso>${KEY}</claveAcceso><codDoc>01</codDoc><estab>001</estab><ptoEmi>002</ptoEmi><secuencial>000000123</secuencial><dirMatriz>Av. Amazonas y Colon, Quito</dirMatriz></infoTributaria><infoFactura><fechaEmision>03/11/2026</fechaEmision><dirEstablecimiento>Ambato centro</dirEstablecimiento><obligadoContabilidad>SI</obligadoContabilidad><razonSocialComprador>PRUEBA COMERCIAL</razonSocialComprador><identificacionComprador>1799999999</identificacionComprador><totalSinImpuestos>40.00</totalSinImpuestos><totalDescuento>0.00</totalDescuento><totalConImpuestos><totalImpuesto><codigo>2</codigo><codigoPorcentaje>4</codigoPorcentaje><baseImponible>40.00</baseImponible><valor>6.00</valor></totalImpuesto></totalConImpuestos><propina>0.00</propina><importeTotal>46.00</importeTotal><pagos><pago><formaPago>19</formaPago><total>46.00</total></pago></pagos></infoFactura><detalles><detalle><codigoPrincipal>HAB</codigoPrincipal><descripcion>Habitacion sencilla 1 noche</descripcion><cantidad>1</cantidad><precioUnitario>35.00</precioUnitario><descuento>0</descuento><precioTotalSinImpuesto>35.00</precioTotalSinImpuesto></detalle><detalle><codigoPrincipal>DES</codigoPrincipal><descripcion>Desayuno</descripcion><cantidad>1</cantidad><precioUnitario>5.00</precioUnitario><descuento>0</descuento><precioTotalSinImpuesto>5.00</precioTotalSinImpuesto></detalle></detalles><infoAdicional><campoAdicional nombre="Email">e2e@example.invalid</campoAdicional></infoAdicional></factura>]]></comprobante></autorizacion>`;

async function api(page, method, url, body, { raw = false } = {}) {
  return page.evaluate(async ({ API, method, url, body, raw }) => {
    const res = await fetch(`${API}${url}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
        "x-refresh-token": localStorage.getItem("refreshToken") || "",
        "x-app-path": "/dashboard/finanzas/viaticos",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (raw) {
      const buf = new Uint8Array(await res.arrayBuffer());
      return { status: res.status, bytes: Array.from(buf) };
    }
    let json = null;
    try { json = await res.json(); } catch (_e) { /* sin cuerpo */ }
    return { status: res.status, json };
  }, { API, method, url, body, raw });
}

async function seedExit({ start, end, deadline }) {
  const date = start.slice(0, 10);
  const { rows: [exit] } = await pool.query(
    `INSERT INTO attendance_exceptions (user_id, date, type, description, status, start_time, start_location, return_time, return_location, operational_scope, operational_category, operational_destination_label, operational_destination_city)
     VALUES ($1, $2::date, 'operacion_campo', $3, 'COMPLETED', $4::timestamptz, 'Ambato', $5::timestamptz, 'Ambato', 'oficina', 'operacional', $3, 'Ambato') RETURNING id`,
    [comercial.id, date, label, start, end]
  );
  const { rows: [allowance] } = await pool.query(
    `INSERT INTO travel_allowances (source_type, source_id, requester_email, requester_user_id, visit_date, city, status, workflow_status, classification_completed, processing_state, km_reimbursement_amount, submission_deadline_at)
     VALUES ('operational_exit', $1, $2, $3, $4::date, 'Ambato', 'pending', 'borrador', TRUE, 'sin_procesar', 15, $5::timestamptz) RETURNING id`,
    [exit.id, comercial.email, comercial.id, date, deadline]
  );
  created.exits.push(exit.id);
  created.allowances.push(allowance.id);
  return Number(allowance.id);
}

test.beforeAll(async () => {
  if (process.env.CI || !fs.existsSync(passwordFile) || !RUNNER) test.skip(true, "Requiere la base de staging local.");
  pool = new Pool({ host: "localhost", port: 5544, user: "famspi_staging", password: fs.readFileSync(passwordFile, "utf8").trim(), database: "famspi_staging", ssl: false });
  ({ rows: [comercial] } = await pool.query("SELECT id, email FROM users WHERE email = 'prueba.comercial@staging.invalid'"));
});

test.afterAll(async () => {
  if (!pool) return;
  if (mantaBackup) {
    await pool.query("DELETE FROM travel_allowance_invoice_lines WHERE invoice_id = $1", [mantaInvoiceId]);
    await pool.query(
      `UPDATE travel_allowance_invoices SET buyer_id = $2, authorization_date = $3, sri_enrichment_status = $4, xml_original = $5, expense_mode = $6, category = $7 WHERE id = $1`,
      [mantaInvoiceId, mantaBackup.buyer_id, mantaBackup.authorization_date, mantaBackup.sri_enrichment_status, mantaBackup.xml_original, mantaBackup.expense_mode, mantaBackup.category]
    );
  }
  if (created.allowances.length) {
    await pool.query("DELETE FROM travel_allowance_invoices WHERE allowance_id = ANY($1::bigint[])", [created.allowances]);
    await pool.query("DELETE FROM travel_allowance_segment_events WHERE allowance_id = ANY($1::bigint[])", [created.allowances]).catch(() => {});
    await pool.query("DELETE FROM travel_allowance_segments WHERE allowance_id = ANY($1::bigint[])", [created.allowances]).catch(() => {});
    await pool.query("DELETE FROM travel_allowances WHERE id = ANY($1::bigint[])", [created.allowances]);
    await pool.query("DELETE FROM attendance_exceptions WHERE id = ANY($1::int[])", [created.exits]);
  }
  await pool.end();
});

test("el plazo es el domingo 23:59 Ecuador de la semana del regreso", async () => {
  // Viaje sabado 7 -> martes 10 nov 2026: vence el domingo 15 nov 23:59:59 -05.
  const { rows: [r] } = await pool.query(
    `SELECT (((date_trunc('week', ($1::timestamptz) AT TIME ZONE 'America/Guayaquil')::date + 6) + TIME '23:59:59') AT TIME ZONE 'America/Guayaquil') AS d`,
    ["2026-11-10T22:00:00-05:00"]
  );
  expect(new Date(r.d).toISOString()).toBe("2026-11-16T04:59:59.000Z");
  // Regreso domingo 23:30 -> vence ese mismo domingo.
  const { rows: [s] } = await pool.query(
    `SELECT (((date_trunc('week', ($1::timestamptz) AT TIME ZONE 'America/Guayaquil')::date + 6) + TIME '23:59:59') AT TIME ZONE 'America/Guayaquil') AS d`,
    ["2026-11-08T23:30:00-05:00"]
  );
  expect(new Date(s.d).toISOString()).toBe("2026-11-09T04:59:59.000Z");
});

test("vencido: no se puede enviar, el job lo vence y TH lo reabre una sola vez", async ({ page }) => {
  const overdue = await seedExit({ start: "2026-11-03T08:00:00-05:00", end: "2026-11-03T19:00:00-05:00", deadline: "2026-11-08T23:59:59-05:00" });

  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  const submit = await api(page, "POST", "/viaticos/submit-month", { allowance_ids: [overdue] });
  console.log("envio fuera de plazo:", submit.status, submit.json?.message);
  expect(submit.status).toBe(409);

  const out = execFileSync("node", [RUNNER], { encoding: "utf8" });
  console.log("corte semanal:", out.trim().split("\n").pop());
  const { rows: [after] } = await pool.query("SELECT workflow_status, processing_state, km_reimbursement_amount FROM travel_allowances WHERE id = $1", [overdue]);
  expect(after.workflow_status).toBe("vencido");
  expect(Number(after.km_reimbursement_amount)).toBe(0);

  const denied = await api(page, "POST", `/viaticos/${overdue}/reopen-expired`, { reason: "Intento del colaborador" });
  expect(denied.status).toBe(403);

  await page.evaluate(() => localStorage.clear());
  await loginAs(page, "talento_humano");
  await page.goto("/dashboard/finanzas/viaticos");
  await expect(page.getByRole("heading", { name: /Viaticos vencidos/ })).toBeVisible({ timeout: 30000 });
  const list = await api(page, "GET", "/viaticos/expired");
  expect(list.json.data.some((row) => Number(row.id) === overdue)).toBe(true);

  const reopened = await api(page, "POST", `/viaticos/${overdue}/reopen-expired`, { reason: "El SRI autorizo la factura del hotel tarde" });
  console.log("reapertura:", reopened.status, reopened.json?.data?.workflow_status, reopened.json?.data?.submission_deadline_at);
  expect(reopened.status).toBe(200);
  expect(reopened.json.data.workflow_status).toBe("borrador");
  expect(new Date(reopened.json.data.submission_deadline_at).getTime()).toBeGreaterThan(Date.now());

  await pool.query("UPDATE travel_allowances SET workflow_status = 'vencido' WHERE id = $1", [overdue]);
  const second = await api(page, "POST", `/viaticos/${overdue}/reopen-expired`, { reason: "Segundo intento de reapertura" });
  console.log("segunda reapertura:", second.status, second.json?.message);
  expect(second.status).toBe(409);
});

test("salida dentro de plazo se envia normalmente", async ({ page }) => {
  const onTime = await seedExit({ start: "2026-11-10T08:00:00-05:00", end: "2026-11-10T18:00:00-05:00", deadline: "2026-11-15T23:59:59-05:00" });
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  const submit = await api(page, "POST", "/viaticos/submit-month", { allowance_ids: [onTime] });
  console.log("envio en plazo:", submit.status, submit.json?.message || "");
  expect(submit.status).toBe(200);
});

test("Talento Humano ve la verificacion SRI de la factura", async ({ page }) => {
  const { rows: [inv] } = await pool.query(
    `SELECT i.* FROM travel_allowance_invoices i JOIN travel_allowances ta ON ta.id = i.allowance_id
      WHERE ta.city = 'Manta' AND i.access_key IS NOT NULL ORDER BY i.id LIMIT 1`
  );
  test.skip(!inv, "Sin factura demo en Manta (ejecuta seed_viaticos_demo.js)");
  mantaInvoiceId = inv.id;
  mantaBackup = inv;
  await pool.query(
    `UPDATE travel_allowance_invoices SET buyer_id = '0000000000', authorization_date = issue_date + TIME '12:00', sri_enrichment_status = 'enriched',
            expense_mode = 'without_card', category = 'alimentacion' WHERE id = $1`,
    [inv.id]
  );
  await pool.query(
    `INSERT INTO travel_allowance_invoice_lines (invoice_id, line_number, description, quantity, unit_price, subtotal, suggested_category)
     VALUES ($1, 1, 'Habitacion doble E2E', 1, 30, 30, 'hospedaje'), ($1, 2, 'Agua', 1, 1, 1, 'alimentacion')
     ON CONFLICT DO NOTHING`,
    [inv.id]
  );
  await loginAs(page, "talento_humano");
  await page.goto("/dashboard/finanzas/viaticos");
  const res = await api(page, "GET", `/viaticos/${inv.allowance_id}/invoices`);
  const checks = res.json.data.find((row) => Number(row.id) === Number(inv.id))?.sri_checks;
  console.log("sri_checks:", JSON.stringify(checks));
  expect(checks.sri_authorized).toBe(true);
  expect(checks.buyer_matches).not.toBe(true); // comprador distinto (o perfil sin cedula)
  expect(checks.category_matches_detail).toBe(false); // declarado alimentacion, detalle dice hospedaje

  await page.getByRole("button", { name: /Octubre de 2026.*expediente/i }).click();
  await page.getByRole("button", { name: /Prueba acp comercial/ }).click();
  await page.getByRole("button", { name: /Octubre/ }).last().click();
  await page.getByRole("button", { name: /Facturas/ }).first().click().catch(() => {});
  const box = page.getByLabel("Verificacion SRI").first();
  await expect(box).toBeVisible({ timeout: 15000 });
  await expect(box).toContainText("Detalle sugiere hospedaje");
  await box.getByText(/Ver detalle de la factura/).click();
  await expect(box).toContainText("Habitacion doble E2E");
  await page.screenshot({ path: path.join(__dirname, ".results", "th-verificacion-sri.png") });
});

test("el PDF del expediente incluye el RIDE de cada factura SRI", async ({ page }) => {
  const allowanceId = await seedExit({ start: "2026-11-03T08:00:00-05:00", end: "2026-11-04T19:00:00-05:00", deadline: "2026-11-15T23:59:59-05:00" });
  await pool.query(
    `INSERT INTO travel_allowance_invoices (allowance_id, supplier_ruc, supplier_name, issue_date, access_key, establishment, emission_point, sequential,
       subtotal, iva, total, category, status, document_type, xml_original, authorization_number, authorization_date, buyer_id, sri_enrichment_status, xml_source)
     VALUES ($1, '1790000000001', 'HOTEL E2E S.A.', '2026-11-03', $2::text, '001', '002', '000000123', 40, 6, 46, 'hospedaje', 'clasificada', 'factura_sri',
       $3, $2::text, '2026-11-03T13:10:00-05:00', '1799999999', 'enriched', 'sri_service')`,
    [allowanceId, KEY, AUTH_XML]
  );
  const { rows: [inv] } = await pool.query("SELECT id FROM travel_allowance_invoices WHERE access_key = $1", [KEY]);
  await pool.query(
    `INSERT INTO travel_allowance_invoice_lines (invoice_id, line_number, main_code, description, quantity, unit_price, discount, subtotal)
     VALUES ($1, 1, 'HAB', 'Habitacion sencilla 1 noche', 1, 35, 0, 35), ($1, 2, 'DES', 'Desayuno', 1, 5, 0, 5)`,
    [inv.id]
  );
  await loginAs(page, "financiero");
  await page.goto("/dashboard/finanzas/viaticos");
  const res = await api(page, "POST", "/viaticos/month-report/pdf", { allowance_ids: [allowanceId] }, { raw: true });
  expect(res.status).toBe(200);
  const bytes = Buffer.from(res.bytes);
  const outFile = path.join(__dirname, ".results", "expediente-con-ride.pdf");
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, bytes);
  const doc = await PDFDocument.load(bytes);
  console.log("paginas PDF:", doc.getPageCount(), "->", outFile);
  expect(doc.getPageCount()).toBeGreaterThanOrEqual(2); // formato + RIDE
});
