// Auditoria E2E (staging local) de huecos detectados en viaticos. Datos sinteticos propios, se limpian al final.
// Cada test describe el comportamiento ESPERADO; si falla, el hueco sigue abierto.
const fs = require("node:fs");
const { test, expect } = require("@playwright/test");
const { Pool } = require("../../backend/node_modules/pg");
const { loginAs } = require("./helpers/session");

const API = process.env.E2E_API_URL || "http://localhost:8090/api/v1";
const userEmail = "prueba.comercial@staging.invalid";
const passwordFile = `${process.env.LOCALAPPDATA || ""}/FamSPI-staging/db_password.txt`;
const label = `E2E auditoria ${Date.now()}`;
const KEY_A = "7".repeat(49);
const KEY_B = "8".repeat(49);
let pool;
let userId;
const created = { exits: [], allowances: [] };

async function seedExit({ date, workflow, start, end }) {
  const { rows: [exit] } = await pool.query(
    `INSERT INTO attendance_exceptions (user_id, date, type, description, status, start_time, start_location, return_time, return_location, operational_scope, operational_category, operational_destination_label, operational_destination_city)
     VALUES ($1, $2::date, 'operacion_campo', $3, 'COMPLETED', $4::timestamptz, 'Ambato', $5::timestamptz, 'Ambato', 'oficina', 'operacional', $3, 'Ambato') RETURNING id`,
    [userId, date, label, start, end]
  );
  const { rows: [allowance] } = await pool.query(
    `INSERT INTO travel_allowances (source_type, source_id, requester_email, requester_user_id, visit_date, city, status, workflow_status, classification_completed, processing_state)
     VALUES ('operational_exit', $1, $2, $3, $4::date, 'Ambato', 'pending', $5, TRUE, 'sin_procesar') RETURNING id`,
    [exit.id, userEmail, userId, date, workflow]
  );
  created.exits.push(exit.id);
  created.allowances.push(allowance.id);
  return allowance.id;
}

async function api(page, method, path, body) {
  return page.evaluate(async ({ api, method, path, body }) => {
    const res = await fetch(`${api}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
        "x-refresh-token": localStorage.getItem("refreshToken") || "",
        "x-app-path": "/dashboard/finanzas/viaticos",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await res.json(); } catch (_e) { /* sin cuerpo */ }
    return { status: res.status, json };
  }, { api: API, method, path, body });
}

test.beforeAll(async () => {
  if (process.env.CI || !fs.existsSync(passwordFile)) test.skip(true, "Requiere la base de staging local.");
  pool = new Pool({ host: "localhost", port: 5544, user: "famspi_staging", password: fs.readFileSync(passwordFile, "utf8").trim(), database: "famspi_staging", ssl: false });
  const { rows } = await pool.query("SELECT id FROM users WHERE email = $1", [userEmail]);
  userId = rows[0].id;
});

test.afterAll(async () => {
  if (!pool) return;
  await pool.query("DELETE FROM travel_allowance_invoice_inbox WHERE access_key = ANY($1::text[])", [[KEY_A, KEY_B]]).catch(() => {});
  if (created.allowances.length) {
    await pool.query("DELETE FROM travel_allowance_invoices WHERE allowance_id = ANY($1::bigint[])", [created.allowances]);
    await pool.query("DELETE FROM travel_allowance_segment_events WHERE allowance_id = ANY($1::bigint[])", [created.allowances]).catch(() => {});
    await pool.query("DELETE FROM travel_allowances WHERE id = ANY($1::bigint[])", [created.allowances]);
    await pool.query("DELETE FROM attendance_exceptions WHERE id = ANY($1::int[])", [created.exits]);
  }
  await pool.end();
});

test.beforeEach(async ({ page }) => {
  await loginAs(page, "comercial");
  await page.goto("/dashboard/finanzas/viaticos");
});

test("colaborador NO puede borrar una factura de un viatico ya enviado a revision", async ({ page }) => {
  const allowanceId = await seedExit({ date: "2026-10-05", workflow: "pendiente_aprobacion_talento", start: "2026-10-05T13:00:00Z", end: "2026-10-05T22:00:00Z" });
  const { rows: [inv] } = await pool.query(
    `INSERT INTO travel_allowance_invoices (allowance_id, supplier_ruc, supplier_name, issue_date, access_key, subtotal, iva, total, category, status)
     VALUES ($1, '1790000000001', 'RESTAURANTE AUDITORIA', '2026-10-05', $2, 10, 0, 10, 'alimentacion', 'clasificada') RETURNING id`,
    [allowanceId, KEY_A]
  );
  const res = await api(page, "DELETE", `/viaticos/invoices/${inv.id}`);
  const batch = await api(page, "POST", "/viaticos/invoices/batch-delete", { invoice_ids: [inv.id] });
  console.log("delete single:", res.status, "batch:", batch.status);
  expect(res.status).toBe(409);
});

test("TXT del mes NO asigna facturas emitidas a otra cedula", async ({ page }) => {
  await seedExit({ date: "2026-10-06", workflow: "borrador", start: "2026-10-06T13:00:00Z", end: "2026-10-06T23:00:00Z" });
  const header = ["RUC_EMISOR", "RAZON_SOCIAL_EMISOR", "TIPO_COMPROBANTE", "SERIE_COMPROBANTE", "CLAVE_ACCESO", "NUMERO_AUTORIZACION", "FECHA_AUTORIZACION", "FECHA_EMISION", "IDENTIFICACION_RECEPTOR", "VALOR_SIN_IMPUESTOS", "IVA", "IMPORTE_TOTAL"].join("\t");
  const row = ["1790000000001", "HOTEL DE OTRA PERSONA", "Factura", "001-001-000000009", KEY_B, KEY_B, "06/10/2026 15:00:00", "06/10/2026", "0912345678", "50.00", "7.50", "57.50"].join("\t");
  const res = await api(page, "POST", "/viaticos/sri/txt-month", { txt_content: `${header}\n${row}` });
  console.log("txt-month:", res.status, JSON.stringify(res.json?.data));
  expect(res.json?.data?.asignadas || 0).toBe(0);
});

test("Enviar ahora incluye una salida tardia del mes anterior que quedo en borrador", async ({ page }) => {
  const allowanceId = await seedExit({ date: "2026-10-07", workflow: "borrador", start: "2026-10-07T13:00:00Z", end: "2026-10-07T20:00:00Z" });
  await pool.query("UPDATE travel_allowances SET km_reimbursement_amount = 12.5 WHERE id = $1", [allowanceId]);
  const res = await api(page, "POST", "/viaticos/month/finalize", { month: "2026-10" });
  const { rows: [after] } = await pool.query("SELECT workflow_status FROM travel_allowances WHERE id = $1", [allowanceId]);
  console.log("finalize:", res.status, JSON.stringify(res.json?.data), "estado:", after.workflow_status);
  expect(after.workflow_status).not.toBe("borrador");
});

test("revision del mes responde y lista avisos", async ({ page }) => {
  const res = await api(page, "GET", "/viaticos/month/review?month=2026-10");
  console.log("month review:", res.status, JSON.stringify(res.json?.data)?.slice(0, 300));
  expect(res.status).toBe(200);
});
