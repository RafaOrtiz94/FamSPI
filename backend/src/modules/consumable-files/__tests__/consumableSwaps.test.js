jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const { computeSwap, suggestSources } = require("../consumableSwaps.service");

const lines = [
  { id: 1, item_name: "Receptor", unit_price: 50, max_units: 10, available_units: 0 },
  { id: 2, item_name: "Sobra A", unit_price: 20, max_units: 20, available_units: 18 },
  { id: 3, item_name: "Sobra B", unit_price: 10, max_units: 10, available_units: 4 },
  { id: 4, item_name: "Sin precio", unit_price: null, max_units: 10, available_units: 10 },
];

describe("consumable swaps – computeSwap", () => {
  test("valora y acepta cuando lo cedido cubre el 100 %", () => {
    const r = computeSwap({ lines, targetLineId: 1, targetUnits: 2, sources: [{ line_id: 2, units: 5 }] });
    expect([r.target_value, r.given_value, r.surplus_value]).toEqual([100, 100, 0]);
  });
  test("rechaza si no cubre el valor", () => {
    expect(() => computeSwap({ lines, targetLineId: 1, targetUnits: 2, sources: [{ line_id: 3, units: 4 }] })).toThrow(/no cubre/);
  });
  test("rechaza ceder mas que el saldo libre", () => {
    expect(() => computeSwap({ lines, targetLineId: 1, targetUnits: 1, sources: [{ line_id: 3, units: 5 }] })).toThrow(/saldo libre/);
  });
  test("rechaza items sin precio y ceder el mismo receptor", () => {
    expect(() => computeSwap({ lines, targetLineId: 1, targetUnits: 1, sources: [{ line_id: 4, units: 5 }] })).toThrow(/sin precio|no tiene precio/);
    expect(() => computeSwap({ lines, targetLineId: 1, targetUnits: 1, sources: [{ line_id: 1, units: 1 }] })).toThrow(/mismo item/);
  });
});

describe("consumable swaps – suggestSources", () => {
  test("cubre el valor con unidades enteras empezando por el mas sobrado", () => {
    const picked = suggestSources({ lines, targetLineId: 1, targetUnits: 3 });
    expect(picked).toEqual([{ line_id: 2, units: 8 }]);
    expect(computeSwap({ lines, targetLineId: 1, targetUnits: 3, sources: picked }).given_value).toBeGreaterThanOrEqual(150);
  });
  test("null si el saldo con precio no alcanza", () => {
    expect(suggestSources({ lines, targetLineId: 1, targetUnits: 100 })).toBeNull();
  });
});
