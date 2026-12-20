jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock("../businessCaseCalculator.service", () => ({}));
jest.mock("../../private-purchases/privatePurchaseStateMachine", () => ({ PrivatePurchaseStateMachine: jest.fn() }));
jest.mock("../../private-purchases/privatePurchaseStates.constants", () => ({
  PRIVATE_PURCHASE_STATES: { BUSINESS_CASE_REJECTED: "business_case_rejected" },
}));
jest.mock("../businessCaseDriveFolder.service", () => ({ ensureBusinessCaseDriveFolder: jest.fn() }));
jest.mock("../businessCaseSheetEquipment.helper", () => ({ filterEquipmentPairsForSheet: jest.fn() }));
jest.mock("../businessCasePurchaseHandoff.service", () => ({ ensurePurchaseWorkspaceForFeasibleBusinessCase: jest.fn() }));
jest.mock("../bcInvestmentTiAssetReservations.service", () => ({ releaseAllForBusinessCase: jest.fn() }));
jest.mock("../../private-purchases/privatePurchases.service", () => ({ releaseInternalReservation: jest.fn() }));

const db = require("../../../config/db");
const { changeFeasibilityByNegotiation } = require("../businessCase.service");

const JEFE = { id: 7, email: "jefe@x.com", role: "jefe_comercial" };

function setup(feasibility, { privateRows = [], publicRows = [] } = {}) {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockImplementation(async (sql) => {
    if (/FOR UPDATE`?$/.test(sql.trim()) || sql.includes("SELECT id, modern_bc_metadata")) {
      return { rows: [{ id: 1, modern_bc_metadata: { feasibility } }] };
    }
    if (sql.includes("UPDATE private_purchase_requests")) return { rows: privateRows };
    if (sql.includes("UPDATE equipment_purchase_requests") && sql.includes("status_unified")) return { rows: publicRows };
    return { rows: [] };
  });
  db.getClient.mockResolvedValue(client);
  db.query.mockImplementation(async (sql) => {
    if (sql.includes("v_business_cases")) return { rows: [{ uses_modern_system: true, bc_system_type: "modern" }] };
    return { rows: [] };
  });
  return client;
}

const feasible = () => ({ decision: { is_feasible: true, decided_at: "2026-12-01T00:00:00Z", prices: { a: 1 } }, closed: true });

describe("changeFeasibilityByNegotiation", () => {
  beforeEach(() => jest.clearAllMocks());

  it("solo jefe_comercial", async () => {
    setup(feasible());
    await expect(changeFeasibilityByNegotiation(1, { reason: "negociacion" }, { role: "gerencia" }))
      .rejects.toMatchObject({ status: 403 });
  });

  it("exige motivo", async () => {
    setup(feasible());
    await expect(changeFeasibilityByNegotiation(1, { reason: "  " }, JEFE)).rejects.toMatchObject({ status: 400 });
  });

  it("solo desde factible", async () => {
    setup({ decision: { is_feasible: false, decided_at: "2026-12-01T00:00:00Z" } });
    await expect(changeFeasibilityByNegotiation(1, { reason: "negociacion" }, JEFE)).rejects.toMatchObject({ status: 409 });
  });

  it("solo una vez", async () => {
    setup({ ...feasible(), negotiation_change: { changed_at: "x" } });
    await expect(changeFeasibilityByNegotiation(1, { reason: "negociacion" }, JEFE)).rejects.toMatchObject({ status: 409 });
  });

  it("cambia solo el veredicto, guarda historial y cancela expedientes", async () => {
    const client = setup(feasible(), {
      privateRows: [{ id: 50, old_status: "pending_backoffice", created_by: 3 }],
      publicRows: [{ id: 60, created_by: 4 }],
    });
    const { cancelled } = await changeFeasibilityByNegotiation(1, { reason: "Cliente bajo volumen" }, JEFE);

    const bcUpdate = client.query.mock.calls.find(([sql]) => sql.includes("bc_stage = 'cerrado_no_factible'"));
    const saved = JSON.parse(bcUpdate[1][0]);
    expect(saved.feasibility.decision).toMatchObject({ is_feasible: false, notes: "Cliente bajo volumen", prices: { a: 1 } });
    expect(saved.feasibility.history).toHaveLength(1);
    expect(saved.feasibility.history[0].is_feasible).toBe(true);
    expect(saved.feasibility.negotiation_change).toMatchObject({ from: "factible", to: "no_factible" });
    expect(saved.feasibility_is_definitively_rejected).toBe(true);
    expect(cancelled.map((r) => r.id)).toEqual([50, 60]);
    expect(client.query).toHaveBeenCalledWith("COMMIT");
  });
});
