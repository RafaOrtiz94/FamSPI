jest.mock("../../../config/db", () => ({ query: jest.fn() }));
const { dailyDemand, coverageStatus, lotsAtRisk } = require("../productInventoryPlanning.service");

describe("planificacion de inventario", () => {
  test("demanda diaria toma el mayor entre despachos 90 dias y plan mensual", () => {
    expect(dailyDemand({ dispatchedPackages: 90, plannedMonthlyPackages: 0 })).toBe(1);
    expect(dailyDemand({ dispatchedPackages: 0, plannedMonthlyPackages: 60.875 })).toBe(2);
  });
  test("estados de cobertura", () => {
    expect(coverageStatus(null)).toBe("sin_demanda");
    expect(coverageStatus(0)).toBe("quiebre");
    expect(coverageStatus(20)).toBe("critico");
    expect(coverageStatus(45)).toBe("bajo");
    expect(coverageStatus(90)).toBe("ok");
  });
  test("FEFO: lo que no alcanza a consumirse antes de vencer queda en riesgo", () => {
    const lots = [
      { lot: "B", expires_at: "2026-03-01", stock: 50 },
      { lot: "A", expires_at: "2026-01-31", stock: 20 },
    ];
    // 1 empaque/dia, 5 pendientes: A (30 dias) alcanza 35 >= 20; B (59 dias) alcanza 64-20=44 < 50 -> 6 en riesgo
    const risks = lotsAtRisk({ lots, daily: 1, pending: 5, today: "2026-01-01" });
    expect(risks).toEqual([{ lot: "B", expires_at: "2026-03-01", days_left: 59, stock: 50, at_risk: 6 }]);
  });
});
