jest.mock("../../../config/db", () => ({ query: jest.fn() }));
const db = require("../../../config/db");
const svc = require("../gerenciaControl.service");

beforeEach(() => jest.clearAllMocks());

test("agrupa las asignaciones vigentes por persona con etiquetas de categoría", async () => {
  db.query.mockResolvedValueOnce({ rows: [
    { id: 1, user_id: 7, user_name: "Ana", category: "herramienta", item_name: "Multímetro", delivery_date: "2026-10-01", renewal_date: null, attributes: {} },
    { id: 2, user_id: 7, user_name: "Ana", category: "ropa", item_name: "Camiseta", delivery_date: "2026-10-01", renewal_date: "2020-01-01", attributes: { talla: "M" } },
    { id: 3, user_id: 9, user_name: "Luis", category: "herramienta", item_name: "Llave", delivery_date: "2026-10-01", renewal_date: null, attributes: {} },
  ] });
  const r = await svc.getAssignments();
  expect(r.totals).toEqual({ items: 3, people: 2, renewals_due: 1 });
  expect(r.people[0].items.map((i) => i.category_label)).toEqual(["Herramientas", "Ropa de trabajo"]);
  expect(r.people[0].items[1].size).toBe("M");
  expect(r.by_category[0]).toMatchObject({ category: "herramienta", total: 2 });
});

test("los tiempos de consumibles nombran cada paso y marcan dónde está detenido cada pedido", async () => {
  db.query
    .mockResolvedValueOnce({ rows: [{ orders: 2, total_avg: "3.0", egreso_avg: "1.5", egreso_waiting: 1 }] })
    .mockResolvedValueOnce({ rows: [{ id: 5, label: "Lab Uno", stage: "egreso", since: new Date() }, { id: 6, stage: null }] });
  const r = await svc.getConsumableTimes({ months: 3 });
  expect(r.stages.map((s) => s.key)).toEqual(["submit", "approve", "egreso", "dispatch", "receipt"]);
  expect(r.stages[2]).toMatchObject({ avg_days: "1.5", waiting: 1, actor: "Backoffice comercial" });
  expect(r.stuck).toEqual([expect.objectContaining({ id: 5, stage_label: "Egreso y factura" })]);
  expect(db.query.mock.calls[0][0]).toMatch(/GREATEST\(/);
});

test("el CRM sigue respondiendo aunque falte una parte (p. ej. planes de cuenta sin migrar)", async () => {
  jest.doMock("../../crm-fam/crmInsights.service", () => ({ getExecutiveBoard: jest.fn().mockResolvedValue({ totals: { sold_amount: 10 } }) }));
  db.query.mockImplementation(async (sql) => {
    if (/crm_account_plans/.test(sql)) throw new Error('relation "crm.crm_account_plans" does not exist');
    if (/FROM crm.crm_leads WHERE deleted_at IS NULL GROUP BY status/.test(sql)) return { rows: [{ status: "new", total: 3 }] };
    if (/AS converted_month/.test(sql)) return { rows: [{ total: 4, converted: 1, new_month: 2, converted_month: 0, open_value: "0" }] };
    if (/AS n FROM crm.crm_leads/.test(sql)) return { rows: [{ n: 0 }] };
    return { rows: [{}] };
  });
  const r = await svc.getCrm({ id: 1, role: "gerencia_general" });
  expect(r.executive.totals.sold_amount).toBe(10);
  expect(r.plans).toMatchObject({ error: true, plans: [] });
  expect(r.leads).toMatchObject({ total: 4, conversion_pct: 25 });
  expect(r.leads.by_status[0].label).toBe("Nuevos");
});

describe("getConsumableLeadTimes (informe de tiempos a medida)", () => {
  const OPS = { role: "jefe_operaciones" };
  const row = (id, client, days, end = true) => ({ id, order_number: id, file_id: "f", process_name: "P", client_name: client,
    requester_name: "Ana", start_at: "2026-11-01T10:00:00Z", end_at: end ? "2026-11-03T10:00:00Z" : null, start_month: "2026-11", days });

  test("agrupa por cliente con promedio, mediana y abiertos", async () => {
    db.query.mockResolvedValueOnce({ rows: [row(1, "HGP", 2), row(2, "HGP", 4), row(3, "HGP", 9, false), row(4, "SOLCA", 1)] });
    const r = await svc.getConsumableLeadTimes({ from: "egreso", to: "dispatched", groupBy: "client", dateFrom: "2026-11-01", dateTo: "2026-11-30", user: OPS });
    expect(r.summary).toMatchObject({ orders: 4, completed: 3, open: 1, max_days: 4, oldest_open_days: 9 });
    expect(r.groups.find((g) => g.label === "HGP")).toMatchObject({ orders: 3, completed: 2, avg_days: 3, open: 1 });
    expect(db.query.mock.calls[0][0]).toMatch(/COALESCE\(ed\.doc_date, sh\.egreso_at\)/);
    expect(db.query.mock.calls[0][1]).toEqual(["2026-11-01", "2026-11-30", null]);
  });

  test("rechaza hitos al reves y roles sin permiso", async () => {
    await expect(svc.getConsumableLeadTimes({ from: "received", to: "created", user: OPS })).rejects.toMatchObject({ status: 400 });
    await expect(svc.getConsumableLeadTimes({ user: { role: "comercial" } })).rejects.toMatchObject({ status: 403 });
    db.query.mockResolvedValueOnce({ rows: [] });
    await expect(svc.getConsumableLeadTimes({ user: { role: "gerencia_general" } })).resolves.toBeDefined();
  });
});
