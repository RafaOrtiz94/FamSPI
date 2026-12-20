const { normalizeRoute, shouldAlert } = require("../serverErrorAlert");

describe("serverErrorAlert", () => {
  test("agrupa la ruta sin ids ni tokens ni query", () => {
    expect(normalizeRoute("/api/v1/attendance/birthday-benefit/f933d80265b97bc958c6184fd025d79aafc23219a12362a0/evidence"))
      .toBe("/api/v1/attendance/birthday-benefit/:id/evidence");
    expect(normalizeRoute("/api/v1/attendance/admin/collaborator/35/birthday-benefit?x=1"))
      .toBe("/api/v1/attendance/admin/collaborator/:id/birthday-benefit");
    expect(normalizeRoute("/api/v1/attendance/visit-clients")).toBe("/api/v1/attendance/visit-clients");
  });

  test("una alerta por ruta cada 6 h", () => {
    const t0 = 1_000_000_000;
    expect(shouldAlert("POST /x", t0)).toBe(true);
    expect(shouldAlert("POST /x", t0 + 60_000)).toBe(false);
    expect(shouldAlert("GET /x", t0 + 60_000)).toBe(true);
    expect(shouldAlert("POST /x", t0 + 6 * 3600_000 + 1)).toBe(true);
  });
});
