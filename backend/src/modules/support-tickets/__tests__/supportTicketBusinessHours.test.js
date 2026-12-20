const { addBusinessHours, businessHoursBetween } = require("../supportTicketBusinessHours");

// Horas en Guayaquil (UTC-5): "2026-12-11T17:00:00-05:00" = viernes 17:00.
const at = (s) => new Date(`${s}-05:00`);
const local = (d) => new Date(d.getTime() - 5 * 3600000).toISOString().slice(0, 16);

describe("SLA tickets TI: horas laborables 09-18 L-V sin feriados", () => {
  test("viernes 17:00 + 2 h = lunes 10:00 (no cuenta fin de semana)", () => {
    expect(local(addBusinessHours(at("2026-12-11T17:00:00"), 2))).toBe("2026-12-14T10:00");
  });
  test("creado de noche cuenta desde la apertura", () => {
    expect(local(addBusinessHours(at("2026-12-14T22:30:00"), 1))).toBe("2026-12-15T10:00");
  });
  test("salta feriado (25-dic-2026 viernes)", () => {
    expect(local(addBusinessHours(at("2026-12-24T17:00:00"), 2))).toBe("2026-12-28T10:00");
  });
  test("9 h = un dia laborable completo", () => {
    expect(local(addBusinessHours(at("2026-12-14T09:00:00"), 9))).toBe("2026-12-14T18:00");
  });
  test("horas entre fechas ignora noches y fin de semana", () => {
    expect(businessHoursBetween(at("2026-12-11T17:00:00"), at("2026-12-14T10:00:00"))).toBeCloseTo(2);
    expect(businessHoursBetween(at("2026-12-14T10:00:00"), at("2026-12-11T17:00:00"))).toBeCloseTo(-2);
    expect(businessHoursBetween(at("2026-12-12T08:00:00"), at("2026-12-13T20:00:00"))).toBe(0);
  });
});
