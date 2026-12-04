jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
const db = require("../../../config/db");
const { assignInvestmentQuotation } = require("../investments.service");

// Secuencia de consultas: usuario asignado, asignado anterior, UPDATE, catalogo.
const mockQueries = (previousAssigneeId) => {
  db.query
    .mockResolvedValueOnce({ rows: [{ id: 7, email: "cotiza@fam.test", name: "Cotizador", role: "compras" }] })
    .mockResolvedValueOnce({ rows: [{ quotation_assignee_id: previousAssigneeId }] })
    .mockResolvedValueOnce({ rows: [{ catalog_id: 3, quotation_status: "requested", quotation_assignee_id: 7 }] })
    .mockResolvedValueOnce({ rows: [{ name: "Laptop", category: "tecnologia", code: "INV-3" }] });
};

describe("asignar responsable de cotizacion (Business Case)", () => {
  beforeEach(() => db.query.mockReset());

  it("una persona nueva queda solicitada y se marca para avisarle", async () => {
    mockQueries(null);
    const result = await assignInvestmentQuotation(10, 3, 7, { id: 1, email: "jefe@fam.test", role: "jefe_financiero" });
    expect(result.assigneeChanged).toBe(true);
    expect(result.selection).toMatchObject({ name: "Laptop", code: "INV-3" });
    const [sql, params] = db.query.mock.calls[2];
    expect(sql).toMatch(/THEN 'requested'/);
    expect(params[7]).toBe(true);
  });

  it("volver a asignar a la misma persona no repite el aviso", async () => {
    mockQueries(7);
    const result = await assignInvestmentQuotation(10, 3, 7, { id: 1, email: "jefe@fam.test", role: "jefe_financiero" });
    expect(result.assigneeChanged).toBe(false);
    expect(db.query.mock.calls[2][1][7]).toBe(false);
  });
});
