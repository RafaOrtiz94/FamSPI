jest.mock("../../../config/db", () => ({ query: jest.fn() }));
jest.mock("../commercialHome.service", () => ({
  getCommercialHome: jest.fn().mockResolvedValue({
    today: { month: 11, year: 2026 },
    team: [
      { schedule_id: 1, status: "approved", targets_count: 10, targets_visited: 6, today_planned: 2, today_visited: 1 },
      { schedule_id: null, status: null, targets_count: 0, targets_visited: 0, today_planned: 0, today_visited: 0 },
    ],
    approvals_pending: 1,
  }),
}));
jest.mock("../../permisos/permisos.service", () => ({ listarPendientes: jest.fn().mockRejectedValue(new Error("caido")) }));
jest.mock("../../business-case/businessCaseSla.service", () => ({ getAtRiskBcs: jest.fn().mockResolvedValue([]) }));

const db = require("../../../config/db");
const { getGerenciaHome } = require("../gerenciaHome.service");

test("una fuente caída no tumba el inicio y el resto llega con datos", async () => {
  db.query.mockImplementation(async (sql) => {
    if (/pending_contract_approval/.test(sql)) return { rows: [{ id: "p1", label: "Lab Uno", offer_kind: "venta", updated_at: new Date(), total: 1 }] };
    if (/personnel_requests/.test(sql)) return { rows: [] };
    return { rows: [] };
  });
  const home = await getGerenciaHome({ id: 65, role: "gerencia_general" });
  const byKey = Object.fromEntries(home.actions.map((a) => [a.key, a]));
  expect(byKey.contracts).toMatchObject({ count: 1 });
  expect(byKey.contracts.items[0].path).toContain("requestId=p1");
  expect(byKey.leave).toMatchObject({ count: 0, error: true });
  expect(home.pending_total).toBe(1);
  expect(home.commercial).toMatchObject({ advisors: 2, coverage: 60, without_schedule: 1, approvals_pending: 1 });
});
