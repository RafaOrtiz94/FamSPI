// Recorrido completo local con facturas REALES de produccion (claves de acceso del 2026-10-30): salida operacional con
// vehiculo personal registrada desde Asistencia (consumo L/100 km al cierre), TXT, consulta al SRI en vivo (RIDE),
// topes, aprobacion de Talento, pago, comprobante y documento final. Se ejecuta por etapas: E2E_STAGE=1..7.
const fs = require("node:fs");
const { test, expect } = require("@playwright/test");
const { Pool } = require("../../backend/node_modules/pg");
const { loginAs } = require("./helpers/session");

const MARK = "E2E FLUJO REAL";
const STAGE = Number(process.env.E2E_STAGE || 1);
const API = "http://localhost:8090/api/v1";
const TRIP_DAY = "2026-10-30"; // dia de las facturas reales
const passwordFile = `${process.env.LOCALAPPDATA || ""}/FamSPI-staging/db_password.txt`;
const shot = (page, name) => page.screenshot({ path: `e2e/.results/real-${name}.png`, fullPage: true });
// Foto de odometro (JPEG minimo valido).
const PHOTO = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");

// Facturas reales de produccion (datos del TXT de comprobantes recibidos del SRI).
const INVOICES = [
  ["0602898017001", "BONIFAZ BALLAGAN MAURO GREGORIO", "004-011-000151958", "3010202601060289801700120040110001519580000099916", "30/10/2026 21:27:46", "2400292054001", "25.22", "3.78", "29.00"],
  ["1891812179001", "EMILY CAZARES CORONEL ENCC SAS", "002-101-000165576", "3010202601189181217900120021010001655760016557610", "30/10/2026 22:05:50", "2400292054", "7.22", "1.08", "8.30"],
  ["1759217977001", "NOREÑA ALVAREZ ABNER YHAIR", "001-002-000022710", "3010202601175921797700120010020000227100000007219", "30/10/2026 16:51:15", "2400292054", "11.75", "0.00", "11.75"],
  ["1500375876001", "GUEVARA BARRERA CARLOS ALONSO", "005-100-000008593", "3010202601150037587600120051000000085934028561112", "30/10/2026 09:22:13", "2400292054", "20.87", "3.13", "24.00"],
];
const KEYS = INVOICES.map((r) => r[3]);
const monthTxt = () => {
  const header = ["RUC_EMISOR", "RAZON_SOCIAL_EMISOR", "TIPO_COMPROBANTE", "SERIE_COMPROBANTE", "CLAVE_ACCESO", "NUMERO_AUTORIZACION", "FECHA_AUTORIZACION", "FECHA_EMISION", "IDENTIFICACION_RECEPTOR", "VALOR_SIN_IMPUESTOS", "IVA", "IMPORTE_TOTAL"].join("\t");
  return [header, ...INVOICES.map(([ruc, name, serie, key, auth, buyer, sub, iva, total]) =>
    [ruc, name, "Factura", serie, key, key, auth, "30/10/2026", buyer, sub, iva, total].join("\t"))].join("\n");
};

let pool;
test.describe.configure({ mode: "serial" });
test.setTimeout(240000);
test.beforeAll(async () => {
  if (process.env.CI || !fs.existsSync(passwordFile)) test.skip(true, "Requiere la base de staging local.");
  pool = new Pool({ host: "localhost", port: 5544, user: "famspi_staging", password: fs.readFileSync(passwordFile, "utf8").trim(), database: "famspi_staging", ssl: false });
});
test.afterAll(async () => { await pool?.end(); });

