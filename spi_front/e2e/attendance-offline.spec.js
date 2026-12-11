// E2E local: con la red cortada la UI de asistencia muestra la siguiente marcacion (no se queda en la anterior)
// y la marca guardada en el dispositivo se envia sola al volver la conexion.
const fs = require("node:fs");
const { test, expect } = require("@playwright/test");
const { Pool } = require("../../backend/node_modules/pg");
const { loginAs } = require("./helpers/session");

const passwordFile = `${process.env.LOCALAPPDATA || ""}/FamSPI-staging/db_password.txt`;
const userEmail = "prueba.comercial@staging.invalid";
let pool;
let userId;

const ecuadorToday = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

test.beforeAll(async () => {
  if (process.env.CI || !fs.existsSync(passwordFile)) test.skip(true, "Requiere la base de staging local.");
  pool = new Pool({ host: "localhost", port: 5544, user: "famspi_staging", password: fs.readFileSync(passwordFile, "utf8").trim(), database: "famspi_staging", ssl: false });
  ({ rows: [{ id: userId }] } = await pool.query("SELECT id FROM users WHERE email = $1", [userEmail]));
  await pool.query("DELETE FROM user_attendance_records WHERE user_id = $1 AND date = $2::date", [userId, ecuadorToday()]);
  await pool.query("UPDATE attendance_exceptions SET status = 'COMPLETED', return_time = COALESCE(return_time, NOW()) WHERE user_id = $1 AND status = 'ACTIVE'", [userId]);
  // Entrada ya registrada (con conexion) para que la prueba no dependa de la hora: el paso sin senal es la salida al almuerzo.
  await pool.query(
    "INSERT INTO user_attendance_records (user_id, date, entry_time, entry_location) VALUES ($1, $2::date, NOW() - INTERVAL '2 hours', '-0.180653,-78.467834')",
    [userId, ecuadorToday()],
  );
});

test.afterAll(async () => {
  if (!pool) return;
  await pool.query("DELETE FROM user_attendance_records WHERE user_id = $1 AND date = $2::date", [userId, ecuadorToday()]);
  await pool.end();
});

test.setTimeout(120000);

test("sin conexion: marca la salida al almuerzo con la hora y ubicacion del toque, la UI avanza y se envia al reconectar", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: -0.180653, longitude: -78.467834, accuracy: 15 });
  await loginAs(page, "comercial");
  await page.goto("/dashboard");

  const fab = page.getByRole("button", { name: /Abrir asistencia/ });
  await expect(fab).toBeVisible({ timeout: 30000 });
  await fab.click();

  await context.setOffline(true);
  // En desarrollo, otras pantallas sin manejo de error de red abren la capa roja de CRA; no es parte de esta prueba.
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector("#webpack-dev-server-client-overlay")?.remove());
  const clickedAt = Date.now();
  await page.getByRole("button", { name: /^Salida al almuerzo$/ }).last().click();

  // La UI no se queda en "Salida al almuerzo": proyecta la marca guardada y ofrece la siguiente.
  await page.evaluate(() => document.querySelector("#webpack-dev-server-client-overlay")?.remove());
  await expect(page.getByRole("button", { name: /^Retorno del almuerzo$/ }).first()).toBeVisible({ timeout: 20000 });
  await expect(page.getByText("Sin conexión con el servidor").first()).toBeVisible();
  await expect(page.getByText(/marcación\(es\) sin enviar/).first()).toBeVisible();
  await page.screenshot({ path: "e2e/.results/attendance-offline.png" });

  // Recarga sin conexion: sigue mostrando el paso correcto desde la copia local + cola.
  const queued = await page.evaluate(() => localStorage.getItem("spi_pwa_queue:attendance_offline_queue"));
  expect(queued).toContain("/attendance/clock-out-lunch");

  // Sin senal un buen rato: la salida al almuerzo debe quedar con la hora y ubicacion del toque, no las de la reconexion.
  await page.waitForTimeout(20000);
  // El usuario se movio mientras estaba sin conexion.
  await context.setGeolocation({ latitude: -0.210000, longitude: -78.490000, accuracy: 15 });
  const reconnectedAt = Date.now();
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  let record;
  await expect.poll(async () => {
    const { rows } = await pool.query("SELECT lunch_start_time, lunch_start_location FROM user_attendance_records WHERE user_id = $1 AND date = $2::date", [userId, ecuadorToday()]);
    record = rows[0];
    return Boolean(record?.lunch_start_time);
  }, { timeout: 30000 }).toBe(true);
  const entryMs = new Date(record.lunch_start_time).getTime();
  expect(Math.abs(entryMs - clickedAt)).toBeLessThan(5000);
  expect(reconnectedAt - entryMs).toBeGreaterThan(15000);
  expect(String(record.lunch_start_location)).toContain("-0.180653");
  await expect.poll(() => page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("spi_pwa_queue:attendance_offline_queue") || "null");
    return Array.isArray(raw?.data) ? raw.data.length : 0;
  }), { timeout: 30000 }).toBe(0);
});
