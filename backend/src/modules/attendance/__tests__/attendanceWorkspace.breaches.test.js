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

  test("permiso por horas: la entrada tiene la misma tolerancia sobre el fin del permiso", () => {
    const base = { user_id: 7, date: "2026-12-10", attendance_status: "completed" };
    const permiso = new Map([["7:2026-12-10", 10 * 60 + 6]]); // permiso 09:00-10:00 + 6 min
    expect(types(evaluateRowBreaches({ ...base, entry_time: at("2026-12-10", "10:06") }, permiso, TODAY))).toEqual([]);
    expect(types(evaluateRowBreaches({ ...base, entry_time: at("2026-12-10", "10:07") }, permiso, TODAY)))
      .toEqual(["late_without_justification"]);
    const todoElDia = new Map([["7:2026-12-10", Infinity]]);
    expect(types(evaluateRowBreaches({ ...base, entry_time: at("2026-12-10", "15:00") }, todoElDia, TODAY))).toEqual([]);
  });

  test("la salida por permiso aprobado no es salida irregular; sin permiso aprobado si", () => {
    const base = { user_id: 9, date: "2026-11-12", entry_time: at("2026-11-12", "09:01"), attendance_status: "completed" };
    expect(types(evaluateRowBreaches({ ...base, exception_type: "permiso", time_off_type: "permiso" }, new Set(), TODAY))).toEqual([]);
    expect(types(evaluateRowBreaches({ ...base, exception_type: "medico", time_off_type: "permiso" }, new Set(), TODAY))).toEqual([]);
    expect(types(evaluateRowBreaches({ ...base, exception_type: "permiso" }, new Set(), TODAY))).toEqual(["irregular_exit"]);
    expect(types(evaluateRowBreaches({ ...base, exception_type: "personal", time_off_type: "permiso" }, new Set(), TODAY))).toEqual(["irregular_exit"]);
  });

  test("en feriado (20/11/2026, decreto 507) o fin de semana no hay atraso", () => {
    const feriado = { user_id: 1, date: "2026-11-20", entry_time: at("2026-11-20", "11:00"), attendance_status: "completed" };
    const sabado = { user_id: 1, date: "2026-11-21", entry_time: at("2026-11-21", "11:00"), attendance_status: "completed" };
    expect(types(evaluateRowBreaches(feriado, new Set(), TODAY))).toEqual([]);
    expect(types(evaluateRowBreaches(sabado, new Set(), TODAY))).toEqual([]);
  });

  test("las fechas Date de pg se convierten a AAAA-MM-DD", () => {
    expect(normalizeDateKey(new Date(2026, 11, 5))).toBe("2026-12-05");
    expect(normalizeDateKey("2026-12-05")).toBe("2026-12-05");
  });
});