const userId = async () => (await pool.query("SELECT id FROM users WHERE username = 'prueba.comercial'")).rows[0].id;
const exitRow = async () => (await pool.query("SELECT * FROM attendance_exceptions WHERE operational_destination_label LIKE $1 ORDER BY id DESC LIMIT 1", [`${MARK}%`])).rows[0];
const allowanceRow = async () => {
  const exit = await exitRow();
  return exit ? (await pool.query("SELECT * FROM travel_allowances WHERE source_type = 'operational_exit' AND source_id = $1", [exit.id])).rows[0] : null;
};
const apiCall = (page, method, path, body) => page.evaluate(async ({ url, method, body }) => {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("accessToken")}`, "x-app-path": "/dashboard/finanzas/viaticos" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  return type.includes("json") ? { status: res.status, data: await res.json() } : { status: res.status, bytes: Array.from(new Uint8Array(await res.arrayBuffer())) };
}, { url: `${API}${path}`, method, body });

async function openAttendance(page, context) {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: -0.180653, longitude: -78.467834, accuracy: 15 });
  await loginAs(page, "comercial");
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /Abrir asistencia/ }).click({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector("#webpack-dev-server-client-overlay")?.remove());
}

test("1. Asistencia: salida operacional con vehiculo personal", async ({ page, context }) => {
  test.skip(STAGE !== 1);
  const uid = await userId();
  // Datos de prueba previos de este recorrido (solo staging local).
  const { rows: old } = await pool.query("SELECT id FROM attendance_exceptions WHERE operational_destination_label LIKE $1", [`${MARK}%`]);
  const oldIds = old.map((r) => r.id);
  if (oldIds.length) {
    await pool.query(`DELETE FROM travel_allowance_invoices WHERE allowance_id IN (SELECT id FROM travel_allowances WHERE source_type = 'operational_exit' AND source_id = ANY($1::int[]))`, [oldIds]);
    await pool.query("DELETE FROM travel_allowances WHERE source_type = 'operational_exit' AND source_id = ANY($1::int[])", [oldIds]);
    await pool.query("DELETE FROM attendance_exceptions WHERE id = ANY($1::int[])", [oldIds]);
  }
  await pool.query("DELETE FROM travel_allowance_invoice_inbox WHERE access_key = ANY($1::text[])", [KEYS]);
  await pool.query("UPDATE attendance_exceptions SET status = 'COMPLETED', return_time = COALESCE(return_time, NOW()) WHERE user_id = $1 AND status = 'ACTIVE'", [uid]);

  await openAttendance(page, context);
  await shot(page, "01a-asistencia");
  await page.getByRole("button", { name: /^Salida operacional$/ }).last().click();
  await page.waitForTimeout(1000);
  const modal = page.getByRole("dialog").filter({ hasText: "Registrar salida o visita" });
  await modal.getByRole("button", { name: /^Salida operacional/ }).click();
  await modal.getByRole("button", { name: "Con vehiculo personal" }).click();
  await page.waitForTimeout(800);
  await shot(page, "01b-modal-salida");
  await modal.getByRole("button", { name: /^Otra gestión/ }).click();
  await page.waitForTimeout(800);
  await modal.getByLabel("Destino de la salida operacional").fill(`${MARK} - Proveedor diesel Riobamba`);
  const city = modal.getByLabel("Ciudad de la salida");
  const cities = await city.locator("option").allTextContents();
  await city.selectOption({ label: cities.find((c) => /Riobamba/i.test(c)) || cities.find((c) => c.trim() && !/selecciona/i.test(c)) });
  await modal.getByPlaceholder("Ejemplo: 152340").fill("45200");
  await modal.locator('input[type="file"]').first().setInputFiles({ name: "odometro_inicio.jpg", mimeType: "image/jpeg", buffer: PHOTO });
  await page.waitForTimeout(800);
  await shot(page, "01c-salida-completa");
  await modal.getByRole("button", { name: "Registrar marcación" }).click();
  await expect.poll(async () => (await exitRow())?.status, { timeout: 30000 }).toBe("ACTIVE");
  const exit = await exitRow();
  console.log("SALIDA", JSON.stringify({ id: exit.id, vehiculo: exit.uses_personal_vehicle, km_inicio: exit.odometer_start_km, foto: exit.odometer_start_photo_drive_url, consumo: exit.fuel_consumption_l_100km }));
  expect(exit.uses_personal_vehicle).toBe(true);
  expect(exit.fuel_consumption_l_100km).toBeNull(); // no se pide al iniciar
  await page.waitForTimeout(1500);
  await shot(page, "01d-salida-registrada");
});

test("2. Asistencia: cierre de la salida con kilometraje final y consumo L/100 km", async ({ page, context }) => {
  test.skip(STAGE !== 2);
  await openAttendance(page, context);
  await shot(page, "02a-salida-en-curso");
  const NEXT = /^(Llegada a destino y entrada a cliente|Salir del cliente|Terminar operaciones.*|Terminar operación|Finalizar.*)$/i;
  for (let step = 0; step < 5; step += 1) {
    if (await page.getByText("Kilometraje final").first().isVisible().catch(() => false)) break;
    const names = (await page.getByRole("button").allTextContents()).map((t) => t.trim()).filter(Boolean);
    console.log(`PASO ${step}:`, JSON.stringify(names.filter((n) => !/^(Inicio|Solicitudes|Clientes|Ventas|Compras|Personas|Finanzas|Herramientas|Salir$|Actualizar|Ver pasos|.*colaborador)/.test(n)).slice(0, 14)));
    const next = page.getByRole("button", { name: NEXT }).last();
    if (!(await next.count())) break;
    await next.click();
    await page.waitForTimeout(2500);
    // Si el paso abre un dialogo propio, se confirma con su boton principal.
    const confirm = page.getByRole("dialog").last().getByRole("button", { name: /^(Registrar.*|Confirmar.*|Continuar)$/ });
    if (await confirm.count() && !(await page.getByText("Kilometraje final").first().isVisible().catch(() => false))) {
      await shot(page, `02b-paso-${step}-dialogo`);
      await confirm.last().click();
      await page.waitForTimeout(2500);
    }
    await shot(page, `02b-paso-${step}`);
  }
  const close = page.getByRole("dialog").filter({ hasText: "Kilometraje final" }).last();
  await expect(close).toBeVisible();
  await close.getByPlaceholder("Detalle final de la salida operacional").fill("Visita a proveedor de diesel en Riobamba");
  await close.getByPlaceholder("Ejemplo: 152380").fill("45380");
  await close.locator('input[type="file"]').first().setInputFiles({ name: "odometro_fin.jpg", mimeType: "image/jpeg", buffer: PHOTO });
  await close.getByLabel("Consumo promedio (L/100 km)").fill("9.5");
  await close.getByLabel("Tipo de combustible").selectOption("diesel");
  await page.waitForTimeout(800);
  await shot(page, "02c-cierre-con-consumo");
  await close.getByRole("button", { name: "Registrar marcación" }).click();
  await expect.poll(async () => (await exitRow())?.status, { timeout: 30000 }).toBe("COMPLETED");
  const exit = await exitRow();
  await expect.poll(async () => Boolean(await allowanceRow()), { timeout: 20000 }).toBe(true);
  const allowance = await allowanceRow();
  console.log("CIERRE", JSON.stringify({ km: exit.odometer_distance_km, consumo: exit.fuel_consumption_l_100km, combustible: exit.fuel_type, viatico: allowance?.id, km_pagado: allowance?.km_reimbursement_amount, galones: allowance?.fuel_gallons }));
  expect(Number(exit.fuel_consumption_l_100km)).toBe(9.5);
  expect(exit.fuel_type).toBe("diesel");
  expect(Number(allowance.km_reimbursement_amount)).toBe(0); // con consumo ya no se paga por km
  await page.waitForTimeout(1500);
  await shot(page, "02d-salida-cerrada");
});

test("3. Finanzas: precio del galon de diesel", async ({ page }) => {
  test.skip(STAGE !== 3);
  await loginAs(page, "jefe_financiero");
  await page.goto("/dashboard/finanzas/viaticos");
  const panel = page.locator("section").filter({ hasText: "Precio del galon de combustible" });
  await expect(panel).toBeVisible({ timeout: 30000 });
  await panel.getByRole("combobox").selectOption("diesel");
  await panel.getByPlaceholder("0.000").fill("2.880");
  await panel.locator('input[type="date"]').fill("2026-10-01");
  page.once("dialog", (d) => d.accept());
  await panel.getByRole("button", { name: /Guardar precio/ }).click();
  await expect(panel.getByText("$2,88 / gal")).toBeVisible({ timeout: 15000 });
  await panel.scrollIntoViewIfNeeded();
  await shot(page, "03-precio-diesel");
});

test("4. Colaborador: TXT con facturas reales, SRI en vivo, topes y envio", async ({ page }) => {
  test.skip(STAGE !== 4);
  const exit = await exitRow();
  // AJUSTE DE PRUEBA: la salida se registro hoy desde Asistencia; las facturas reales son del 30/10/2026.
  // Se mueve la salida a ese dia (mismo horario) y se extiende su plazo semanal (ya vencido el 01/11).
  await pool.query(
    `UPDATE attendance_exceptions SET date = $2::date,
        start_time = ($2::date + start_time::time) AT TIME ZONE 'UTC',
        return_time = ($2::date + return_time::time) AT TIME ZONE 'UTC' + INTERVAL '14 hours'
      WHERE id = $1`,
    [exit.id, TRIP_DAY]
  );
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  await expect(page.getByRole("heading", { name: "Mis viaticos" })).toBeVisible({ timeout: 30000 });
  // Mismo llamado que hace Asistencia al cerrar (recalcula km, galones y costo de combustible con la nueva fecha).
  const resync = await apiCall(page, "POST", "/viaticos", {
    source_type: "operational_exit", source_id: exit.id, visit_date: TRIP_DAY, city: "Riobamba", amount: 0,
    workflow_status: "borrador", classification_completed: false, notes: "Visita a proveedor de diesel en Riobamba",
  });
  expect(resync.status, JSON.stringify(resync.data)).toBeLessThan(300);
  await pool.query("UPDATE travel_allowances SET submission_deadline_at = '2026-11-22T23:59:59-05:00', expired_at = NULL WHERE id = $1", [(await allowanceRow()).id]);
  const a = await allowanceRow();
  console.log("VIATICO", JSON.stringify({ id: a.id, fecha: a.visit_date, km: a.distance_km, galones: a.fuel_gallons, precio: a.fuel_price_per_gallon, costo_combustible: a.fuel_budget_amount }));
  expect(Number(a.fuel_budget_amount)).toBeGreaterThan(0);

  await page.reload();
  await page.getByRole("button", { name: /Octubre de 2026/ }).first().click({ timeout: 30000 });
  await page.getByRole("tablist", { name: "Semanas del mes" }).getByRole("tab", { name: /26 oct.*1 nov/ }).click();
  await page.waitForTimeout(1500);
  await shot(page, "04a-semana-octubre");
  await page.getByRole("button", { name: /Abrir wizard/ }).first().click();
  const modal = page.getByLabel("Modal");
  await expect(modal).toBeVisible();
  await modal.getByRole("button", { name: /Subir TXT del mes/ }).click();
  await modal.getByLabel("Archivo TXT mensual").setInputFiles({ name: "RUC_Recibidos.txt", mimeType: "text/plain", buffer: Buffer.from(monthTxt(), "utf8") });
  await expect(modal.getByRole("status").first()).toContainText(/4 en 1 salida|ya estaban/, { timeout: 30000 });
  await page.waitForTimeout(2000);
  await shot(page, "04b-txt-cargado");

  // Detalle del SRI en vivo para cada factura (boton "Consultar al SRI").
  for (let i = 0; i < 4; i += 1) {
    const btn = modal.getByRole("button", { name: /Consultar al SRI/ }).first();
    if (!(await btn.count())) break;
    await btn.click();
    await page.waitForTimeout(6000);
  }
  await expect.poll(async () => (await pool.query(
    "SELECT count(*)::int n FROM travel_allowance_invoices WHERE access_key = ANY($1::text[]) AND sri_enrichment_status = 'enriched'", [KEYS])).rows[0].n,
  { timeout: 90000 }).toBe(4);
  await page.waitForTimeout(3000);
  await shot(page, "04c-facturas-sri-y-topes");
  const { rows } = await pool.query(
    "SELECT supplier_name, category, total, reimbursable_amount, limit_note FROM travel_allowance_invoices WHERE access_key = ANY($1::text[]) ORDER BY category, supplier_name", [KEYS]);
  console.log("FACTURAS", JSON.stringify(rows, null, 1));
});

test("5. Colaborador: clasifica la factura pendiente, revisa topes y envia la semana", async ({ page }) => {
  test.skip(STAGE !== 5);
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  await page.getByRole("button", { name: /Octubre de 2026/ }).first().click({ timeout: 30000 });
  await page.getByRole("tablist", { name: "Semanas del mes" }).getByRole("tab", { name: /26 oct.*1 nov/ }).click();
  await page.getByRole("button", { name: /Abrir wizard/ }).first().click();
  const modal = page.getByLabel("Modal");
  const row = modal.locator("div").filter({ hasText: /^.*EMILY CAZARES CORONEL ENCC SAS/ }).filter({ has: page.getByRole("combobox", { name: "Tipo de gasto" }) }).last();
  await row.getByRole("combobox", { name: "Tipo de gasto" }).selectOption("alimentacion");
  await expect(modal.getByText(/Tope de alimentacion/).first()).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1500);
  await shot(page, "05a-topes-alimentacion-y-combustible");
  for (let i = 0; i < 4; i += 1) {
    const next = modal.getByRole("button", { name: /^(Siguiente|Continuar)/ });
    if (!(await next.count())) break;
    await next.first().click();
    await page.waitForTimeout(1500);
  }
  await shot(page, "05b-resumen");
  await modal.getByRole("button", { name: /^(Enviar para aprobacion|Enviar \d+ salida)/ }).click();
  await expect(modal.getByText(/Enviado para aprobacion|enviada.* a revision/).first()).toBeVisible({ timeout: 30000 });
  await shot(page, "05c-enviado");
  const a = await allowanceRow();
  const { rows } = await pool.query(
    "SELECT supplier_name, category, total, reimbursable_amount FROM travel_allowance_invoices WHERE allowance_id = $1 ORDER BY category, supplier_name", [a.id]);
  console.log("ENVIADO", JSON.stringify({ workflow: a.workflow_status, monto: a.amount, excedente: a.limit_excess_amount, facturas: rows }));
});

const RECEIPT_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF", "utf8");

async function openTalentoOctober(page) {
  await loginAs(page, "talento_humano");
  await page.goto("/dashboard/finanzas/viaticos");
  await page.getByRole("button", { name: /^Octubre de 2026 \d+ expediente/ }).click({ timeout: 30000 });
  await page.getByRole("button", { name: /Prueba comercial/ }).first().click();
  await expect(page.getByText("2026-10-30").first()).toBeVisible({ timeout: 15000 });
}

test("6. Talento verifica SRI y aprueba; financiero paga; Talento sube comprobante", async ({ page }) => {
  test.skip(STAGE !== 6);
  page.on("dialog", (d) => d.accept());
  const pending = (await allowanceRow()).talento_approval_status !== "approved";
  if (pending) {
  await openTalentoOctober(page);
  await page.getByRole("button", { name: /^Octubre de 2026( \d+)?$/ }).first().click();
  const dlg = page.getByRole("dialog").last();
  await dlg.getByRole("button", { name: /Facturas/ }).first().click();
  await expect(dlg.getByLabel("Verificacion SRI").first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(1500);
  await shot(page, "06a-talento-verificacion-sri");
  await page.reload();
  await page.getByRole("button", { name: /^Octubre de 2026 \d+ expediente/ }).click({ timeout: 30000 });
  await page.getByRole("button", { name: /Prueba comercial/ }).first().click();
  await page.getByRole("button", { name: "Aprobar", exact: true }).first().click();
  await expect.poll(async () => (await allowanceRow()).talento_approval_status, { timeout: 20000 }).toBe("approved");
  await shot(page, "06b-talento-aprobado");

  await page.evaluate(() => localStorage.clear()).catch(() => {});
  await loginAs(page, "jefe_financiero");
  await page.goto("/dashboard/finanzas/viaticos");
  await page.getByRole("button", { name: /^Octubre de 2026/ }).first().click({ timeout: 30000 }).catch(() => {});
  await page.getByRole("button", { name: /Prueba comercial/ }).first().click({ timeout: 30000 });
  await page.getByRole("button", { name: "Pagar mes completo", exact: true }).first().click();
  const pay = page.getByRole("dialog").last();
  await pay.getByRole("textbox").first().fill("TRX-REAL-E2E-20261118");
  await shot(page, "06c-financiero-pago");
  await pay.getByRole("button", { name: "Registrar pago del mes" }).click();
  await expect.poll(async () => (await allowanceRow()).status, { timeout: 20000 }).toBe("paid");
  }

  await page.evaluate(() => localStorage.clear()).catch(() => {});
  await openTalentoOctober(page);
  await page.getByRole("button", { name: /^Octubre de 2026( \d+)?$/ }).first().click();
  await expect(page.getByText(/salida\(s\) pagada\(s\) — sube el comprobante/)).toBeVisible({ timeout: 15000 });
  await page.locator('input[type="file"][accept=".pdf,.jpg,.jpeg,.png"]').setInputFiles({ name: "comprobante-TRX-REAL-E2E.pdf", mimeType: "application/pdf", buffer: RECEIPT_PDF });
  await shot(page, "06d-talento-comprobante");
  await page.getByRole("button", { name: "Subir y cerrar" }).click();
  await expect.poll(async () => (await allowanceRow()).workflow_status, { timeout: 30000 }).toBe("cerrado");
  const a = await allowanceRow();
  console.log("CERRADO", JSON.stringify({ workflow: a.workflow_status, status: a.status, ref: a.payment_reference, comprobante: a.payment_receipt_drive_url }));
});

test("7. Documento final: expediente + RIDE de las facturas reales", async ({ page }) => {
  test.skip(STAGE !== 7);
  const a = await allowanceRow();
  await loginAs(page, "talento_humano");
  await page.goto("/dashboard/finanzas/viaticos");
  const pdf = await apiCall(page, "POST", "/viaticos/month-report/pdf", { allowance_ids: [Number(a.id)] });
  expect(pdf.status).toBe(200);
  fs.writeFileSync("e2e/.results/expediente-final-real.pdf", Buffer.from(pdf.bytes));
  console.log("PDF", pdf.bytes.length, "bytes -> e2e/.results/expediente-final-real.pdf");
  await page.evaluate(() => localStorage.clear()).catch(() => {});
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  await page.getByRole("button", { name: /Octubre de 2026/ }).first().click({ timeout: 30000 });
  await expect(page.getByRole("tablist", { name: "Semanas del mes" }).getByRole("tab", { name: /26 oct.*1 nov/ })).toContainText(/Cerrada|Pagada/, { timeout: 15000 });
  await page.waitForTimeout(1000);
  await shot(page, "07-colaborador-cerrado");
});
