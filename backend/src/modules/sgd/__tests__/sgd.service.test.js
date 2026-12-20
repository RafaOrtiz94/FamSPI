jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../notifications/notificationManager", () => ({ sendNotification: jest.fn() }));
const { PDFDocument } = require("pdf-lib");
const { signerPlan, responsibleOf, appendTraceabilityPage, SLA_HOURS } = require("../sgd.service");

describe("SGD", () => {
  test("plazos del requerimiento: revisión 48, corrección 24, aprobación 48 h laborables", () => {
    expect(SLA_HOURS).toEqual({ revision: 48, correccion: 24, aprobacion: 48 });
  });

  test("responsable según la fase", () => {
    const v = { author_id: 1, reviewer_id: 2, approver_id: 3 };
    expect(responsibleOf({ ...v, status: "borrador" })).toBe(1);
    expect(responsibleOf({ ...v, status: "revision" })).toBe(2);
    expect(responsibleOf({ ...v, status: "correccion" })).toBe(1);
    expect(responsibleOf({ ...v, status: "aprobacion" })).toBe(3);
    expect(responsibleOf({ ...v, status: "firmas" })).toBeNull();
  });

  test("quien elabora y aprueba firma una sola vez con ambas intenciones", () => {
    const plan = signerPlan({ author_id: 7, reviewer_id: 8, approver_id: 7 });
    expect(plan.map((p) => [p.user_id, p.sequence_order, p.labels])).toEqual([
      [7, 1, ["Elaborado por", "Aprobado por"]],
      [8, 2, ["Revisado por"]],
    ]);
    expect(plan[0].meaning).toMatch(/Elaborado por: .*Aprobado por: /);
  });

  test("agrega el registro de fases al final del PDF", async () => {
    const base = await PDFDocument.create();
    base.addPage();
    const out = await appendTraceabilityPage(Buffer.from(await base.save()), {
      doc: { code: "CA-01-05", title: "Gestión — documentos" },
      version: { version_number: 12, change_summary: "Plazos “nuevos”" },
      events: [{ created_at: new Date(), event_type: "created", actor_name: "Ana Pérez", actor_cargo: "Jefa" }],
      plan: signerPlan({ author_id: 1, reviewer_id: 2, approver_id: 3 }),
      people: new Map([[1, { name: "Ana", cargo: "Jefa" }], [2, { name: "Luis", cargo: "Gerente" }], [3, { name: "Vero", cargo: "RT" }]]),
    });
    expect((await PDFDocument.load(out)).getPageCount()).toBe(2);
  });
});
