jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

const { buildGoogleMapsDeepLink } = require("../schedules.service");

describe("schedules – buildGoogleMapsDeepLink", () => {
  it("devuelve null cuando no hay paradas", () => {
    expect(buildGoogleMapsDeepLink([])).toBeNull();
    expect(buildGoogleMapsDeepLink()).toBeNull();
  });

  it("construye la URL con origen y destino cuando hay locationQuery validos", () => {
    const url = buildGoogleMapsDeepLink([
      { locationQuery: "Oficina Central" },
      { locationQuery: "Cliente Norte" },
    ]);
    expect(url).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?/);
    expect(url).toContain("origin=Oficina");
    expect(url).toContain("destination=Cliente");
  });

  it("devuelve null si falta locationQuery en la primera o ultima parada", () => {
    expect(buildGoogleMapsDeepLink([{ locationQuery: "" }])).toBeNull();
  });
});

describe("schedules – summarizeVisitCoverage (cumplimiento por cliente del mes)", () => {
  const { summarizeVisitCoverage } = require("../schedules.service");

  it("misma ciudad en semana 1 y 3: el cliente ya visitado no descuenta en su repeticion", () => {
    const visits = [
      { id: 1, client_request_id: 10, planned_date: "2026-10-02", visit_status: "visited" },
      { id: 2, client_request_id: 10, planned_date: "2026-10-16", visit_status: "visited" },
      { id: 3, client_request_id: 11, planned_date: "2026-10-02", visit_status: null },
      { id: 4, client_request_id: 11, planned_date: "2026-10-16", visit_status: "visited" },
      { id: 5, client_request_id: 12, planned_date: "2026-10-02", visit_status: null },
      { id: 6, client_request_id: 12, planned_date: "2026-10-16", visit_status: null },
    ];
    expect(summarizeVisitCoverage(visits)).toEqual({ targets: 3, visited: 2, pending: 1, planned_rows: 6, ratio: 2 / 3 });
  });

  it("cuenta prospectos por lead y sin visitas devuelve ratio null", () => {
    expect(summarizeVisitCoverage([])).toMatchObject({ targets: 0, ratio: null });
    const visits = [
      { id: 1, lead_id: 5, planned_date: "2026-10-01", visit_status: "visited" },
      { id: 2, lead_id: 5, planned_date: "2026-10-20", visit_status: null },
      { id: 3, prospect_name: "Lab Sur", planned_date: "2026-10-03", visit_status: null },
    ];
    expect(summarizeVisitCoverage(visits)).toMatchObject({ targets: 2, visited: 1 });
  });
});
