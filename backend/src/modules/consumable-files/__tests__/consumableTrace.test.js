jest.mock("../../../config/db", () => ({ query: jest.fn() }));
const { projectConsumption } = require("../consumableTrace.service");

describe("projectConsumption", () => {
  const base = { maxUnits: 120, start: "2026-01-01", today: "2026-07-01" };

  test("sin despachos o sin inicio no proyecta", () => {
    expect(projectConsumption({ ...base, dispatchedUnits: 0 })).toBeNull();
    expect(projectConsumption({ ...base, start: null, dispatchedUnits: 10 })).toBeNull();
  });

  test("ritmo mensual y fecha de agotamiento", () => {
    const r = projectConsumption({ ...base, dispatchedUnits: 60, end: "2026-12-31" });
    expect(r.monthly_pace).toBeCloseTo(10.09, 1);
    expect(r.projection).toBe("en_ritmo");
    expect(r.projected_depletion_date >= "2026-12-01").toBe(true);
  });

  test("consumo acelerado anticipa quiebre antes del fin", () => {
    const r = projectConsumption({ ...base, dispatchedUnits: 100, end: "2026-12-31" });
    expect(r.projection).toBe("quiebre");
    expect(r.projected_gap_units).toBeLessThan(0);
  });

  test("consumo lento deja sobrante al fin", () => {
    const r = projectConsumption({ ...base, dispatchedUnits: 20, end: "2026-12-31" });
    expect(r.projection).toBe("sobrante");
    expect(r.projected_gap_units).toBeGreaterThan(0);
  });
});

const { suggestOrder, flagOrderAnomalies } = require("../consumableTrace.service");

describe("suggestOrder", () => {
  test("con menos de 2 pedidos usa el plan (maximo / 12)", () => {
    const r = suggestOrder({ history: [], maxUnits: 120, availableUnits: 120 });
    expect(r).toEqual({ suggested_units: 10, basis: "plan", monthly_reference: 10 });
  });
  test("con historico promedia los ultimos 3, descuenta pendiente y limita al saldo", () => {
    const r = suggestOrder({ history: [2, 4, 6, 8], maxUnits: 100, availableUnits: 5, pendingUnits: 1 });
    expect(r.basis).toBe("historico");
    expect(r.monthly_reference).toBe(6);
    expect(r.suggested_units).toBe(5);
  });
  test("usa los meses del contrato cuando hay plazo", () => {
    const r = suggestOrder({ history: [], maxUnits: 60, availableUnits: 60, start: "2026-01-01", end: "2026-06-30" });
    expect(r.suggested_units).toBe(10);
  });
});

describe("flagOrderAnomalies", () => {
  test("marca lo pedido sobre 2x el promedio previo", () => {
    const orders = [
      { id: 1, period: "2026-01", status: "dispatched", lines: [{ consumable_file_line_id: 9, requested_new_units: 4 }] },
      { id: 3, period: "2026-03", status: "approved", lines: [{ consumable_file_line_id: 9, requested_new_units: 13 }] },
      { id: 2, period: "2026-02", status: "dispatched", lines: [{ consumable_file_line_id: 9, requested_new_units: 6 }] },
    ];
    flagOrderAnomalies(orders);
    expect(orders[0].lines[0].anomaly).toBeNull();
    expect(orders[2].lines[0].anomaly).toBeNull();
    expect(orders[1].lines[0].anomaly).toEqual({ average_units: 5, ratio: 2.6 });
  });
});
