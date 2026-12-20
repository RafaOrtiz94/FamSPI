// Prueba end to end local del caso real observado en produccion: varias salidas
// el mismo dia, tres casi instantaneas y una larga que contiene las horas SRI.
// Usa unicamente datos sintéticos con las mismas duraciones y relación temporal.
const fs = require("node:fs");
const { test, expect } = require("@playwright/test");
const { Pool } = require("../../backend/node_modules/pg");
const { loginAs } = require("./helpers/session");

const label = `E2E facturas ${Date.now()}`;
const userEmail = "prueba.comercial@staging.invalid";
const startDate = "2026-11-16";
const passwordFile = `${process.env.LOCALAPPDATA || ""}/FamSPI-staging/db_password.txt`;
const records = [
  { start: "2026-11-16T14:12:16.085Z", end: "2026-11-17T14:02:12.455Z" },
  { start: "2026-11-16T11:31:31.214Z", end: "2026-11-16T11:31:49.806Z" },
  { start: "2026-11-16T11:33:03.515Z", end: "2026-11-16T11:33:26.068Z" },
  { start: "2026-11-16T11:34:02.134Z", end: "2026-11-16T11:34:44.236Z" },
];
let pool;
let seeded = [];

function makeTxt() {
  const header = ["RUC_EMISOR", "RAZON_SOCIAL_EMISOR", "TIPO_COMPROBANTE", "SERIE_COMPROBANTE", "CLAVE_ACCESO", "NUMERO_AUTORIZACION", "FECHA_AUTORIZACION", "FECHA_EMISION", "IDENTIFICACION_RECEPTOR", "VALOR_SIN_IMPUESTOS", "IVA", "IMPORTE_TOTAL"].join("\t");
  const rows = [
    ["1791251237001", "CONSORCIO ECUATORIANO DE TELECOMUNICACIONES S.A. CONECEL", "Factura", "001-096-000000001", "1".repeat(49), "1".repeat(49), "16/11/2026 13:17:18", "16/11/2026", "1799999999001", "0.91", "0.14", "1.05"],
    ["1791251237002", "RESTAURANTE E2E", "Factura", "002-002-000000002", "2".repeat(49), "2".repeat(49), "16/11/2026 20:40:35", "16/11/2026", "1799999999001", "11.30", "1.70", "13.00"],
    ["1791251237003", "PLATAFORMA E2E", "Factura", "001-007-000000003", "3".repeat(49), "3".repeat(49), "16/11/2026 15:23:15", "16/11/2026", "1799999999001", "6.80", "1.02", "7.82"],
  ].map((row) => row.join("\t"));
  return [header, ...rows].join("\n");
}

