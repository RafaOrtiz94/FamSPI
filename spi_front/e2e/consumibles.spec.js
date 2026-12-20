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

// --- Mejoras de flujo 2026-11-25 (migracion 363) ---
async function apiAs(page, method, path, data) {
  const token = await page.evaluate(() => localStorage.getItem("accessToken"));
  return page.request.fetch(`${API}${path}`, {
    method,
    data,
    headers: { Authorization: `Bearer ${token}`, "x-app-path": "/dashboard/purchases/workspace" },
  });
}

test("comercial: la API no entrega precios ni valores y el semaforo no expone cantidades", async ({ page }) => {
  await loginAs(page, "comercial");
  const own = (await (await api(page, "/consumable-files/overview")).json()).data.items;
  const file = own.find((item) => item.status === "registered");
  test.skip(!file, "El comercial de prueba no tiene expedientes registrados");
  const detail = JSON.stringify((await (await api(page, `/consumable-files/${file.id}`)).json()).data);
  for (const key of ["unit_price", "dispatched_value", "target_value"]) expect(detail).not.toContain(`"${key}"`);
  const levels = (await (await api(page, `/consumable-files/${file.id}/stock-status`)).json()).data;
  for (const row of levels) {
    expect(Object.keys(row).sort()).toEqual(["file_line_id", "level"]);
    expect(["ok", "low", "none", "unknown"]).toContain(row.level);
  }
});

test("jefe_comercial: solo consulta (no crea pedidos ni canjes)", async ({ page }) => {
  await loginAs(page, "jefe_comercial");
  const items = (await (await api(page, "/consumable-files/overview")).json()).data.items;
  const file = items.find((item) => item.status === "registered");
  test.skip(!file, "No hay expedientes registrados");
  expect((await apiAs(page, "POST", `/consumable-files/${file.id}/orders`, { period: "2099-01", lines: [] })).status()).toBe(403);
  expect((await apiAs(page, "POST", `/consumable-files/${file.id}/swaps`, {})).status()).toBe(403);
  await page.goto(`${WORKSPACE}?tab=files&file=${file.id}`);
  await expect(page.getByText("Pedidos y despachos").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Nuevo pedido" })).toHaveCount(0);
});

test("backoffice_comercial: bandeja Por facturar, ve precios y no hace pedidos", async ({ page }) => {
  try {
    await loginAs(page, "backoffice_comercial");
  } catch {
    test.skip(true, "Sin cuenta prueba.backoffice_comercial en este staging");
  }
  await page.goto(`${WORKSPACE}?tab=billing`);
  await expect(page.getByRole("button", { name: /Por facturar/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Borradores/ })).toHaveCount(0);
  await expect(page.locator('section[aria-label="Indicadores"]')).toContainText(/Egresos por facturar/i);
  const items = (await (await api(page, "/consumable-files/overview")).json()).data.items;
  expect(items.every((item) => item.status !== "draft")).toBe(true);
  const file = items.find((item) => item.status === "registered");
  test.skip(!file, "No hay expedientes registrados");
  expect((await apiAs(page, "POST", `/consumable-files/${file.id}/orders`, { period: "2099-01", lines: [] })).status()).toBe(403);
  const detail = (await (await api(page, `/consumable-files/${file.id}`)).json()).data;
  expect(JSON.stringify(detail.control)).toContain('"unit_price"');
});
