jest.mock("../../../config/db", () => ({ query: jest.fn() }));

const { evaluateRowBreaches, normalizeDateKey } = require("../attendanceWorkspace.service");

// Entrada en hora Ecuador (UTC-5) para una fecha dada.
const at = (date, hhmm) => new Date(`${date}T${hhmm}:00-05:00`).toISOString();
const types = (result) => result.breaches.map((b) => b.breach_type);
const TODAY = "2026-12-11";

describe("evaluateRowBreaches", () => {
  test("la jornada de hoy sin salida no es incumplimiento", () => {
    const row = { user_id: 1, date: TODAY, entry_time: at(TODAY, "08:55"), attendance_status: "working" };
    expect(types(evaluateRowBreaches(row, new Set(), TODAY))).toEqual([]);
  });

  test("una jornada de un dia anterior sin salida si lo es", () => {
    const row = { user_id: 1, date: "2026-12-10", entry_time: at("2026-12-10", "08:55"), attendance_status: "working" };
    expect(types(evaluateRowBreaches(row, new Set(), TODAY))).toEqual(["open_shift"]);
  });

  test("misma tolerancia que Puntualidad: 09:06 a tiempo, 09:07 atraso", () => {
    const base = { user_id: 1, date: "2026-12-10", attendance_status: "completed" };
    expect(types(evaluateRowBreaches({ ...base, entry_time: at("2026-12-10", "09:06") }, new Set(), TODAY))).toEqual([]);
    expect(types(evaluateRowBreaches({ ...base, entry_time: at("2026-12-10", "09:07") }, new Set(), TODAY)))
      .toEqual(["late_without_justification"]);
  });

  test("un permiso o justificacion del dia quita el atraso", () => {
    const row = { user_id: 7, date: "2026-12-10", entry_time: at("2026-12-10", "11:00"), attendance_status: "completed" };
    expect(types(evaluateRowBreaches(row, new Set(["7:2026-12-10"]), TODAY))).toEqual([]);
  });

  test("las fechas Date de pg se convierten a AAAA-MM-DD", () => {
    expect(normalizeDateKey(new Date(2026, 11, 5))).toBe("2026-12-05");
    expect(normalizeDateKey("2026-12-05")).toBe("2026-12-05");
  });
});
