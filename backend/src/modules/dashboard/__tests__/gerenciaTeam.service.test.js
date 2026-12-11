jest.mock("../../../config/db", () => ({ query: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
const db = require("../../../config/db");
const svc = require("../gerenciaTeam.service");

beforeEach(() => jest.clearAllMocks());

// Responde según el texto de la consulta (las fuentes se consultan en paralelo).
const route = (handlers) => db.query.mockImplementation(async (sql) => {
  for (const [pattern, result] of handlers) {
    if (pattern.test(sql)) {
      if (result instanceof Error) throw result;
      return { rows: result };
    }
  }
  return { rows: [] };
});

test("el período acepta mes, año y todo el historial, y rechaza otros formatos", () => {
  expect(svc.periodRange("2026-12")).toMatchObject({ kind: "month", start: "2026-12-01", next: "2027-01-01" });
  expect(svc.periodRange("2026")).toMatchObject({ kind: "year", start: "2026-01-01", next: "2027-01-01" });
  expect(svc.periodRange("all")).toMatchObject({ kind: "all", start: "2000-01-01" });
  expect(svc.periodRange(undefined).kind).toBe("month");
  expect(() => svc.periodRange("2026-13")).toThrow("Período inválido");
  expect(() => svc.periodRange("ayer")).toThrow("Período inválido");
});

test("arma la fila de cada persona con cronograma, CRM sin visitas duplicadas y acciones de otras áreas", async () => {
  route([
    [/WITH people AS/, [{
      id: 7, name: "Ana", email: "ana@x.com", role: "comercial", department: "Commercial",
      days_worked: 20, hours: "160.5", days_without_exit: 1, pending_regularization: 0,
      prospect_visits: 10, prospects: 8, client_visits: 5, clients: 4,
      schedule_months: 2, schedule_status: "approved", targets_count: 10, targets_visited: 7,
      bc_created: 2, decisions: 0, feasible: 0, not_feasible: 0,
    }]],
    [/FROM crm\.crm_activities/, [{ user_id: 7, crm_done: 3, crm_overdue: 1 }]],
    [/FROM public\.permisos_vacaciones/, [{ user_id: 7, n: 4 }]],
    [/SELECT DISTINCT d\.name/, [{ name: "Commercial" }]],
    [/MIN\(date\)/, [{ year: 2025 }]],
  ]);

  const r = await svc.getTeamActivity({ period: "2026", department: "Commercial" });
  const [ana] = r.people;
  expect(r.kind).toBe("year");
  expect(ana.schedule).toEqual({ months: 2, status: null, targets: 10, visited: 7, pct: 70 });
  expect(ana.crm).toEqual({ done: 3, overdue: 1 });
  expect(ana.actions).toEqual([expect.objectContaining({ key: "permits_reviewed", area: "Jefaturas", count: 4 })]);
  expect(r.years[r.years.length - 1]).toBe(2025);
  const main = db.query.mock.calls.find(([sql]) => /WITH people AS/.test(sql));
  expect(main[1]).toEqual(["2026-01-01", "2027-01-01", "Commercial"]);
  const crm = db.query.mock.calls.find(([sql]) => /FROM crm\.crm_activities/.test(sql));
  expect(crm[0]).toMatch(/NOT \(a\.activity_type = 'visita' AND a\.visit_log_id IS NOT NULL\)/);
});

test("si falta el CRM o una tabla de otra área, la vista sigue y lo informa", async () => {
  route([
    [/WITH people AS/, [{ id: 1, name: "Luis", email: "l@x.com", role: "tecnico", days_worked: 0 }]],
    [/FROM crm\.crm_activities/, new Error('relation "crm.crm_activities" does not exist')],
    [/FROM servicio\.workflow_documents/, new Error('relation "servicio.workflow_documents" does not exist')],
  ]);
  const r = await svc.getTeamActivity({ period: "2026-09" });
  expect(r.crm_available).toBe(false);
  expect(r.unavailable_sources).toEqual(["st_documents"]);
  expect(r.people[0]).toMatchObject({ crm: null, schedule: null, is_commercial: false, actions: [] });
});

test("cada fuente de la fase 2 devuelve user_id, at y title", () => {
  for (const s of svc.ACTION_SOURCES) {
    expect(s.sql.includes("user_id")).toBe(true);
    expect(s.sql.includes(" AS at") || s.sql.includes("_at,")).toBe(true);
    expect(s.area && s.label).toBeTruthy();
  }
});
