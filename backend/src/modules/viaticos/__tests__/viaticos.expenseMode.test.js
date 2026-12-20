// Medio de pago deducido de la factura: tarjeta corporativa (Finanzas) o dinero del colaborador (Talento Humano).

jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const { resolveExpenseMode } = require("../viaticos.service");

describe("resolveExpenseMode", () => {
  it("sin tarjeta corporativa todo lo pago el colaborador", () => {
    expect(resolveExpenseMode(false, "19")).toEqual({ mode: "without_card", source: "auto_sin_tarjeta" });
    expect(resolveExpenseMode(false, null)).toEqual({ mode: "without_card", source: "auto_sin_tarjeta" });
  });

  it("con tarjeta corporativa decide la forma de pago del XML del SRI", () => {
    expect(resolveExpenseMode(true, "19").mode).toBe("with_card"); // tarjeta de credito
    expect(resolveExpenseMode(true, "16").mode).toBe("with_card"); // tarjeta de debito
    expect(resolveExpenseMode(true, "01").mode).toBe("without_card"); // efectivo
    expect(resolveExpenseMode(true, "20").mode).toBe("without_card"); // transferencia u otros
    expect(resolveExpenseMode(true, "1")).toEqual({ mode: "without_card", source: "auto_forma_pago" });
  });

  it("con tarjeta y sin forma de pago (TXT) se asume tarjeta y queda para confirmar", () => {
    expect(resolveExpenseMode(true, null)).toEqual({ mode: "with_card", source: "auto_supuesto" });
    expect(resolveExpenseMode(true, "")).toEqual({ mode: "with_card", source: "auto_supuesto" });
  });
});