test.beforeAll(async () => {
  if (process.env.CI || !fs.existsSync(passwordFile)) test.skip(true, "E2E de viaticos requiere la base de staging local.");
  pool = new Pool({ host: "localhost", port: 5544, user: "famspi_staging", password: fs.readFileSync(passwordFile, "utf8").trim(), database: "famspi_staging", ssl: false });
  const { rows: users } = await pool.query("SELECT id, email FROM users WHERE email = $1", [userEmail]);
  if (!users[0]) throw new Error("No existe el usuario local de staging para Playwright.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const record of records) {
      const { rows: [exit] } = await client.query(
        `INSERT INTO attendance_exceptions (user_id, date, type, description, status, start_time, start_location, return_time, return_location, operational_scope, operational_category, operational_destination_label, operational_destination_city)
         VALUES ($1, $2::date, 'operacion_campo', $3, 'COMPLETED', $4::timestamptz, 'Riobamba', $5::timestamptz, 'Riobamba', 'oficina', 'operacional', $3, 'Riobamba') RETURNING id`,
        [users[0].id, startDate, label, record.start, record.end]
      );
      const { rows: [allowance] } = await client.query(
        `INSERT INTO travel_allowances (source_type, source_id, requester_email, requester_user_id, visit_date, city, status, workflow_status, classification_completed, processing_state)
         VALUES ('operational_exit', $1, $2, $3, $4::date, 'Riobamba', 'pending', 'enviado_por_completar', TRUE, 'sin_procesar') RETURNING id`,
        [exit.id, users[0].email, users[0].id, startDate]
      );
      seeded.push({ exitId: exit.id, allowanceId: allowance.id });
    }
    await client.query(
      `INSERT INTO travel_allowance_invoices (allowance_id, supplier_name, issue_date, authorization_date, access_key, total, category, allowed_category, category_source, status)
       VALUES ($1, 'CONSORCIO ECUATORIANO DE TELECOMUNICACIONES S.A. CONECEL', $2::date, $3::timestamptz, $4, 0, 'alimentacion', TRUE, 'auto_details_keywords', 'clasificada')`,
      [seeded[0].allowanceId, startDate, "2026-11-16T18:17:18-05:00", "4".repeat(49)]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

test.afterAll(async () => {
  if (!pool) return;
  const accessKeys = ["1", "2", "3", "4"].map((digit) => digit.repeat(49));
  const { rows: inbox } = await pool.query("SELECT to_regclass('public.travel_allowance_invoice_inbox') AS table_name");
  if (inbox[0]?.table_name) await pool.query("DELETE FROM travel_allowance_invoice_inbox WHERE access_key = ANY($1::text[])", [accessKeys]);
  if (seeded.length) {
    const ids = seeded.map((row) => row.allowanceId);
    await pool.query("DELETE FROM travel_allowance_invoices WHERE allowance_id = ANY($1::bigint[])", [ids]);
    await pool.query("DELETE FROM travel_allowances WHERE id = ANY($1::bigint[])", [ids]);
    await pool.query("DELETE FROM attendance_exceptions WHERE id = ANY($1::int[])", [seeded.map((row) => row.exitId)]);
  }
  await pool.end();
});

test("carga TXT mensual y asigna por hora a la salida larga, no a las salidas casi instantaneas", async ({ page }) => {
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  await expect(page.getByRole("heading", { name: "Mis viaticos" })).toBeVisible();
  await page.getByRole("button", { name: "Cargar", exact: true }).click();
  await page.getByRole("button", { name: "Abrir wizard" }).click();

  const longTrip = page.getByText(/Riobamba.*16 nov.*17 nov.*2 dias/i);
  await expect(longTrip).toBeVisible();
  await expect(page.getByText(/Facturas del mes.*\d+ salidas/i)).toBeVisible();
  await expect(page.getByText(/Sin tarifa por km se admiten todos los tipos/)).toBeVisible();
  await expect(page.getByRole("status", { name: "Posibles salidas duplicadas" })).toContainText("3 salidas");
  await expect(page.getByText("Posible duplicada")).toHaveCount(3);

  const modal = page.getByLabel("Modal");
  await modal.getByRole("button", { name: "Subir TXT del mes" }).click();
  await modal.getByLabel("Archivo TXT mensual").setInputFiles({
    name: "RUC_Recibidos.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(makeTxt(), "utf8"),
  });
  await expect(modal.getByRole("status").filter({ hasText: "en 1 salida" })).toContainText("3 en 1 salida", { timeout: 30000 });

  const targetId = seeded[0].allowanceId;
  const otherIds = seeded.slice(1).map((row) => row.allowanceId);
  await expect.poll(async () => {
    const { rows } = await pool.query("SELECT allowance_id, supplier_name, category FROM travel_allowance_invoices WHERE access_key = ANY($1::text[]) ORDER BY access_key", [["1", "2", "3", "4"].map((digit) => digit.repeat(49))]);
    return rows;
  }).toEqual([
    { allowance_id: String(targetId), supplier_name: "CONSORCIO ECUATORIANO DE TELECOMUNICACIONES S.A. CONECEL", category: "telecomunicaciones" },
    { allowance_id: String(targetId), supplier_name: "RESTAURANTE E2E", category: "alimentacion" },
    { allowance_id: String(targetId), supplier_name: "PLATAFORMA E2E", category: null },
    { allowance_id: String(targetId), supplier_name: "CONSORCIO ECUATORIANO DE TELECOMUNICACIONES S.A. CONECEL", category: "telecomunicaciones" },
  ]);
  const { rows: misplaced } = await pool.query("SELECT id FROM travel_allowance_invoices WHERE allowance_id = ANY($1::bigint[])", [otherIds]);
  expect(misplaced).toHaveLength(0);
  await expect(page.getByText("CONSORCIO ECUATORIANO DE TELECOMUNICACIONES S.A. CONECEL").first()).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Tipo de gasto" }).first()).toHaveValue("telecomunicaciones");
});
