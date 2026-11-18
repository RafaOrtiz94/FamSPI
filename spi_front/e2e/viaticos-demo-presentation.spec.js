const { test, expect } = require("@playwright/test");
const { loginAs } = require("./helpers/session");

const ROUTE = "/dashboard/finanzas/viaticos";

async function openViaticos(page, role, heading) {
  await loginAs(page, role);
  await page.goto(ROUTE);
  await expect(page.getByRole("heading", { name: heading })).toBeVisible({ timeout: 30000 });
}

test.describe("Presentacion del flujo de viaticos por roles", () => {
  test("colaborador ve sus expedientes persistentes y sus facturas", async ({ page }) => {
    await openViaticos(page, "comercial", "Mis viaticos");
    await expect(page.getByText("Expedientes", { exact: true })).toBeVisible();
    await expect(page.getByText(/Agosto de 2026/i).first()).toBeVisible();
    await expect(page.getByText(/Septiembre de 2026/i).first()).toBeVisible();
    await expect(page.getByText(/Octubre de 2026/i).first()).toBeVisible();
    await expect(page.getByText(/Noviembre de 2026/i).first()).toBeVisible();
    await expect(page.getByText("Cayambe", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: /Septiembre de 2026.*salidas/i }).click();
    await expect(page.getByText("Gira nacional demo TXT", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Gira nacional demo TXT.*0 hijos/i })).toBeVisible();
    await page.getByRole("button", { name: /Noviembre de 2026.*salidas/i }).click();
    await expect(page.getByText("Ibarra", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Santo Domingo", { exact: true }).first()).toBeVisible();
  });

  test("jefe comercial recibe la salida pendiente de aprobacion", async ({ page }) => {
    await openViaticos(page, "jefe_comercial", "Mis viaticos y aprobaciones");
    await expect(page.getByText("Pendiente tu aprobacion", { exact: true })).toBeVisible();
    await expect(page.getByText("Machachi", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Latacunga", { exact: true }).first()).toBeVisible();
  });

  test("talento humano ve su segmento sin tarjeta", async ({ page }) => {
    await openViaticos(page, "talento_humano", "Cola de revision — Talento");
    await expect(page.getByRole("button", { name: /Octubre de 2026.*expediente/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Septiembre de 2026.*expediente/i })).toBeVisible();
    await page.getByRole("button", { name: /Prueba ing servicio/ }).click();
    await expect(page.getByText("Baños", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: /Octubre de 2026.*expediente/i }).click();
    await page.getByRole("button", { name: /Prueba acp comercial/ }).click();
    await expect(page.getByText("Manta", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: /Noviembre de 2026.*expediente/i }).click();
    await page.getByRole("button", { name: /Prueba comercial/ }).click();
    await expect(page.getByText("Ambato", { exact: true }).first()).toBeVisible();
  });

  test("financiero ve segmentos con tarjeta pero no ejecuta pagos", async ({ page }) => {
    await openViaticos(page, "financiero", "Cola de revision — Finanzas");
    await page.getByRole("button", { name: /Prueba comercial/ }).click();
    await expect(page.getByText("Salcedo", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Ambato", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Pagar", exact: true })).toHaveCount(0);
  });

  test("jefe financiero tiene la misma cola operativa financiera", async ({ page }) => {
    await openViaticos(page, "jefe_financiero", "Cola de revision — Finanzas");
    await expect(page.getByRole("button", { name: /Agosto de 2026.*expediente/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Septiembre de 2026.*expediente/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Octubre de 2026.*expediente/i })).toBeVisible();
    await page.getByRole("button", { name: /Prueba comercial/ }).click();
    await expect(page.getByText("Quevedo", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Riobamba", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/Devolucion sin tarjeta \(aprobada por Talento\)/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Pagar mes completo", exact: true })).toBeVisible();
    await expect(page.getByText("Incluido en pago mensual", { exact: true }).first()).toBeVisible();
  });
});
