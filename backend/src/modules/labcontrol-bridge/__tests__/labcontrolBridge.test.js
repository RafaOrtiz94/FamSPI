// OQ-LC-INT-002 (autenticación del bridge) y lecturas de la Fase 1.
jest.mock("../../../config/db", () => ({ query: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
const mockVerify = jest.fn();
jest.mock("google-auth-library", () => ({ OAuth2Client: jest.fn(() => ({ verifyIdToken: mockVerify })) }));
const mockReceipts = { ensureReceipt: jest.fn(), respondPublicReceipt: jest.fn() };
jest.mock("../../consumable-files/consumableReceipts.service", () => mockReceipts);
const mockFiles = { getBaseConsumptionMap: jest.fn(), createOrder: jest.fn() };
jest.mock("../../consumable-files/consumableFiles.service", () => mockFiles);

const crypto = require("crypto");
const express = require("express");
const request = require("supertest");
const db = require("../../../config/db");
const router = require("../labcontrolBridge.routes");
const { verifySignature } = require("../labcontrolAuth.middleware");

const SECRET = "a".repeat(64);
const sign = (body = "", t = Math.floor(Date.now() / 1000), secret = SECRET) =>
  `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

const app = express();
app.use(express.json());
app.use("/internal/labcontrol/v1", router);
const PID = "11111111-1111-4111-8111-111111111111";

const ENV = { ...process.env };
beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...ENV, LABCONTROL_BRIDGE_ENABLED: "true", LABCONTROL_HMAC_IN: SECRET, NODE_ENV: "test" };
  delete process.env.LABCONTROL_SA_EMAIL;
});
afterAll(() => { process.env = ENV; });

const enabled = (on = true) => ({ rows: [{ id: 101, labcontrol_enabled: on }] });

describe("Autenticación del bridge", () => {
  test("apagado por defecto: 404 sin tocar la base", async () => {
    process.env.LABCONTROL_BRIDGE_ENABLED = "";
    await request(app).get("/internal/labcontrol/v1/clients/101").set("X-LC-Signature", sign()).expect(404);
    expect(db.query).not.toHaveBeenCalled();
  });

  test("sin firma, firma con otro secreto o vencida → 401", async () => {
    await request(app).get("/internal/labcontrol/v1/clients/101").expect(401);
    await request(app).get("/internal/labcontrol/v1/clients/101").set("X-LC-Signature", sign("", undefined, "b".repeat(64))).expect(401);
    await request(app).get("/internal/labcontrol/v1/clients/101").set("X-LC-Signature", sign("", Math.floor(Date.now() / 1000) - 301)).expect(401);
    expect(db.query).not.toHaveBeenCalled();
  });

  test("en producción exige la cuenta de servicio aunque la firma sea válida", async () => {
    process.env.NODE_ENV = "production";
    await request(app).get("/internal/labcontrol/v1/clients/101").set("X-LC-Signature", sign()).expect(401);
  });

  test("token OIDC de otra cuenta → 401; de la cuenta correcta → pasa", async () => {
    Object.assign(process.env, { LABCONTROL_SA_EMAIL: "labcontrol-api@famlab-prod.iam.gserviceaccount.com", LABCONTROL_OIDC_AUDIENCE: "https://spi" });
    mockVerify.mockResolvedValueOnce({ getPayload: () => ({ email: "otro@x.iam.gserviceaccount.com", email_verified: true }) });
    await request(app).get("/internal/labcontrol/v1/clients/101").set("Authorization", "Bearer t").set("X-LC-Signature", sign()).expect(401);
    mockVerify.mockResolvedValueOnce({ getPayload: () => ({ email: "labcontrol-api@famlab-prod.iam.gserviceaccount.com", email_verified: true }) });
    db.query.mockResolvedValueOnce(enabled()).mockResolvedValueOnce({ rows: [{ id: 101, razon_social: "Lab" }] }).mockResolvedValueOnce({ rows: [] });
    await request(app).get("/internal/labcontrol/v1/clients/101").set("Authorization", "Bearer t").set("X-LC-Signature", sign()).expect(200);
    expect(mockVerify).toHaveBeenLastCalledWith({ idToken: "t", audience: "https://spi" });
  });

  test("verifySignature rechaza formatos inválidos", () => {
    expect(verifySignature("t=1,v1=zz", SECRET, "")).toBe(false);
    expect(verifySignature("", SECRET, "")).toBe(false);
  });
});

describe("Lecturas", () => {
  test("cliente no habilitado → 403; inexistente → 404", async () => {
    db.query.mockResolvedValueOnce(enabled(false));
    const r = await request(app).get("/internal/labcontrol/v1/clients/101").set("X-LC-Signature", sign()).expect(403);
    expect(r.body.code).toBe("LC_CLIENT_NOT_ENABLED");
    db.query.mockResolvedValueOnce({ rows: [] });
    await request(app).get("/internal/labcontrol/v1/clients/999").set("X-LC-Signature", sign()).expect(404);
  });

  test("cliente con sedes", async () => {
    db.query.mockResolvedValueOnce(enabled())
      .mockResolvedValueOnce({ rows: [{ id: 101, razon_social: "Laboratorio Demo S.A.", nombre_comercial: "Lab Demo" }] })
      .mockResolvedValueOnce({ rows: [{ id: 501, name: "Matriz", is_main: true }] });
    const r = await request(app).get("/internal/labcontrol/v1/clients/101").set("X-LC-Signature", sign()).expect(200);
    expect(r.body).toMatchObject({ id: 101, nombre_comercial: "Lab Demo", sites: [{ id: 501, name: "Matriz" }] });
  });

  test("procesos: traduce public/private a publica/privada y filtra por estado", async () => {
    db.query.mockResolvedValueOnce(enabled()).mockResolvedValueOnce({ rows: [
      { id: PID, purchase_type: "public", status: "registered", areas: [] },
      { id: PID, purchase_type: "private", status: "registered", areas: [] },
    ] });
    const r = await request(app).get("/internal/labcontrol/v1/clients/101/processes").set("X-LC-Signature", sign()).expect(200);
    expect(r.body.map((p) => p.purchase_type)).toEqual(["publica", "privada"]);
    expect(db.query.mock.calls[1][1]).toEqual([101, "registered"]);
    await request(app).get("/internal/labcontrol/v1/clients/101/processes?status=x").set("X-LC-Signature", sign()).expect(400);
  });

  test("techos: solo si el cliente del expediente está habilitado; números como número", async () => {
    db.query.mockResolvedValueOnce({ rows: [{ client_id: 202, labcontrol_enabled: false }] });
    await request(app).get(`/internal/labcontrol/v1/processes/${PID}/limits`).set("X-LC-Signature", sign()).expect(403);
    db.query.mockResolvedValueOnce({ rows: [{ client_id: 101, labcontrol_enabled: true }] })
      .mockResolvedValueOnce({ rows: [{ line_id: "7001", section_id: "1", item_name: "ALB2", units_per_box: "300.000", max_units: "24.000" }] });
    const r = await request(app).get(`/internal/labcontrol/v1/processes/${PID}/limits`).set("X-LC-Signature", sign()).expect(200);
    expect(r.body[0]).toMatchObject({ line_id: 7001, units_per_box: 300, max_units: 24 });
  });

  test("parámetros inválidos → 400 sin consultar", async () => {
    await request(app).get("/internal/labcontrol/v1/clients/abc").set("X-LC-Signature", sign()).expect(400);
    await request(app).get("/internal/labcontrol/v1/processes/no-uuid/limits").set("X-LC-Signature", sign()).expect(400);
    await request(app).get("/internal/labcontrol/v1/catalog?updated_since=ayer").set("X-LC-Signature", sign()).expect(400);
    expect(db.query).not.toHaveBeenCalled();
  });

  test("catálogo paginado: next_cursor cuando hay más de una página", async () => {
    const rows = Array.from({ length: 501 }, (_, i) => ({ id: i + 1, root_id: i + 1, factor: "1", name: `P${i + 1}`, units_per_kit: "100" }));
    db.query.mockResolvedValueOnce({ rows });
    const r = await request(app).get("/internal/labcontrol/v1/catalog").set("X-LC-Signature", sign()).expect(200);
    expect(r.body.items).toHaveLength(500);
    expect(r.body.next_cursor).toBe("500");
    expect(r.body.items[0]).toMatchObject({ id: 1, factor: 1, units_per_kit: 100 });
  });
});

describe("Fase 2: despachos y recepciones", () => {
  const BATCH = "bbbbbbbb-0000-4000-8000-000000000001";
  const post = (body, key = "receipt:1") => {
    const raw = JSON.stringify(body);
    return request(app).post("/internal/labcontrol/v1/receipts").set("Content-Type", "application/json")
      .set("Idempotency-Key", key).set("X-LC-Signature", sign(raw)).send(raw);
  };

  test("despachos: exige since y convierte números", async () => {
    await request(app).get("/internal/labcontrol/v1/clients/101/dispatches").set("X-LC-Signature", sign()).expect(400);
    db.query.mockResolvedValueOnce(enabled()).mockResolvedValueOnce({ rows: [{ dispatch_batch_id: BATCH, order_id: "55",
      lines: [{ dispatch_line_id: "8001", packages: "3.000", units_per_box: "300.000", sent_units: "900.000" }] }] });
    const r = await request(app).get("/internal/labcontrol/v1/clients/101/dispatches?since=2026-11-01T00:00:00Z").set("X-LC-Signature", sign()).expect(200);
    expect(r.body[0]).toMatchObject({ order_id: 55, lines: [{ dispatch_line_id: 8001, packages: 3, units_per_box: 300, sent_units: 900 }] });
    expect(db.query.mock.calls[1][1]).toEqual([101, "2026-11-01T00:00:00.000Z"]);
  });

  test("recepción: la firma cubre el cuerpo (cuerpo alterado → 401)", async () => {
    const raw = JSON.stringify({ dispatch_batch_id: BATCH, status: "received", receiver_name: "Ana" });
    await request(app).post("/internal/labcontrol/v1/receipts").set("Content-Type", "application/json").set("Idempotency-Key", "k")
      .set("X-LC-Signature", sign(raw)).send(raw.replace("Ana", "Eva")).expect(401);
    expect(db.query).not.toHaveBeenCalled();
  });

  test("recepción: reutiliza el servicio del QR, marca el origen LabControl y guarda la respuesta", async () => {
    db.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ labcontrol_enabled: true }] }).mockResolvedValueOnce({ rows: [] });
    mockReceipts.ensureReceipt.mockResolvedValueOnce({ token: "tok_abcdefghijklmnopqrstuvwxyz" });
    mockReceipts.respondPublicReceipt.mockResolvedValueOnce();
    const r = await post({ dispatch_batch_id: BATCH, status: "discrepancy", receiver_name: "Bodega Uno", notes: "Faltó 1",
      lines: [{ dispatch_line_id: 8001, received_units: 600 }] }).expect(200);
    expect(r.body).toEqual({ ok: true, status: "discrepancy" });
    expect(mockReceipts.respondPublicReceipt).toHaveBeenCalledWith(expect.objectContaining({
      token: "tok_abcdefghijklmnopqrstuvwxyz", decision: "discrepancy", receiverName: "Bodega Uno (LabControl)",
      receivedLines: [{ id: 8001, received_units: 600 }], ip: "labcontrol" }));
    expect(db.query.mock.calls[2][0]).toContain("labcontrol_bridge_requests");
  });

  test("recepción ya respondida por QR → 409 (y queda guardada para reintentos)", async () => {
    db.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ labcontrol_enabled: true }] }).mockResolvedValueOnce({ rows: [] });
    mockReceipts.ensureReceipt.mockResolvedValueOnce({ token: "tok_abcdefghijklmnopqrstuvwxyz" });
    mockReceipts.respondPublicReceipt.mockRejectedValueOnce(Object.assign(new Error("Esta entrega ya fue respondida"), { status: 409, code: "RECEIPT_ALREADY_RESPONDED" }));
    const r = await post({ dispatch_batch_id: BATCH, status: "received", receiver_name: "Bodega Uno" }, "receipt:2").expect(409);
    expect(r.body.code).toBe("RECEIPT_ALREADY_RESPONDED");
  });

  test("recepción reintentada con la misma clave devuelve la respuesta original sin volver a registrar", async () => {
    db.query.mockResolvedValueOnce({ rows: [{ status: 200, response: { ok: true, status: "received" } }] });
    await post({ dispatch_batch_id: BATCH, status: "received", receiver_name: "Bodega Uno" }, "receipt:1").expect(200);
    expect(mockReceipts.respondPublicReceipt).not.toHaveBeenCalled();
  });

  test("recepción de un cliente no habilitado → 403; datos inválidos → 400", async () => {
    db.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ labcontrol_enabled: false }] });
    await post({ dispatch_batch_id: BATCH, status: "received", receiver_name: "Bodega Uno" }, "receipt:3").expect(403);
    await post({ dispatch_batch_id: "x", status: "received", receiver_name: "Bodega Uno" }, "receipt:4").expect(400);
    await post({ dispatch_batch_id: BATCH, status: "ok", receiver_name: "Bodega Uno" }, "receipt:5").expect(400);
  });
});

describe("Fase 3 · saldo y pedidos (OQ-LC-ORD-002, lado SPI)", () => {
  const fileOk = { rows: [{ client_id: 101, labcontrol_enabled: true }] };
  const post = (body, key = "suggestion:abc") => {
    const raw = JSON.stringify(body);
    return request(app).post(`/internal/labcontrol/v1/processes/${PID}/orders`)
      .set("X-LC-Signature", sign(raw)).set("Idempotency-Key", key).set("Content-Type", "application/json").send(raw);
  };
  const body = { period: "2026-12", source_ref: "labcontrol:suggestion:abc", requested_by_email: "jefe@lab.test", lines: [{ line_id: 7101, requested_units: 2400 }] };

  test("saldo = máximo − lo ya pedido, con la misma función del SPI; nunca negativo", async () => {
    db.query.mockResolvedValueOnce(fileOk).mockResolvedValueOnce({ rows: [{ id: "7101", max_units: "4800" }, { id: "7102", max_units: "800" }] });
    mockFiles.getBaseConsumptionMap.mockResolvedValueOnce(new Map([[7101, 1800], [7102, 900]]));
    const r = await request(app).get(`/internal/labcontrol/v1/processes/${PID}/balance`).set("X-LC-Signature", sign()).expect(200);
    expect(r.body).toEqual([
      { line_id: 7101, max_units: 4800, consumed_units: 1800, available_units: 3000 },
      { line_id: 7102, max_units: 800, consumed_units: 900, available_units: 0 },
    ]);
    expect(mockFiles.getBaseConsumptionMap).toHaveBeenCalledWith(PID);
  });

  test("cliente no habilitado → 403 en saldo", async () => {
    db.query.mockResolvedValueOnce({ rows: [{ client_id: 101, labcontrol_enabled: false }] });
    await request(app).get(`/internal/labcontrol/v1/processes/${PID}/balance`).set("X-LC-Signature", sign()).expect(403);
  });

  test("valida el pedido antes de tocar la base", async () => {
    await post({ ...body, period: "2026-13" }).expect(400);
    await post({ ...body, lines: [] }).expect(400);
    await post({ ...body, lines: [{ line_id: 7101, requested_units: 0 }] }).expect(400);
    await post(body, "").expect(400);
    expect(db.query).not.toHaveBeenCalled();
  });

  test("crea el pedido con el usuario técnico, deja rastro en notas y responde el id", async () => {
    process.env.LABCONTROL_SPI_USER_EMAIL = "labcontrol@fam-project.test";
    db.query
      .mockResolvedValueOnce({ rows: [] })                                   // sin respuesta previa para la clave
      .mockResolvedValueOnce(fileOk)
      .mockResolvedValueOnce({ rows: [{ id: 77, role: "backoffice", email: "labcontrol@fam-project.test" }] })
      .mockResolvedValueOnce({ rows: [] });                                  // guarda la respuesta
    mockFiles.createOrder.mockResolvedValueOnce({ orders: [{ id: "9100", status: "approved", notes: "Pedido desde LabControl [labcontrol:suggestion:abc] · aprobado por jefe@lab.test" }] });
    const r = await post(body).expect(201);
    expect(r.body).toEqual({ order_id: 9100, status: "approved" });
    const arg = mockFiles.createOrder.mock.calls[0][0];
    expect(arg).toMatchObject({ fileId: PID, period: "2026-12", user: { id: 77 }, lines: [{ consumable_file_line_id: 7101, requested_new_units: 2400 }] });
    expect(arg.notes).toContain("[labcontrol:suggestion:abc]");
    expect(db.query.mock.calls[3][1]).toEqual(["suggestion:abc", `/processes/${PID}/orders`, 201, { order_id: 9100, status: "approved" }]);
  });

  test("la misma clave devuelve la respuesta guardada sin crear otro pedido", async () => {
    db.query.mockResolvedValueOnce({ rows: [{ status: 201, response: { order_id: 9100, status: "approved" } }] });
    const r = await post(body).expect(201);
    expect(r.body.order_id).toBe(9100);
    expect(mockFiles.createOrder).not.toHaveBeenCalled();
  });

  test("sin usuario técnico configurado → 503 (configuración, no error del cliente)", async () => {
    delete process.env.LABCONTROL_SPI_USER_EMAIL;
    db.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(fileOk);
    const r = await post(body).expect(503);
    expect(r.body.code).toBe("LC_TECH_USER_MISSING");
    expect(mockFiles.createOrder).not.toHaveBeenCalled();
  });

  test("estado de un pedido solo dentro de su expediente", async () => {
    db.query.mockResolvedValueOnce(fileOk).mockResolvedValueOnce({ rows: [{ id: "9100", status: "partially_dispatched", period: "2026-12" }] });
    const r = await request(app).get(`/internal/labcontrol/v1/processes/${PID}/orders/9100`).set("X-LC-Signature", sign()).expect(200);
    expect(r.body).toMatchObject({ order_id: 9100, status: "partially_dispatched" });
    expect(db.query.mock.calls[1][1]).toEqual([9100, PID]);
    db.query.mockResolvedValueOnce(fileOk).mockResolvedValueOnce({ rows: [] });
    await request(app).get(`/internal/labcontrol/v1/processes/${PID}/orders/9100`).set("X-LC-Signature", sign()).expect(404);
  });
});
