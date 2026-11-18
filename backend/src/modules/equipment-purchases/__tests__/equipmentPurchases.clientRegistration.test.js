// Registro del cliente en compra publica: requisito previo al contrato.

jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const db = require("../../../config/db");
const { __testables } = require("../equipmentPurchases.service");

describe("equipmentPurchases – autoResolvePublicClientRegistration", () => {
  beforeEach(() => jest.clearAllMocks());

  it("vincula el cliente aprobado y marca el registro", async () => {
    db.query
      .mockResolvedValueOnce({ rows: [{ id: 3757, commercial_name: "EUS-EP" }] })
      .mockResolvedValueOnce({ rows: [{ id: "p-1", client_id: 3757, client_registered_at: "2026-11-04T00:00:00Z" }] });
    const row = await __testables.autoResolvePublicClientRegistration({ id: "p-1", client_id: null, client_name: "EUS-EP" });
    expect(row.client_registered_at).toBeTruthy();
    expect(db.query.mock.calls[1][1]).toEqual(["p-1", 3757]);
  });

  it("sin cliente aprobado no registra nada", async () => {
    db.query.mockResolvedValueOnce({ rows: [] });
    const original = { id: "p-2", client_id: null, client_name: "Hospital nuevo" };
    const row = await __testables.autoResolvePublicClientRegistration(original);
    expect(row).toBe(original);
    expect(db.query).toHaveBeenCalledTimes(1);
  });

  it("no toca filas ya registradas ni Business Case", async () => {
    await __testables.autoResolvePublicClientRegistration({ id: "p-3", client_registered_at: "x" });
    await __testables.autoResolvePublicClientRegistration({ id: "bc-1", request_type: "business_case" });
    expect(db.query).not.toHaveBeenCalled();
  });
});
