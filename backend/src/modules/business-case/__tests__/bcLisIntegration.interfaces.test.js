// Interfaces de equipos del LIS: la tabla puede tener dos FK (bc_lis_data_id NOT NULL y
// lis_integration_id); antes solo se escribia una y el guardado daba 500.

jest.mock("../../../config/db", () => ({ query: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const db = require("../../../config/db");

describe("bcLisIntegration – interfaces de equipos", () => {
  beforeEach(() => jest.resetModules());

  it("escribe y filtra por todas las FK que existan en la tabla", async () => {
    const dbMock = require("../../../config/db");
    dbMock.query.mockReset();
    dbMock.query.mockImplementation((sql) => {
      if (sql.includes("information_schema.columns")) return Promise.resolve({ rows: [{ column_name: "bc_lis_data_id" }, { column_name: "lis_integration_id" }] });
      if (sql.startsWith("INSERT")) return Promise.resolve({ rows: [{ id: 1 }] });
      return Promise.resolve({ rows: [] });
    });
    const service = require("../bcLisIntegration.service");

    await service.replaceEquipmentInterfaces(40, [{ model: "cobas c311", provider: "Roche" }, { model: "", provider: "" }]);

    const calls = dbMock.query.mock.calls.map(([sql, params]) => [sql.replace(/\s+/g, " "), params]);
    const del = calls.find(([sql]) => sql.startsWith("DELETE"));
    expect(del[0]).toContain("(bc_lis_data_id = $1 OR lis_integration_id = $1)");
    const inserts = calls.filter(([sql]) => sql.startsWith("INSERT"));
    expect(inserts).toHaveLength(1);
    expect(inserts[0][0]).toContain("(bc_lis_data_id, lis_integration_id, model, provider) VALUES ($1, $1, $2, $3)");
    expect(inserts[0][1]).toEqual([40, "cobas c311", "Roche"]);
  });

  it("con una sola FK escribe solo esa", async () => {
    const dbMock = require("../../../config/db");
    dbMock.query.mockReset();
    dbMock.query.mockImplementation((sql) => {
      if (sql.includes("information_schema.columns")) return Promise.resolve({ rows: [{ column_name: "lis_integration_id" }] });
      return Promise.resolve({ rows: [{ id: 2 }] });
    });
    const service = require("../bcLisIntegration.service");

    await service.addEquipmentInterface(7, { model: "m", provider: "p" });
    const insert = dbMock.query.mock.calls.find(([sql]) => sql.startsWith("INSERT"));
    expect(insert[0].replace(/\s+/g, " ")).toContain("(lis_integration_id, model, provider) VALUES ($1, $2, $3)");
  });

  it("db mock base disponible", () => expect(db.query).toBeDefined());
});
