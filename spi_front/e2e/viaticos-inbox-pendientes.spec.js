// E2E local: la bandeja "Facturas automaticas" no repite las facturas ya cargadas (se ven en cada salida)
// y cada factura sin colocar muestra su motivo real; si la fecha coincide con varias salidas se elige la salida.
const fs = require("node:fs");
const { test, expect } = require("@playwright/test");
const { Pool } = require("../../backend/node_modules/pg");
const { loginAs } = require("./helpers/session");

const userEmail = "prueba.comercial@staging.invalid";
const day = "2026-11-10";
const passwordFile = `${process.env.LOCALAPPDATA || ""}/FamSPI-staging/db_password.txt`;
const keys = { ambiguous: "7".repeat(49), closed: "8".repeat(49), assigned: "9".repeat(49) };
const header = ["RUC_EMISOR", "RAZON_SOCIAL_EMISOR", "TIPO_COMPROBANTE", "SERIE_COMPROBANTE", "CLAVE_ACCESO", "NUMERO_AUTORIZACION", "FECHA_AUTORIZACION", "FECHA_EMISION", "IDENTIFICACION_RECEPTOR", "VALOR_SIN_IMPUESTOS", "IVA", "IMPORTE_TOTAL"].join("\t");
const txtLine = (key, name) => `${header}\n${["1791251237009", name, "Factura", "001-001-000000009", key, key, "10/11/2026 13:00:00", "10/11/2026", "1799999999001", "10.00", "1.50", "11.50"].join("\t")}`;
let pool;
let userId;
const seeded = [];

test.beforeAll(async () => {
  if (process.env.CI || !fs.existsSync(passwordFile)) test.skip(true, "Requiere la base de staging local.");
  pool = new Pool({ host: "localhost", port: 5544, user: "famspi_staging", password: fs.readFileSync(passwordFile, "utf8").trim(), database: "famspi_staging", ssl: false });
  ({ rows: [{ id: userId }] } = await pool.query("SELECT id FROM users WHERE email = $1", [userEmail]));
  for (const [start, end, city] of [["2026-11-10T13:00:00Z", "2026-11-10T23:00:00Z", "Ambato"], ["2026-11-10T14:00:00Z", "2026-11-11T22:00:00Z", "Cuenca"]]) {
    const { rows: [exit] } = await pool.query(
      `INSERT INTO attendance_exceptions (user_id, date, type, description, status, start_time, start_location, return_time, return_location, operational_scope, operational_category, operational_destination_label, operational_destination_city)
       VALUES ($1, $2::date, 'operacion_campo', 'E2E bandeja', 'COMPLETED', $3::timestamptz, $4, $5::timestamptz, $4, 'oficina', 'operacional', 'E2E bandeja', $4) RETURNING id`,
      [userId, day, start, city, end]
    );
    const { rows: [allowance] } = await pool.query(
      `INSERT INTO travel_allowances (source_type, source_id, requester_email, requester_user_id, visit_date, city, status, workflow_status, classification_completed, processing_state)
       VALUES ('operational_exit', $1, $2, $3, $4::date, $5, 'pending', 'borrador', TRUE, 'sin_procesar') RETURNING id`,
      [exit.id, userEmail, userId, day, city]
    );
    seeded.push({ exitId: exit.id, allowanceId: allowance.id });
  }
  const insert = (key, name, status, note, allowanceId = null) => pool.query(
    `INSERT INTO travel_allowance_invoice_inbox (user_id, access_key, source, kind, payload, supplier_name, issue_date, total, status, note, allowance_id)
     VALUES ($1, $2, 'txt', 'txt', $3, $4, $5::date, 11.5, $6, $7, $8)`,
    [userId, key, txtLine(key, name), name, day, status, note, allowanceId]
  );
  await insert(keys.ambiguous, "PROVEEDOR AMBIGUO E2E", "pendiente", "La fecha coincide con varias salidas y la hora de autorizacion no permite elegir una con certeza");
  await insert(keys.closed, "PROVEEDOR CERRADO E2E", "pendiente", "Hay salida en esa fecha, pero su viatico no admite facturas (sin valor por km vigente, enviado o pagado)");
  await insert(keys.assigned, "PROVEEDOR CARGADO E2E", "asignada", null, seeded[0].allowanceId);
});

test.afterAll(async () => {
  if (!pool) return;
  await pool.query("DELETE FROM travel_allowance_invoice_inbox WHERE access_key = ANY($1::text[])", [Object.values(keys)]);
  const ids = seeded.map((row) => row.allowanceId);
  await pool.query("DELETE FROM travel_allowance_invoices WHERE allowance_id = ANY($1::bigint[])", [ids]);
  await pool.query("DELETE FROM travel_allowances WHERE id = ANY($1::bigint[])", [ids]);
  await pool.query("DELETE FROM attendance_exceptions WHERE id = ANY($1::int[])", [seeded.map((row) => row.exitId)]);
  await pool.end();
});

test("bandeja: sin lista repetida, motivo por factura y eleccion de salida cuando hay varias", async ({ page }) => {
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  const inbox = page.locator("section").filter({ hasText: "Facturas automaticas" });
  await expect(inbox.getByText("No se pudieron colocar (2)")).toBeVisible({ timeout: 30000 });

  // Las ya cargadas no se listan aqui: solo el conteo.
  await expect(inbox.getByText("PROVEEDOR CARGADO E2E")).toHaveCount(0);
  await expect(inbox.getByText(/\d+ factura\(s\) de este mes ya estan en sus salidas/)).toBeVisible();

  // Motivo real de cada una.
  // Al abrir la bandeja el backend reevalua las pendientes: la nota guardada "no admite facturas" se corrige al
  // motivo real de ese dia (dos salidas que si admiten facturas = ambigua). Ambas muestran ese motivo.
  await expect(inbox.getByText(/coincide con varias salidas/)).toHaveCount(2);
  await expect(inbox.getByText(/no admite facturas/)).toHaveCount(0);
  await inbox.screenshot({ path: "e2e/.results/viaticos-inbox-pendientes.png" });

  // Cada ambigua ofrece las dos salidas de ese dia.
  await expect(inbox.getByRole("button", { name: /^Colocar en / })).toHaveCount(4);
  await inbox.locator("li").filter({ hasText: "PROVEEDOR AMBIGUO E2E" }).getByRole("button", { name: /^Colocar en Cuenca/ }).click();
  await expect.poll(async () => {
    const { rows } = await pool.query("SELECT status, allowance_id FROM travel_allowance_invoice_inbox WHERE access_key = $1", [keys.ambiguous]);
    return rows[0];
  }, { timeout: 20000 }).toEqual({ status: "asignada", allowance_id: String(seeded[1].allowanceId) });
  await expect(inbox.getByText("No se pudieron colocar (1)")).toBeVisible();
});
