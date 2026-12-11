// Muestra anonima basada en filas reales de produccion. Solo intercepta la API
// desde Playwright: no copia datos ni escribe en Neon o en la base de staging.
const { test, expect } = require("@playwright/test");
const { loginAs } = require("./helpers/session");

const API_PATTERN = "**/api/v1/viaticos**";
const email = "prueba.comercial@staging.invalid";

const allowances = [
  { id: 386, source_id: 455, source_type: "operational_exit", requester_email: email, visit_date: "2026-09-16", city: "Riobamba", reference_name: "Cliente E2E", workflow_status: "enviado_por_completar", processing_state: "sin_procesar", status: "pending", classification_completed: true, amount: 0, distance_km: 0, km_rate_applied: null, hora_entrada: "2026-09-16T14:12:16.085Z", hora_salida: "2026-09-17T14:02:12.455Z" },
  { id: 373, source_id: 447, source_type: "operational_exit", requester_email: email, visit_date: "2026-09-16", city: "Riobamba", reference_name: "Cliente E2E", workflow_status: "enviado_por_completar", processing_state: "sin_procesar", status: "pending", classification_completed: true, amount: 21.87, distance_km: 0, km_rate_applied: null, hora_entrada: "2026-09-16T11:31:31.214Z", hora_salida: "2026-09-16T11:31:49.806Z" },
  { id: 374, source_id: 448, source_type: "operational_exit", requester_email: email, visit_date: "2026-09-16", city: "Riobamba", reference_name: "Cliente E2E", workflow_status: "enviado_por_completar", processing_state: "sin_procesar", status: "pending", classification_completed: true, amount: 0, distance_km: 0, km_rate_applied: null, hora_entrada: "2026-09-16T11:33:03.515Z", hora_salida: "2026-09-16T11:33:26.068Z" },
  { id: 375, source_id: 449, source_type: "operational_exit", requester_email: email, visit_date: "2026-09-16", city: "Riobamba", reference_name: "Cliente E2E", workflow_status: "enviado_por_completar", processing_state: "sin_procesar", status: "pending", classification_completed: true, amount: 0, distance_km: 0, km_rate_applied: null, hora_entrada: "2026-09-16T11:34:02.134Z", hora_salida: "2026-09-16T11:34:44.236Z" },
];

const invoices = {
  386: [
    { id: 114, supplier_ruc: "1791251237001", supplier_name: "Proveedor de telecomunicaciones", issue_date: "2026-09-16", total: 1.05, category: "telecomunicaciones", status: "clasificada", sri_enrichment_status: "retry", sequential: "037496650", lines: [] },
    { id: 115, supplier_ruc: "0601234567001", supplier_name: "Proveedor de alimentos", issue_date: "2026-09-16", total: 13, category: "alimentacion", status: "clasificada", sri_enrichment_status: "enriched", sequential: "000049130", lines: [{ id: 1, description: "CHULETA ASADA", suggested_category: "alimentacion", subtotal: 13 }] },
    { id: 122, supplier_ruc: "1799876543001", supplier_name: "Plataforma de pedidos", issue_date: "2026-09-16", total: 7.82, category: null, status: "pendiente_clasificacion", sri_enrichment_status: "retry", sequential: "000008580", lines: [] },
  ],
};

test("muestra la salida larga, advierte salidas casi instantaneas y categoriza telecomunicaciones", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });

  await loginAs(page, "comercial");
  await page.route(API_PATTERN, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    let data = [];
    if (path === "/viaticos" && request.method() === "GET") data = allowances;
    else if (path === "/viaticos/candidates") data = [];
    else if (path === "/viaticos/config/policy") data = {};
    else if (path === "/viaticos/config/km-rates") data = [];
    else if (/^\/viaticos\/\d+\/invoices$/.test(path)) data = invoices[Number(path.split("/")[2])] || [];
    else if (path === "/viaticos/invoice-inbox") data = { items: [], mailboxes: [] };
    else if (path.startsWith("/viaticos/month/review")) data = {};
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data }) });
  });

  await page.goto("/dashboard/finanzas/viaticos");
  await expect(page.getByRole("heading", { name: "Mis viaticos" })).toBeVisible();
  await page.getByRole("button", { name: "Abrir wizard" }).click();
  await expect(page.getByText("Riobamba · 16 sept al 17 sept · 2 dias")).toBeVisible();
  await expect(page.getByRole("status", { name: "Posibles salidas duplicadas" })).toContainText("3 salidas");
  await expect(page.getByText("Posible duplicada")).toHaveCount(3);
  await expect(page.getByText("Proveedor de telecomunicaciones")).toBeVisible();
  await expect(page.getByText("RUC / identificación tributaria").first()).toBeVisible();
  await expect(page.getByText("1791251237001")).toBeVisible();
  await expect(page.getByText("$21,87").first()).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Tipo de gasto" }).first()).toHaveValue("telecomunicaciones");
  await page.screenshot({ path: "e2e/.results/viaticos-production-sample.png", fullPage: true });
  expect(errors).toEqual([]);
});
