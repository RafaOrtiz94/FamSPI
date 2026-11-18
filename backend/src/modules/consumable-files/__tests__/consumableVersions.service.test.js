jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
const db = require("../../../config/db");
const { listFamilies, resolveDispatchVersion, retireVersion, createVersion } = require("../consumableVersions.service");

describe("consumableVersions.service", () => {
  beforeEach(() => jest.resetAllMocks());

  test("listFamilies agrupa las versiones por item pedido", async () => {
    db.query.mockResolvedValue({ rows: [
      { requested_id: 443, id: 443, units_per_kit: 2, active: true },
      { requested_id: 443, id: 863, units_per_kit: 4, active: true },
      { requested_id: 8, id: 8, units_per_kit: 1, active: true },
    ] });
    const result = await listFamilies("443,8,abc");
    expect(db.query.mock.calls[0][1]).toEqual([[443, 8]]);
    expect(result[443].map((v) => v.id)).toEqual([443, 863]);
    expect(result[8]).toHaveLength(1);
  });

  test("resolveDispatchVersion rechaza una version de otra familia", async () => {
    const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };
    await expect(resolveDispatchVersion(client, 443, 999)).rejects.toMatchObject({ status: 409, code: "DISPATCH_VERSION_MISMATCH" });
  });

  test("resolveDispatchVersion devuelve el DET/KIT de la version", async () => {
    const client = { query: jest.fn().mockResolvedValue({ rows: [{ id: 863, units_per_kit: 4 }] }) };
    await expect(resolveDispatchVersion(client, 443, 863)).resolves.toMatchObject({ units_per_kit: 4 });
  });

  test("no se puede retirar la unica version vigente", async () => {
    db.query.mockResolvedValueOnce({ rows: [{ id: 443, root_id: 443, valid_to: null }] });
    await expect(retireVersion({ catalogId: 443, versionId: 443 })).rejects.toMatchObject({ code: "PRODUCT_VERSION_LAST_ACTIVE" });
  });

  test("createVersion valida codigo y DET/KIT antes de tocar la base", async () => {
    await expect(createVersion({ catalogId: 443, supplierCode: "", unitsPerKit: 4 })).rejects.toMatchObject({ status: 400 });
    await expect(createVersion({ catalogId: 443, supplierCode: "X", unitsPerKit: 0 })).rejects.toMatchObject({ status: 400 });
    expect(db.getClient).not.toHaveBeenCalled();
  });
});
