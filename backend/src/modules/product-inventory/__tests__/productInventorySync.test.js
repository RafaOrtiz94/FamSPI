// Sincronizacion en vivo con Silver (ADR-004): validacion de filas, firma del POST y decisiones aplicar/igual/rechazar.
jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("../../notifications/notificationManager", () => ({ sendNotification: jest.fn() }));
jest.mock("google-auth-library", () => ({ OAuth2Client: jest.fn(() => ({ verifyIdToken: jest.fn() })) }));

const crypto = require("crypto");
const express = require("express");
const request = require("supertest");
const db = require("../../../config/db");
const notificationManager = require("../../notifications/notificationManager");
const { syncSnapshot, normalizeSyncRows } = require("../productInventorySync.service");
const router = require("../../erp-bridge/erpBridge.routes");

const row = (code, stock, extra = {}) => ({
  product_code: code, product_name: `Producto ${code}`, warehouse: "BG1", lot: `L-${code}`,
  product_stock: stock, lot_stock: stock, expires_at: "2027-01-31", manufactured_at: null, ...extra,
});

// Cliente transaccional simulado: responde por el texto de la consulta.
function mockClient({ current = null, currentRows = [], state = null } = {}) {
  const calls = [];
  const client = {
    calls,
    release: jest.fn(),
    query: jest.fn(async (sql, params) => {
      calls.push(sql);
      if (sql.includes("SELECT id, source, content_hash")) return { rows: current ? [current] : [] };
      if (sql.includes("SELECT last_result")) return { rows: state ? [state] : [] };
      if (sql.includes("SELECT l.product_code, l.product_name")) return { rows: currentRows };
      if (sql.includes("INSERT INTO public.product_inventory_imports")) return { rows: [{ id: 99, source: params[4] }] };
      if (sql.includes("DELETE FROM public.product_inventory_imports")) return { rowCount: 3 };
      return { rows: [], rowCount: 0 };
    }),
  };
  db.getClient.mockResolvedValue(client);
  return client;
}

beforeEach(() => jest.clearAllMocks());

describe("normalizeSyncRows", () => {
  test("normaliza textos, numeros y fechas", () => {
    const [r] = normalizeSyncRows([{ product_code: " A1 ", product_stock: "5", lot_stock: 2, expires_at: "2027-01-31T00:00:00Z", lot: "" }]);
    expect(r).toMatchObject({ product_code: "A1", product_stock: 5, lot_stock: 2, expires_at: "2027-01-31", lot: null, manufactured_at: null });
  });
  test("rechaza la foto entera si hay una fila invalida o viene vacia", () => {
    expect(() => normalizeSyncRows([])).toThrow("no trae filas");
    expect(() => normalizeSyncRows([row("A", 1), { product_code: "", lot_stock: "x" }])).toThrow("filas invalidas");
    expect(() => normalizeSyncRows([row("A", 1, { expires_at: "31/01/2027" })])).toThrow("filas invalidas");
  });
});

