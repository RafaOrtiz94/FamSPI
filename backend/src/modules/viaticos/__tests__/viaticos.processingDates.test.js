// Fechas de proceso de un viatico. pg entrega las columnas DATE como objeto Date.

jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const db = require("../../../config/db");
const { computeProcessingDates, finalizeCompletionWindow, toIsoDateOnly } = require("../viaticos.service");

describe("toIsoDateOnly", () => {
  it("acepta Date (como lo entrega pg para DATE) y texto ISO", () => {
    expect(toIsoDateOnly(new Date(2026, 8, 22))).toBe("2026-09-22");
    expect(toIsoDateOnly("2026-09-22")).toBe("2026-09-22");
    expect(toIsoDateOnly("2026-09-22T15:00:00.000Z")).toBe("2026-09-22");
  });

  it("devuelve null con valores invalidos", () => {
    expect(toIsoDateOnly(new Date("invalid"))).toBeNull();
    expect(toIsoDateOnly("Tue Sep 22 2026")).toBeNull();
    expect(toIsoDateOnly(null)).toBeNull();
  });
});

describe("computeProcessingDates", () => {
  it("calcula el mes y los plazos con la fecha de la salida, no con la de hoy", () => {
    const fromDate = computeProcessingDates(new Date(2026, 8, 22));
    expect(fromDate).toEqual({
      processedMonth: "2026-09-01",
      processingDeadlineAt: "2026-09-30T23:59:59.999Z",
      graceDeadlineAt: "2026-10-07T23:59:59.999Z",
    });
    expect(computeProcessingDates("2026-09-22")).toEqual(fromDate);
  });

  it("diciembre cierra con plazo de gracia en enero", () => {
    expect(computeProcessingDates("2026-12-15").graceDeadlineAt).toBe("2027-01-07T23:59:59.999Z");
  });
});

describe("finalizeCompletionWindow", () => {
  it("no cierra automaticamente meses pendientes", async () => {
    db.query.mockClear();

    await expect(finalizeCompletionWindow({ now: new Date("2026-11-10T12:00:00.000Z") })).resolves.toEqual({
      submitted: 0,
      failed: [],
      automaticClosureDisabled: true,
    });
    expect(db.query).not.toHaveBeenCalled();
  });
});
