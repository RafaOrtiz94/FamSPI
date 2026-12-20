// E2E local: el expediente del mes se divide en pestanas por semana (fecha de regreso, lunes a domingo).
// Se abre sola la semana pendiente y "Enviar ahora" envia solo esa semana.
const fs = require("node:fs");
const { test, expect } = require("@playwright/test");
const { Pool } = require("../../backend/node_modules/pg");
const { loginAs } = require("./helpers/session");

const userEmail = "prueba.comercial@staging.invalid";
const passwordFile = `${process.env.LOCALAPPDATA || ""}/FamSPI-staging/db_password.txt`;
// Semana 16-22 nov: pendiente, vence el domingo 22. Semana 23-29 nov: ya enviada (sin datos demo en esas semanas).
const trips = [
  { day: "2026-11-24", start: "2026-11-24T13:00:00Z", end: "2026-11-24T22:00:00Z", workflow: "pendiente_revision", deadline: "2026-11-30T04:59:59Z" },
  { day: "2026-11-17", start: "2026-11-17T13:00:00Z", end: "2026-11-17T22:00:00Z", workflow: "borrador", deadline: "2026-11-23T04:59:59Z" },
];
let pool;
const seeded = [];

test.beforeAll(async () => {
  if (process.env.CI || !fs.existsSync(passwordFile)) test.skip(true, "Requiere la base de staging local.");
  pool = new Pool({ host: "localhost", port: 5544, user: "famspi_staging", password: fs.readFileSync(passwordFile, "utf8").trim(), database: "famspi_staging", ssl: false });
  const { rows: [{ id: userId }] } = await pool.query("SELECT id FROM users WHERE email = $1", [userEmail]);
  for (const trip of trips) {
    const { rows: [exit] } = await pool.query(
      `INSERT INTO attendance_exceptions (user_id, date, type, description, status, start_time, start_location, return_time, return_location, operational_scope, operational_category, operational_destination_label, operational_destination_city)
       VALUES ($1, $2::date, 'operacion_campo', 'E2E semanas', 'COMPLETED', $3::timestamptz, 'Latacunga', $4::timestamptz, 'Latacunga', 'oficina', 'operacional', 'E2E semanas', 'Latacunga') RETURNING id`,
      [userId, trip.day, trip.start, trip.end]
    );
    const { rows: [allowance] } = await pool.query(
      `INSERT INTO travel_allowances (source_type, source_id, requester_email, requester_user_id, visit_date, city, status, workflow_status, classification_completed, processing_state, submission_deadline_at)
       VALUES ('operational_exit', $1, $2, $3, $4::date, 'Latacunga', 'pending', $5, TRUE, 'sin_procesar', $6::timestamptz) RETURNING id`,
      [exit.id, userEmail, userId, trip.day, trip.workflow, trip.deadline]
    );
    seeded.push({ exitId: exit.id, allowanceId: allowance.id });
  }
});

test.afterAll(async () => {
  if (!pool) return;
  const ids = seeded.map((row) => row.allowanceId);
  await pool.query("DELETE FROM travel_allowances WHERE id = ANY($1::bigint[])", [ids]);
  await pool.query("DELETE FROM attendance_exceptions WHERE id = ANY($1::int[])", [seeded.map((row) => row.exitId)]);
  await pool.end();
});

test("pestanas por semana: abre la pendiente, muestra su plazo y la enviada aparte", async ({ page }) => {
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
  const tabs = page.getByRole("tablist", { name: "Semanas del mes" });
  await expect(tabs).toBeVisible({ timeout: 30000 });

  await expect(tabs.getByRole("tab", { name: /Mes completo/ })).toBeVisible();
  const pendingWeek = tabs.getByRole("tab", { name: /16 nov.*22 nov/ });
  await expect(pendingWeek).toContainText(/Pendiente · vence 22 nov 23:59/);
  await expect(pendingWeek).toHaveAttribute("aria-selected", "true");
  await expect(tabs.getByRole("tab", { name: /23 nov.*29 nov/ })).toContainText("En revision");
  await page.screenshot({ path: "e2e/.results/viaticos-week-tabs.png", fullPage: true });

  // Al elegir la semana enviada, el contenido cambia a esa semana.
  await tabs.getByRole("tab", { name: /23 nov.*29 nov/ }).click();
  await expect(tabs.getByRole("tab", { name: /23 nov.*29 nov/ })).toHaveAttribute("aria-selected", "true");
});
