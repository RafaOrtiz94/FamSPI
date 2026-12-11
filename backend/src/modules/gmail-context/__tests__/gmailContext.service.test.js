jest.mock("../../../config/db", () => ({ query: jest.fn() }));
jest.mock("../../clients/clients.service", () => ({ listAccessibleClients: jest.fn() }));
jest.mock("../../business-case/businessCase.service", () => ({ listBusinessCases: jest.fn() }));
jest.mock("../../process-notes/processNotes.service", () => ({
  assertParticipantAccess: jest.fn(),
  assertUserHasEntityTypeAccess: jest.fn(),
  recordInboundEmail: jest.fn(),
}));

const db = require("../../../config/db");
const processNotes = require("../../process-notes/processNotes.service");
const service = require("../gmailContext.service");

const user = { id: 7, email: "a@fam-project.com", role: "comercial" };

beforeEach(() => jest.clearAllMocks());

test("un id que no es UUID responde 404 sin consultar la base", async () => {
  await expect(service.getCommunicationOrThrow("abc", user)).rejects.toMatchObject({ status: 404, code: "GMAIL_CONTEXT_NOT_FOUND" });
  expect(db.query).not.toHaveBeenCalled();
});

test("los procesos del cliente cruzan compras privadas por RUC y quitan los que el usuario no ve", async () => {
  const communication = { id: "11111111-1111-4111-8111-111111111111", registered_by_user_id: 7, status: "pending_link" };
  db.query
    .mockResolvedValueOnce({ rows: [communication] }) // getCommunicationOrThrow
    .mockResolvedValueOnce({ rows: [{ ruc: "1790000000001" }] }) // RUC del cliente
    .mockResolvedValueOnce({ rows: [
      { entity_type: "private_purchase", entity_id: "p-1", label: "Lab Uno", status: "offer_sent" },
      { entity_type: "public_purchase", entity_id: "e-2", label: "Lab Uno", status: "draft" },
    ] });
  processNotes.assertParticipantAccess
    .mockResolvedValueOnce(true)
    .mockRejectedValueOnce(Object.assign(new Error("sin acceso"), { status: 403 }));

  const result = await service.getProcessCandidates({ id: communication.id, user, clientRequestId: 55 });

  expect(result).toEqual([expect.objectContaining({ entity_type: "private_purchase", entity_id: "p-1" })]);
  const [sql, params] = db.query.mock.calls[2];
  expect(sql).toMatch(/client_snapshot->>'client_identifier'/);
  expect(sql).toMatch(/v_business_cases/);
  expect(params).toEqual([55, "1790000000001"]);
});