describe("syncSnapshot", () => {
  test("misma huella que la vigente de Silver: solo renueva la hora", async () => {
    const rows = [row("A", 1)];
    const hash = require("../productInventory.service").snapshotHash(normalizeSyncRows(rows));
    const client = mockClient({ current: { id: 7, source: "oracle_sync", content_hash: hash } });
    const r = await syncSnapshot({ rows });
    expect(r).toEqual({ result: "unchanged", import_id: 7 });
    expect(client.calls.some((q) => q.includes("SET uploaded_at = NOW()"))).toBe(true);
    expect(client.calls.some((q) => q.includes("INSERT INTO public.product_inventory_imports"))).toBe(false);
  });

  test("desaparece >= 20 % de productos: rechaza, mantiene la anterior y avisa una vez", async () => {
    const before = ["A", "B", "C", "D", "E", "F"].map((c) => ({ product_code: c, product_name: c, product_stock: 1, warehouse: "BG1" }));
    db.query.mockResolvedValue({ rows: [{ id: 1 }, { id: 2 }] });
    const client = mockClient({ current: { id: 7, source: "oracle_sync", content_hash: "x" }, currentRows: before });
    const r = await syncSnapshot({ rows: [row("A", 1)] });
    expect(r.result).toBe("rejected");
    expect(r.warnings.map((w) => w.code)).toContain("MANY_REMOVED");
    expect(client.calls.some((q) => q.includes("INSERT INTO public.product_inventory_imports"))).toBe(false);
    expect(notificationManager.sendNotification).toHaveBeenCalledTimes(2);

    jest.clearAllMocks();
    mockClient({ current: { id: 7, source: "oracle_sync", content_hash: "x" }, currentRows: before, state: { last_result: "rejected" } });
    await syncSnapshot({ rows: [row("A", 1)] });
    expect(notificationManager.sendNotification).not.toHaveBeenCalled();
  });

  test("primera sincronizacion sobre un CSV: Silver manda, reemplaza aunque desaparezcan productos", async () => {
    const before = ["A", "B", "C", "D", "E", "F"].map((c) => ({ product_code: c, product_name: c, product_stock: 1, warehouse: "BG9" }));
    mockClient({ current: { id: 7, source: "csv", content_hash: "x" }, currentRows: before });
    const r = await syncSnapshot({ rows: [row("A", 1)] });
    expect(r.result).toBe("applied");
    expect(notificationManager.sendNotification).not.toHaveBeenCalled();
  });

  test("foto nueva valida: la deja vigente como oracle_sync y depura las intermedias", async () => {
    const client = mockClient({
      current: { id: 7, source: "csv", content_hash: "x" },
      currentRows: [{ product_code: "A", product_name: "A", product_stock: 1, warehouse: "BG1" }],
    });
    const r = await syncSnapshot({ rows: [row("A", 3), row("B", 2)], agent: "vm-iis" });
    expect(r).toMatchObject({ result: "applied", import_id: 99, pruned: 3, diff: { added: 1, removed: 0, changed: 1 } });
    expect(client.calls.some((q) => q.includes("pg_advisory_xact_lock"))).toBe(true);
    expect(client.query.mock.calls.find(([q]) => q.includes("INSERT INTO public.product_inventory_imports"))[1][4]).toBe("oracle_sync");
  });
});

describe("POST /internal/erp/v1/product-inventory/snapshot", () => {
  const SECRET = "f".repeat(64);
  const app = express();
  app.use(express.json());
  app.use("/internal/erp/v1", router);
  const signBody = (body, secret = SECRET) => {
    const t = Math.floor(Date.now() / 1000);
    return `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${JSON.stringify(body)}`).digest("hex")}`;
  };
  const ENV = { ...process.env };
  beforeEach(() => { process.env = { ...ENV, ERP_BRIDGE_ENABLED: "true", ERP_BRIDGE_HMAC: SECRET }; });
  afterAll(() => { process.env = ENV; });

  test("firma del cuerpo: otra clave o cuerpo alterado => 401", async () => {
    const body = { rows: [row("A", 1)] };
    await request(app).post("/internal/erp/v1/product-inventory/snapshot").set("x-erp-signature", signBody(body, "otra")).send(body).expect(401);
    await request(app).post("/internal/erp/v1/product-inventory/snapshot").set("x-erp-signature", signBody(body)).send({ rows: [row("A", 999)] }).expect(401);
    expect(db.getClient).not.toHaveBeenCalled();
  });

  test("firma valida y foto invalida => 400 sin tocar la base", async () => {
    const body = { rows: [] };
    const r = await request(app).post("/internal/erp/v1/product-inventory/snapshot").set("x-erp-signature", signBody(body)).send(body).expect(400);
    expect(r.body.code).toBe("SYNC_INVALID_SNAPSHOT");
    expect(db.getClient).not.toHaveBeenCalled();
  });

  test("dry_run compara sin escribir", async () => {
    db.query.mockResolvedValue({ rows: [] });
    const body = { dry_run: true, rows: [row("A", 1)] };
    const r = await request(app).post("/internal/erp/v1/product-inventory/snapshot").set("x-erp-signature", signBody(body)).send(body).expect(200);
    expect(r.body).toMatchObject({ ok: true, result: "dry_run", row_count: 1, lots: { lots_snapshot: 1, mismatch_count: 1 } });
    expect(db.getClient).not.toHaveBeenCalled();
  });

  test("otras escrituras siguen prohibidas", async () => {
    await request(app).post("/internal/erp/v1/offers").set("x-erp-signature", signBody({})).send({}).expect(405);
  });
});
