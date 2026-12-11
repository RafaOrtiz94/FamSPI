// API interna de solo lectura para FAM ERP: apagada por defecto, firma HMAC y forma de las ofertas y contratos.
jest.mock("../../../config/db", () => ({ query: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("../../notifications/notificationManager", () => ({ sendNotification: jest.fn() }));
jest.mock("../../consumable-files/erpDispatches.service", () => ({ syncErpDispatches: jest.fn(async ({ dispatches }) => ({ received: dispatches.length, stored: dispatches.length })) }));
jest.mock("google-auth-library", () => ({ OAuth2Client: jest.fn(() => ({ verifyIdToken: jest.fn() })) }));

const crypto = require("crypto");
const express = require("express");
const request = require("supertest");
const db = require("../../../config/db");
const router = require("../erpBridge.routes");

const SECRET = "e".repeat(64);
const sign = (t = Math.floor(Date.now() / 1000), secret = SECRET) => `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.`).digest("hex")}`;
const app = express();
app.use("/internal/erp/v1", router);
const ENV = { ...process.env };
beforeEach(() => { jest.clearAllMocks(); process.env = { ...ENV, ERP_BRIDGE_ENABLED: "true", ERP_BRIDGE_HMAC: SECRET }; });
afterAll(() => { process.env = ENV; });

describe("Autenticación del bridge del ERP", () => {
  test("apagado por defecto: 404 sin tocar la base", async () => {
    process.env.ERP_BRIDGE_ENABLED = "";
    await request(app).get("/internal/erp/v1/offers").set("x-erp-signature", sign()).expect(404);
    expect(db.query).not.toHaveBeenCalled();
  });
  test("firma ausente, de otra clave o vencida: 401", async () => {
    await request(app).get("/internal/erp/v1/offers").expect(401);
    await request(app).get("/internal/erp/v1/offers").set("x-erp-signature", sign(undefined, "otra")).expect(401);
    await request(app).get("/internal/erp/v1/offers").set("x-erp-signature", sign(Math.floor(Date.now() / 1000) - 1000)).expect(401);
    expect(db.query).not.toHaveBeenCalled();
  });
  test("solo lectura: POST 405", async () => {
    await request(app).post("/internal/erp/v1/offers").set("x-erp-signature", sign()).expect(405);
  });
});

describe("Lecturas", () => {
  test("ofertas: filas de todas las secciones con precio (coma decimal) y cursor de paginación", async () => {
    db.query.mockResolvedValueOnce({ rows: [{ id: 7, version_number: 2, status: "accepted", business_case_id: "bc-1", private_purchase_id: null, updated_at: "2026-11-10T16:00:00Z",
      tax_id: "1799001019001", client_name: "Hospital", purchase_type: "comodato",
      pricing_payload: { sections: { reactivo: [{ code: "0711", product: "ALB2", annualQty: 12, kitPrice: "95,50" }], consumible: [{ code: "X", product: "Copas", annualQty: "0", kitPrice: 3 }] } } }] });
    const r = await request(app).get("/internal/erp/v1/offers?updated_since=2026-11-01T00:00:00Z").set("x-erp-signature", sign()).expect(200);
    expect(r.body.next_cursor).toBeNull();
    expect(r.body.items[0]).toMatchObject({ id: 7, source_type: "business_case", status: "accepted", tax_id: "1799001019001" });
    expect(r.body.items[0].lines).toEqual([expect.objectContaining({ code: "0711", annual_qty: 12, kit_price: 95.5 }), expect.objectContaining({ code: "X", annual_qty: 0 })]);
    expect(db.query.mock.calls[0][1][0]).toBe("2026-11-01T00:00:00.000Z");
  });
  test("cursor inválido: 400", async () => {
    await request(app).get("/internal/erp/v1/offers?cursor=1;DROP").set("x-erp-signature", sign()).expect(400);
  });
  test("contratos: lo pendiente de despacho no es negativo", async () => {
    db.query.mockResolvedValueOnce({ rows: [{ file_id: "f1", business_case_id: null, tax_id: null, client_name: "Proceso X", contract_start: null, contract_end: null,
      lines: [{ catalog_consumable_id: 5, supplier_code: "C1", item_name: "Kit", units_per_box: 1, max_units: 100, ordered_units: 10, dispatched_units: 12, dispatched_90d_units: 4 }] }] });
    const r = await request(app).get("/internal/erp/v1/demand").set("x-erp-signature", sign()).expect(200);
    expect(r.body.contracts[0]).toMatchObject({ file_id: "f1", tax_id: null, client_name: "Proceso X" });
    expect(r.body.contracts[0].lines[0]).toMatchObject({ ordered_units: 10, pending_dispatch_units: 0, dispatched_90d_units: 4 });
  });
});

describe("Egresos de Silver (ADR-005)", () => {
  const jsonApp = express();
  jsonApp.use(express.json());
  jsonApp.use("/internal/erp/v1", router);
  const signBody = (body, secret = SECRET) => {
    const t = Math.floor(Date.now() / 1000);
    return `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${JSON.stringify(body)}`).digest("hex")}`;
  };
  test("POST firmado se acepta; firma de otro cuerpo 401", async () => {
    const body = { agent: "x", dispatches: [{ number: "1" }] };
    const r = await request(jsonApp).post("/internal/erp/v1/consumables/erp-dispatches").set("x-erp-signature", signBody(body)).send(body).expect(200);
    expect(r.body).toMatchObject({ ok: true, received: 1 });
    await request(jsonApp).post("/internal/erp/v1/consumables/erp-dispatches").set("x-erp-signature", signBody({ otro: 1 })).send(body).expect(401);
  });
});
