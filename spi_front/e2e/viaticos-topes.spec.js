// E2E local: topes de gasto. Salida con vehiculo personal y consumo 10 L/100 km, 120 km, Extra a $2.72/gal:
// combustible calculado = 120 x 10 / 100 / 3.785411784 = 3.170 gal x 2.72 = $8.62 (la factura de $15 se reconoce
// hasta $8.62 y la salida ya no se paga por km). Alimentacion del dia $14 + $12 = $26: se reconoce hasta $20.
const fs = require("node:fs");
const { test, expect } = require("@playwright/test");
const { Pool } = require("../../backend/node_modules/pg");
const { loginAs } = require("./helpers/session");

const MARK = "E2E TOPES";
const DAY = "2026-11-17";
const KEYS = ["7".repeat(48) + "1", "7".repeat(48) + "2", "7".repeat(48) + "3"];
const API = "http://localhost:8090/api/v1";
const passwordFile = `${process.env.LOCALAPPDATA || ""}/FamSPI-staging/db_password.txt`;
const shot = (page, name) => page.screenshot({ path: `e2e/.results/topes-${name}.png`, fullPage: true });
const apiCall = (page, method, path, body) => page.evaluate(async ({ url, method, body }) => {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("accessToken")}`, "x-app-path": "/dashboard/finanzas/viaticos" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}, { url: `${API}${path}`, method, body });
let pool;
let exitId;

test.describe.configure({ mode: "serial" });
test.setTimeout(180000);

const cleanup = async () => {
  await pool.query("DELETE FROM travel_allowance_invoice_inbox WHERE access_key = ANY($1::text[])", [KEYS]);
  await pool.query(
    `DELETE FROM travel_allowance_invoices WHERE access_key = ANY($1::text[])
        OR allowance_id IN (SELECT ta.id FROM travel_allowances ta JOIN attendance_exceptions ae ON ae.id = ta.source_id AND ta.source_type = 'operational_exit' WHERE ae.description = $2)`,
    [KEYS, MARK]
  );
  await pool.query(
    `DELETE FROM travel_allowances WHERE source_type = 'operational_exit' AND source_id IN (SELECT id FROM attendance_exceptions WHERE description = $1)`,
    [MARK]
  );
  await pool.query("DELETE FROM attendance_exceptions WHERE description = $1", [MARK]);
};

test.beforeAll(async () => {
  if (process.env.CI || !fs.existsSync(passwordFile)) test.skip(true, "Requiere la base de staging local.");
  pool = new Pool({ host: "localhost", port: 5544, user: "famspi_staging", password: fs.readFileSync(passwordFile, "utf8").trim(), database: "famspi_staging", ssl: false });
  await cleanup();
  const { rows: [user] } = await pool.query("SELECT id FROM users WHERE username = 'prueba.comercial'");
  ({ rows: [{ id: exitId }] } = await pool.query(
    `INSERT INTO attendance_exceptions (user_id, date, type, description, status, start_time, start_location, return_time, return_location,
       operational_scope, operational_category, operational_destination_label, operational_destination_city,
       uses_personal_vehicle, odometer_start_km, odometer_end_km, odometer_distance_km, fuel_consumption_l_100km, fuel_type)
     VALUES ($1, $2, 'operacion_campo', $3, 'COMPLETED', '2026-11-17T13:00:00Z', '-0.18,-78.46', '2026-11-17T23:00:00Z', '-0.18,-78.46',
       'oficina', 'operacional', 'Visita cliente Latacunga', 'Latacunga', TRUE, 5000, 5120, 120, 10, 'extra') RETURNING id`,
    [user.id, DAY, MARK]
  ));
});

test.afterAll(async () => { await pool?.end(); });

const allowance = async () => (await pool.query(
  `SELECT ta.id, ta.amount, ta.km_reimbursement_amount, ta.km_rate_applied, ta.fuel_gallons, ta.fuel_budget_amount, ta.limit_excess_amount
     FROM travel_allowances ta WHERE ta.source_type = 'operational_exit' AND ta.source_id = $1`, [exitId])).rows[0];

test("1. jefe financiero registra el precio del galon", async ({ page }) => {
  await loginAs(page, "jefe_financiero");
  await page.goto("/dashboard/finanzas/viaticos");
  const panel = page.locator("section").filter({ hasText: "Precio del galon de combustible" });
  await expect(panel).toBeVisible({ timeout: 30000 });
  await panel.getByRole("combobox").selectOption("extra");
  await panel.getByPlaceholder("0.000").fill("2.72");
  await panel.locator('input[type="date"]').fill("2026-11-01");
  page.once("dialog", (d) => d.accept());
  await panel.getByRole("button", { name: /Guardar precio/ }).click();
  await expect(panel.getByText("$2,72 / gal")).toBeVisible({ timeout: 15000 });
  await shot(page, "01-precio-galon");
});

test("2. topes aplicados: combustible calculado y alimentacion $20 por dia", async ({ page }) => {
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  await expect(page.getByRole("heading", { name: "Mis viaticos" })).toBeVisible({ timeout: 30000 });
  // Lo mismo que hace Asistencia al cerrar la salida.
  const created = await apiCall(page, "POST", "/viaticos", {
    source_type: "operational_exit", source_id: exitId, visit_date: DAY, city: "Latacunga", amount: 0,
    workflow_status: "borrador", classification_completed: false, notes: "Visita cliente Latacunga",
  });
  expect(created.status, JSON.stringify(created.data)).toBeLessThan(300);
  const header = ["RUC_EMISOR", "RAZON_SOCIAL_EMISOR", "TIPO_COMPROBANTE", "SERIE_COMPROBANTE", "CLAVE_ACCESO", "NUMERO_AUTORIZACION", "FECHA_AUTORIZACION", "FECHA_EMISION", "IDENTIFICACION_RECEPTOR", "VALOR_SIN_IMPUESTOS", "IVA", "IMPORTE_TOTAL"].join("\t");
  const rows = [
    ["1790000000011", "GASOLINERA E2E TOPES", "Factura", "001-001-000000011", KEYS[0], KEYS[0], "17/11/2026 09:10:00", "17/11/2026", "1799999999001", "13.04", "1.96", "15.00"],
    ["1790000000012", "RESTAURANTE E2E TOPES UNO", "Factura", "001-001-000000012", KEYS[1], KEYS[1], "17/11/2026 13:10:00", "17/11/2026", "1799999999001", "12.17", "1.83", "14.00"],
    ["1790000000013", "RESTAURANTE E2E TOPES DOS", "Factura", "001-001-000000013", KEYS[2], KEYS[2], "17/11/2026 19:10:00", "17/11/2026", "1799999999001", "10.43", "1.57", "12.00"],
  ].map((r) => r.join("\t"));
  const up = await apiCall(page, "POST", "/viaticos/sri/txt-month", { txt_content: [header, ...rows].join("\n") });
  expect(up.status, JSON.stringify(up.data)).toBeLessThan(300);

  // Categorias (como las elige el colaborador en el wizard).
  const { id } = await allowance();
  const { rows: invs } = await pool.query("SELECT id, access_key FROM travel_allowance_invoices WHERE allowance_id = $1 ORDER BY access_key", [id]);
  expect(invs).toHaveLength(3);
  const categories = { [KEYS[0]]: "combustible", [KEYS[1]]: "alimentacion", [KEYS[2]]: "alimentacion" };
  for (const inv of invs) {
    const res = await apiCall(page, "PATCH", `/viaticos/invoices/${inv.id}/category`, { category: categories[inv.access_key] });
    expect(res.status, JSON.stringify(res.data)).toBeLessThan(300);
  }

  const state = await allowance();
  console.log("viatico:", JSON.stringify(state));
  const { rows: detail } = await pool.query(
    "SELECT supplier_name, category, total, reimbursable_amount, limit_note FROM travel_allowance_invoices WHERE allowance_id = $1 ORDER BY access_key", [id]);
  console.log(JSON.stringify(detail, null, 1));
  expect(Number(state.km_reimbursement_amount)).toBe(0);
  expect(Number(state.fuel_budget_amount)).toBeCloseTo(8.62, 2);
  expect(Number(detail[0].reimbursable_amount)).toBeCloseTo(8.62, 2);
  expect(detail[1].reimbursable_amount).toBeNull(); // primera de alimentacion: $14 completa
  expect(Number(detail[2].reimbursable_amount)).toBeCloseTo(6, 2); // segunda: solo $6 hasta $20
  expect(Number(state.amount)).toBeCloseTo(28.62, 2);
  expect(Number(state.limit_excess_amount)).toBeCloseTo(12.38, 2);

  // Lo que ve el colaborador en el wizard.
  await page.reload();
  await page.getByRole("tablist", { name: "Semanas del mes" }).getByRole("tab", { name: /16 nov.*22 nov/ }).click();
  await page.getByRole("button", { name: /Abrir wizard/ }).first().click();
  const modal = page.getByLabel("Modal");
  await expect(modal.getByText(/Excede el tope/).first()).toBeVisible({ timeout: 20000 });
  await shot(page, "02-wizard-topes");
});
