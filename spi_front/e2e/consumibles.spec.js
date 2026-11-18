// Control de consumibles v2: vistas y permisos por rol (fases 1-3).
// No depende de IDs fijos ni modifica datos: sirve como regresion despues de cada cambio del modulo.
// Correr: npx playwright test consumibles   (requisitos en playwright.config.js)
const { test, expect } = require("@playwright/test");
const { loginAs } = require("./helpers/session");

const API = process.env.E2E_API_URL || "http://localhost:8090/api/v1";
const WORKSPACE = "/dashboard/purchases/workspace/consumibles";
const MONEY_COLUMNS = ["Precio unitario", "Valor"];

// Llamada a la API con el token de la sesion abierta en el navegador.
async function api(page, path) {
  const token = await page.evaluate(() => localStorage.getItem("accessToken"));
  const response = await page.request.get(`${API}${path}`, {
    headers: { Authorization: `Bearer ${token}`, "x-app-path": "/dashboard/purchases/workspace" },
  });
  expect(response.status(), `${path}`).toBeLessThan(400);
  return response;
}

// Registra errores de la API y del navegador para fallar si la vista los produce.
function trackErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message.slice(0, 200)}`));
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400) {
      errors.push(`${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`);
    }
  });
  return errors;
}

test("jefe_logistica: indicadores de despacho y trazabilidad de lotes", async ({ page }) => {
  const errors = trackErrors(page);
  await loginAs(page, "jefe_logistica");
  await page.goto(`${WORKSPACE}?tab=dispatch`);
  const kpis = page.locator('section[aria-label="Indicadores"]');
  await expect(kpis).toBeVisible();
  await expect(kpis).toContainText(/por despachar/i);

  await page.goto(`${WORKSPACE}?tab=lots`);
  await page.getByLabel("Numero de lote").fill("LOTE-INEXISTENTE-E2E");
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page.getByText(/despacho\(s\)/)).toContainText("0 despacho(s)");
  expect(errors).toEqual([]);
});

test("jefe_operaciones: indicadores con montos y planificacion de inventario", async ({ page }) => {
  const errors = trackErrors(page);
  await loginAs(page, "jefe_operaciones");
  await page.goto(WORKSPACE);
  await expect(page.locator('section[aria-label="Indicadores"]')).toContainText("$");

  await page.goto("/dashboard/inventario-producto?tab=planning");
  for (const title of ["Dias de cobertura", "Lotes que venceran antes de consumirse", "Conciliacion egresos SPI vs ERP"]) {
    await expect(page.getByRole("heading", { name: new RegExp(title) })).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("comercial: solo ve sus expedientes y descarga el Excel sin precios", async ({ page, browser }) => {
  const errors = trackErrors(page);
  await loginAs(page, "comercial");
  await page.goto(`${WORKSPACE}?tab=files`);
  await expect(page.locator('section[aria-label="Indicadores"]')).not.toContainText("$");
  const own = (await (await api(page, "/consumable-files/overview")).json()).data.items;

  const bossContext = await browser.newContext();
  const boss = await bossContext.newPage();
  await loginAs(boss, "jefe_comercial");
  const all = (await (await api(boss, "/consumable-files/overview")).json()).data.items;
  await bossContext.close();
  expect(own.length).toBeLessThanOrEqual(all.length);

  const file = own.find((item) => item.status === "registered");
  test.skip(!file, "El comercial de prueba no tiene expedientes registrados");
  const XLSX = require("../../backend/node_modules/xlsx"); // ya instalado por el backend
  const workbook = XLSX.read(await (await api(page, `/consumable-files/${file.id}/export`)).body());
  for (const sheet of Object.values(workbook.Sheets)) {
    const header = XLSX.utils.sheet_to_json(sheet, { header: 1 })[0] || [];
    for (const column of MONEY_COLUMNS) expect(header).not.toContain(column);
  }
  expect(errors).toEqual([]);
});

test("recepcion publica: un enlace invalido no expone datos", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/recepcion-consumibles/token-invalido-e2e");
  await expect(page.locator("main")).toContainText(/no encontr|invalid|no existe/i);
  await expect(page.locator("main")).not.toContainText("$");
});
