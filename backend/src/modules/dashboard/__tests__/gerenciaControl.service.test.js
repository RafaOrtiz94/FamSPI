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
