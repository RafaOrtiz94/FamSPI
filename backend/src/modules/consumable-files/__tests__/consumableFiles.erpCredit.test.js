// Crédito del cliente en FAM ERP al crear pedidos (SPI y LabControl). Apagado por omisión: sin la bandera no consulta nada.
jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const db = require("../../../config/db");
const erpCredit = require("../../../services/erpCredit.service");
const { createOrder } = require("../consumableFiles.service");

const FILE_ID = "11111111-1111-4111-8111-111111111111";
const user = { id: 9, role: "jefe_operaciones" };
let sql;
function mockClient() {
  sql = [];
  const client = {
    query: jest.fn(async (q) => {
      const text = typeof q === "string" ? q : q.text;
      sql.push(text);
      if (/FROM public\.consumable_files/.test(text)) return { rows: [{ id: FILE_ID, status: "registered", client_id: 77, metadata: {} }] };
      if (/FROM public\.client_requests/.test(text)) return { rows: [{ ruc_cedula: "1790011223001" }] };
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  db.getClient.mockResolvedValue(client);
  return client;
}
const env = { ERP_CREDIT_CHECK_ENABLED: "true", ERP_CREDIT_URL: "http://erp.local/v1/service", ERP_SERVICE_KEY: "k".repeat(32) };

describe("consumable-files – crédito en FAM ERP", () => {
  const saved = { ...process.env };
  beforeEach(() => { jest.clearAllMocks(); global.fetch = jest.fn(); });
  afterEach(() => { process.env = { ...saved }; });

  it("apagado por omisión: no consulta al ERP", async () => {
    delete process.env.ERP_CREDIT_CHECK_ENABLED;
    await expect(erpCredit.checkClientCredit({ ruc: "1790011223001" })).resolves.toMatchObject({ status: "disabled", blocked: false });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("cliente bloqueado: el pedido se rechaza con 409 CREDIT_BLOCKED, antes de validar líneas, y se revierte la transacción", async () => {
    Object.assign(process.env, env);
    global.fetch.mockResolvedValue({ ok: true, json: async () => ({ ok: true, status: "blocked", blocked: true, message: "Cliente bloqueado por crédito: Mora de 45 días." }) });
    mockClient();
    await expect(createOrder({ fileId: FILE_ID, period: "2026-12", lines: [{ id: 1, requested_units: 10 }], user }))
      .rejects.toMatchObject({ status: 409, code: "CREDIT_BLOCKED", message: expect.stringContaining("Mora de 45 días") });
    const [url, opts] = global.fetch.mock.calls[0];
    expect(url).toContain("tax_id=1790011223001");
    expect(decodeURIComponent(url)).toContain("SPI · pedido 2026-12");
    expect(opts.headers["x-service-key"]).toBe(env.ERP_SERVICE_KEY);
    expect(sql).toContain("ROLLBACK");
    expect(sql.some((t) => /INSERT INTO public\.consumable_orders/i.test(t))).toBe(false);
  });

  it("ERP sin respuesta: se permite (pacientes primero); al día: se permite", async () => {
    Object.assign(process.env, env);
    global.fetch.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    await expect(erpCredit.assertClientCredit({ ruc: "1790011223001", context: "x" })).resolves.toMatchObject({ status: "erp_unreachable", blocked: false });
    global.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ status: "ok", blocked: false }) });
    await expect(erpCredit.assertClientCredit({ ruc: "1790011223001", context: "x" })).resolves.toMatchObject({ status: "ok", blocked: false });
  });
});
