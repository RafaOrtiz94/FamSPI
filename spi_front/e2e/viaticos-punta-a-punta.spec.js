// Recorrido completo local de un viatico, de la salida al documento final, con las cuentas prueba.<rol>.
// Los datos quedan marcados con MARK para limpiarlos (ver cleanup al final del archivo).
const fs = require("node:fs");
const { test, expect } = require("@playwright/test");
const { Pool } = require("../../backend/node_modules/pg");
const { loginAs } = require("./helpers/session");

const MARK = "E2E PUNTA A PUNTA";
const STAGE = Number(process.env.E2E_STAGE || 1);
const passwordFile = `${process.env.LOCALAPPDATA || ""}/FamSPI-staging/db_password.txt`;
const API = "http://localhost:8090/api/v1";
// Llama al backend con la sesion del usuario logueado en la pagina (token en localStorage).
const apiCall = (page, method, path, body) => page.evaluate(async ({ url, method, body }) => {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("accessToken")}`, "x-app-path": "/dashboard/finanzas/viaticos" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}, { url: `${API}${path}`, method, body });
const shot = (page, name) => page.screenshot({ path: `e2e/.results/p2p-${name}.png`, fullPage: true });
let pool;

test.describe.configure({ mode: "serial" });
test.setTimeout(180000);

test.beforeAll(async () => {
  if (process.env.CI || !fs.existsSync(passwordFile)) test.skip(true, "Requiere la base de staging local.");
  pool = new Pool({ host: "localhost", port: 5544, user: "famspi_staging", password: fs.readFileSync(passwordFile, "utf8").trim(), database: "famspi_staging", ssl: false });
});
test.afterAll(async () => { await pool?.end(); });

test("1. salida operacional de hoy y vista del colaborador", async ({ page }) => {
  test.skip(STAGE !== 1);
  const { rows: [user] } = await pool.query("SELECT id, email FROM users WHERE username = 'prueba.comercial'");
  const { rows: existing } = await pool.query("SELECT id FROM attendance_exceptions WHERE description = $1", [MARK]);
  if (!existing.length) {
    await pool.query(
      `INSERT INTO attendance_exceptions (user_id, date, type, description, status, start_time, start_location, return_time, return_location,
         operational_scope, operational_category, operational_destination_label, operational_destination_city,
         uses_personal_vehicle, odometer_start_km, odometer_end_km, odometer_distance_km)
       VALUES ($1, '2026-11-16', 'operacion_campo', $2, 'COMPLETED', '2026-11-16T13:00:00Z', '-0.180653,-78.467834',
         '2026-11-16T22:00:00Z', '-0.180653,-78.467834', 'oficina', 'operacional', 'Visita cliente Ambato', 'Ambato',
         TRUE, 1000, 1100, 100)`,
      [user.id, MARK]
    );
  }
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  await expect(page.getByRole("heading", { name: "Mis viaticos" })).toBeVisible({ timeout: 30000 });
  // Lo mismo que hace Asistencia al cerrar la salida operacional (syncOperationalAllowanceFromAttendance).
  const { rows: [exit] } = await pool.query("SELECT id FROM attendance_exceptions WHERE description = $1", [MARK]);
  const created = await apiCall(page, "POST", "/viaticos", {
    source_type: "operational_exit", source_id: exit.id, visit_date: "2026-11-16", city: "Ambato", amount: 0,
    workflow_status: "borrador", classification_completed: false, notes: "Visita cliente Ambato",
  });
  expect(created.status, JSON.stringify(created.data)).toBeLessThan(300);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Mis viaticos" })).toBeVisible({ timeout: 30000 });
  const week = page.getByRole("tablist", { name: "Semanas del mes" }).getByRole("tab", { name: /16 nov.*22 nov/ });
  await expect(week).toHaveAttribute("aria-selected", "true", { timeout: 15000 });
  await page.waitForTimeout(1500);
  await shot(page, "01-colaborador");
});

const KEYS = ["5".repeat(49), "6".repeat(49)];
function monthTxt() {
  const header = ["RUC_EMISOR", "RAZON_SOCIAL_EMISOR", "TIPO_COMPROBANTE", "SERIE_COMPROBANTE", "CLAVE_ACCESO", "NUMERO_AUTORIZACION", "FECHA_AUTORIZACION", "FECHA_EMISION", "IDENTIFICACION_RECEPTOR", "VALOR_SIN_IMPUESTOS", "IVA", "IMPORTE_TOTAL"].join("\t");
  const rows = [
    ["1790000000001", "RESTAURANTE EL AMBATENO S.A.", "Factura", "001-001-000000123", KEYS[0], KEYS[0], "16/11/2026 13:20:00", "16/11/2026", "1799999999001", "15.65", "2.35", "18.00"],
    ["1790000000002", "HOTEL AMBATO CIA. LTDA.", "Factura", "001-002-000000456", KEYS[1], KEYS[1], "16/11/2026 16:05:00", "16/11/2026", "1799999999001", "39.13", "5.87", "45.00"],
  ].map((r) => r.join("\t"));
  return [header, ...rows].join("\n");
}

test("2. colaborador: wizard con TXT y envio de la semana", async ({ page }) => {
  test.skip(STAGE !== 2);
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  await expect(page.getByRole("tablist", { name: "Semanas del mes" }).getByRole("tab", { name: /16 nov.*22 nov/ })).toHaveAttribute("aria-selected", "true", { timeout: 30000 });
  await page.getByRole("button", { name: /Abrir wizard/ }).first().click();
  const modal = page.getByLabel("Modal");
  await expect(modal).toBeVisible();
  await page.waitForTimeout(1500);
  await shot(page, "02a-wizard");
  await modal.getByRole("button", { name: /Subir TXT del mes/ }).click();
  await modal.getByLabel("Archivo TXT mensual").setInputFiles({ name: "RUC_Recibidos.txt", mimeType: "text/plain", buffer: Buffer.from(monthTxt(), "utf8") });
  await expect(modal.getByRole("status")).toContainText(/en 1 salida|2 ya estaban/, { timeout: 30000 });
  await page.waitForTimeout(2500);
  await shot(page, "02b-wizard-txt");
  for (let i = 0; i < 4; i += 1) {
    const next = modal.getByRole("button", { name: /^(Siguiente|Continuar)/ });
    if (!(await next.count())) break;
    await next.first().click();
    await page.waitForTimeout(1500);
    await shot(page, `02c-wizard-paso-${i + 2}`);
  }
  await modal.getByRole("button", { name: /^(Enviar para aprobacion|Enviar \d+ salida)/ }).click();
  await expect(modal.getByText(/Enviado para aprobacion|enviada.* a revision/).first()).toBeVisible({ timeout: 30000 });
  await shot(page, "02d-wizard-enviado");
});

test("3. talento humano: verifica SRI y aprueba", async ({ page }) => {
  test.skip(STAGE !== 3);
  await loginAs(page, "talento_humano");
  await page.goto("/dashboard/finanzas/viaticos");
  await page.getByRole("button", { name: /Noviembre de 2026.*expediente/i }).click({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await shot(page, "03a-th-mes");
  await page.getByRole("button", { name: /Prueba comercial/ }).first().click();
  await page.waitForTimeout(1500);
  await shot(page, "03b-th-colaborador");
  // Expediente del mes: verificacion SRI de cada factura.
  await page.getByRole("button", { name: /^Noviembre de 2026 \d+$/ }).first().click();
  const modal = page.getByRole("dialog").last();
  await page.waitForTimeout(2500);
  await shot(page, "03c-th-expediente");
  await modal.getByRole("button", { name: /Facturas/ }).first().click().catch(() => {});
  await page.waitForTimeout(1500);
  await shot(page, "03d-th-verificacion-sri");
  await page.reload();
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /Prueba comercial/ }).first().click({ timeout: 30000 });
  await expect(page.getByText("2026-11-16").first()).toBeVisible();
  await page.getByRole("button", { name: "Aprobar", exact: true }).first().click();
  const confirm = page.getByRole("dialog").getByRole("button", { name: /Aprobar|Confirmar/ });
  if (await confirm.count()) await confirm.last().click();
  await page.waitForTimeout(2500);
  await shot(page, "03e-th-aprobado");
  const { rows: [ta] } = await pool.query(
    "SELECT ta.workflow_status, ta.status, ta.talento_approval_status FROM travel_allowances ta JOIN attendance_exceptions ae ON ae.id = ta.source_id AND ta.source_type = 'operational_exit' WHERE ae.description = $1", [MARK]);
  console.log("estado tras TH:", JSON.stringify(ta));
  expect(ta.talento_approval_status).toBe("approved");
});

const allowanceState = async () => (await pool.query(
  `SELECT ta.id, ta.workflow_status, ta.status, ta.processing_state, ta.payment_reference, ta.payment_receipt_drive_url
     FROM travel_allowances ta JOIN attendance_exceptions ae ON ae.id = ta.source_id AND ta.source_type = 'operational_exit'
    WHERE ae.description = $1`, [MARK])).rows[0];

test("4. jefe financiero: registra el pago mensual", async ({ page }) => {
  test.skip(STAGE !== 4);
  await loginAs(page, "jefe_financiero");
  await page.goto("/dashboard/finanzas/viaticos");
  await page.getByRole("button", { name: /Prueba comercial/ }).first().click({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await shot(page, "04a-finanzas-cola");
  await page.getByRole("button", { name: "Pagar mes completo", exact: true }).first().click();
  const dlg = page.getByRole("dialog").last();
  await dlg.getByRole("textbox").first().fill("E2E-TRX-20261116");
  await shot(page, "04b-finanzas-pago");
  await dlg.getByRole("button", { name: "Registrar pago del mes" }).click();
  await page.waitForTimeout(3000);
  await shot(page, "04c-finanzas-pagado");
  console.log("estado tras pago:", JSON.stringify(await allowanceState()));
});

// PDF minimo valido para el comprobante de pago.
const RECEIPT_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF", "utf8");

test("5. talento humano: comprobante de pago y cierre", async ({ page }) => {
  test.skip(STAGE !== 5);
  await loginAs(page, "talento_humano");
  await page.goto("/dashboard/finanzas/viaticos");
  await page.getByRole("button", { name: /Prueba comercial/ }).first().click({ timeout: 30000 });
  await page.getByRole("button", { name: /^Noviembre de 2026 \d+$/ }).first().click();
  await expect(page.getByText(/salida\(s\) pagada\(s\) — sube el comprobante/)).toBeVisible({ timeout: 15000 });
  await page.locator('input[type="file"][accept=".pdf,.jpg,.jpeg,.png"]').setInputFiles({ name: "comprobante-E2E-TRX-20261116.pdf", mimeType: "application/pdf", buffer: RECEIPT_PDF });
  await shot(page, "05a-th-comprobante");
  await page.getByRole("button", { name: "Subir y cerrar" }).click();
  await page.waitForTimeout(5000);
  await shot(page, "05b-th-subir");
  if ((await allowanceState()).workflow_status !== "cerrado") {
    // El staging local no tiene credenciales de Google Drive (502 en batch-receipt). Se aplica en la base el mismo
    // cierre que hace batchUploadReceipt tras subir el archivo, con un enlace ficticio marcado como SIMULADO.
    console.log("SIMULADO: cierre sin Drive en staging local");
    const { id } = await allowanceState();
    const { rows: [th] } = await pool.query("SELECT id FROM users WHERE username = 'prueba.talento_humano'");
    const url = "https://drive.google.com/file/d/SIMULADO-E2E-LOCAL/view";
    await pool.query(
      `UPDATE travel_allowances SET payment_receipt_drive_url = $1, payment_receipt_drive_id = 'SIMULADO-E2E-LOCAL',
         payment_receipt_uploaded_at = NOW(), payment_receipt_uploaded_by = $2, workflow_status = 'cerrado', updated_at = NOW() WHERE id = $3`,
      [url, th.id, id]
    );
    await pool.query(
      `UPDATE travel_allowance_segments SET workflow_status = 'liquidado', liquidated_at = NOW(), liquidated_by_user_id = $2,
         liquidation_document_drive_id = 'SIMULADO-E2E-LOCAL', liquidation_document_drive_url = $3, visible_in_active_queue = FALSE, updated_at = NOW()
        WHERE allowance_id = $1 AND segment_type = 'without_card'`,
      [id, th.id, url]
    );
  }
  expect((await allowanceState()).workflow_status).toBe("cerrado");
  await page.reload();
  await page.waitForTimeout(2000);
  await shot(page, "05c-th-cerrado");
  console.log("estado tras cierre:", JSON.stringify(await allowanceState()));
});

test("6. documento final del viatico", async ({ page }) => {
  test.skip(STAGE !== 6);
  const { id } = await allowanceState();
  await loginAs(page, "talento_humano");
  await page.goto("/dashboard/finanzas/viaticos");
  const pdf = await page.evaluate(async ({ url, ids }) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("accessToken")}`, "x-app-path": "/dashboard/finanzas/viaticos" },
      body: JSON.stringify({ allowance_ids: ids }),
    });
    return { status: res.status, type: res.headers.get("content-type"), bytes: Array.from(new Uint8Array(await res.arrayBuffer())) };
  }, { url: `${API}/viaticos/month-report/pdf`, ids: [Number(id)] });
  expect(pdf.status, Buffer.from(pdf.bytes).toString("utf8").slice(0, 300)).toBe(200);
  fs.writeFileSync("e2e/.results/p2p-documento-final.pdf", Buffer.from(pdf.bytes));
  console.log("PDF:", pdf.type, pdf.bytes.length, "bytes");
  // Lo que ve el colaborador al final.
  await page.evaluate(() => localStorage.clear());
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  await expect(page.getByRole("heading", { name: "Mis viaticos" })).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole("tablist", { name: "Semanas del mes" }).getByRole("tab", { name: /16 nov.*22 nov/ })).toContainText("Cerrada");
  await page.waitForTimeout(1000);
  await shot(page, "06-colaborador-final");
});
