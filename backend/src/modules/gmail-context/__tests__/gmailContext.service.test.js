jest.mock("../../../config/db", () => ({ query: jest.fn() }));
jest.mock("../../clients/clients.service", () => ({ listAccessibleClients: jest.fn() }));
jest.mock("../../business-case/businessCase.service", () => ({ listBusinessCases: jest.fn() }));
jest.mock("../../process-notes/processNotes.service", () => ({
  assertParticipantAccess: jest.fn(),
  assertUserHasEntityTypeAccess: jest.fn(),
  recordInboundEmail: jest.fn(),
}));

jest.mock("../../equipment-purchases/equipmentPurchases.service", () => ({ validateNotesEmail: jest.fn().mockRejectedValue(new Error("n/a")), completeNotesEmail: jest.fn() }));
jest.mock("../../private-purchases/privatePurchases.service", () => ({ validateNotesEmail: jest.fn(), completeNotesEmail: jest.fn() }));

const db = require("../../../config/db");
const privatePurchases = require("../../private-purchases/privatePurchases.service");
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

test("busca el correo abierto solo en el buzón del usuario", async () => {
  db.query.mockResolvedValueOnce({ rows: [{ id: "c-1", recipient_emails: null }] });
  const result = await service.findCommunicationByMessage({ user, gmailMessageId: "msg-9" });
  expect(result).toMatchObject({ id: "c-1", recipient_emails: [] });
  expect(db.query.mock.calls[0][1]).toEqual(["a@fam-project.com", "msg-9"]);
});

test("una respuesta del mismo hilo se vincula al proceso ya vinculado", async () => {
  const communication = {
    id: "22222222-2222-4222-8222-222222222222",
    registered_by_user_id: 7,
    status: "pending_link",
    mailbox_email: "a@fam-project.com",
    gmail_thread_id: "th-1",
  };
  db.query
    .mockResolvedValueOnce({ rows: [communication] }) // autoLink: getCommunicationOrThrow
    .mockResolvedValueOnce({ rows: [{ linked_entity_type: "private_purchase", linked_entity_id: "p-1", client_request_id: 55 }] }) // hermano del hilo
    .mockResolvedValueOnce({ rows: [communication] }) // linkCommunication: getCommunicationOrThrow
    .mockResolvedValueOnce({ rows: [{ ...communication, status: "linked", linked_entity_type: "private_purchase", linked_entity_id: "p-1" }] }); // UPDATE
  processNotes.assertParticipantAccess.mockResolvedValueOnce(true);
  processNotes.recordInboundEmail.mockResolvedValueOnce({ id: 99 });

  const result = await service.autoLinkCommunication({ id: communication.id, user });

  expect(result).toMatchObject({ status: "linked", linked_entity_id: "p-1" });
  expect(processNotes.assertParticipantAccess).toHaveBeenCalledWith("private_purchase", "p-1", user);
});

test("registrar guarda el Message-ID sin <>", async () => {
  db.query.mockResolvedValueOnce({ rows: [{ id: "c-1", recipient_emails: [] }] });
  await service.registerCommunication({ user, payload: { gmail_message_id: "m1", rfc_message_id: " <abc@mail.gmail.com> " } });
  expect(db.query.mock.calls[0][1][9]).toBe("abc@mail.gmail.com");
});

test("si otra persona ya vinculó el mismo correo al proceso, se reutiliza su nota", async () => {
  const communication = {
    id: "33333333-3333-4333-8333-333333333333",
    registered_by_user_id: 7,
    status: "pending_link",
    rfc_message_id: "abc@mail.gmail.com",
  };
  db.query
    .mockResolvedValueOnce({ rows: [communication] }) // getCommunicationOrThrow
    .mockResolvedValueOnce({ rows: [{ id: 41 }] }) // nota compartida
    .mockResolvedValueOnce({ rows: [{ ...communication, status: "linked", process_note_id: 41 }] }); // UPDATE
  processNotes.assertParticipantAccess.mockResolvedValueOnce(true);

  const result = await service.linkCommunication({ id: communication.id, user, entityType: "private_purchase", entityId: "p-1" });

  expect(result).toMatchObject({ status: "linked", process_note_id: 41 });
  expect(processNotes.recordInboundEmail).not.toHaveBeenCalled();
  expect(db.query.mock.calls[2][1][4]).toBe(41);
});

test("un correo enviado desde SPI que un compañero en copia registra se vincula al mismo proceso sin repetir la nota", async () => {
  const communication = {
    id: "44444444-4444-4444-8444-444444444444",
    registered_by_user_id: 7,
    status: "pending_link",
    rfc_message_id: "spi-123@fam-project.com",
  };
  db.query
    .mockResolvedValueOnce({ rows: [communication] }) // autoLink: getCommunicationOrThrow
    .mockResolvedValueOnce({ rows: [{ id: 77, entity_type: "public_purchase", entity_id: "e-9" }] }) // notas con ese Message-ID
    .mockResolvedValueOnce({ rows: [communication] }) // linkCommunication: getCommunicationOrThrow
    .mockResolvedValueOnce({ rows: [{ id: 77, entity_type: "public_purchase", entity_id: "e-9" }] }) // nota en ese proceso
    .mockResolvedValueOnce({ rows: [{ ...communication, status: "linked", linked_entity_type: "public_purchase", linked_entity_id: "e-9", process_note_id: 77 }] }); // UPDATE
  processNotes.assertParticipantAccess.mockResolvedValueOnce(true);

  const result = await service.autoLinkCommunication({ id: communication.id, user });

  expect(result).toMatchObject({ status: "linked", linked_entity_id: "e-9", process_note_id: 77 });
  expect(processNotes.recordInboundEmail).not.toHaveBeenCalled();
  const [sql, params] = db.query.mock.calls[1];
  expect(sql).toMatch(/rfc822_message_ids/);
  expect(sql).toMatch(/rfc822_message_id'/);
  expect(params[0]).toBe("spi-123@fam-project.com");
});

test("vincular la respuesta del proveedor marca la solicitud de disponibilidad como enviada", async () => {
  const jefe = { id: 9, email: "jefe@fam-project.com", role: "jefe_operaciones" };
  const communication = {
    id: "22222222-2222-4222-8222-222222222222", registered_by_user_id: 9, status: "pending_link",
    sender_email: "Ventas@Proveedor.com", recipient_emails: ["jefe@fam-project.com"],
    subject: "RE: Disponibilidad", gmail_thread_id: "th-1", gmail_message_id: "m-1",
  };
  db.query
    .mockResolvedValueOnce({ rows: [communication] }) // getCommunicationOrThrow
    .mockResolvedValueOnce({ rows: [{ ...communication, status: "linked" }] }); // UPDATE vínculo
  processNotes.recordInboundEmail.mockResolvedValueOnce({ id: 31 });
  privatePurchases.validateNotesEmail.mockResolvedValueOnce({});

  await service.linkCommunication({ id: communication.id, user: jefe, entityType: "private_purchase", entityId: "p-1" });

  expect(privatePurchases.completeNotesEmail).toHaveBeenCalledWith("availability_request", "p-1", jefe,
    expect.objectContaining({ to: ["ventas@proveedor.com"], threadId: "th-1", noteId: 31 }));
});

test("si la compra no espera la solicitud, vincular no toca la disponibilidad", async () => {
  const communication = { id: "33333333-3333-4333-8333-333333333333", registered_by_user_id: 7, status: "pending_link", sender_email: "x@p.com" };
  db.query
    .mockResolvedValueOnce({ rows: [communication] })
    .mockResolvedValueOnce({ rows: [{ ...communication, status: "linked" }] });
  processNotes.recordInboundEmail.mockResolvedValueOnce({ id: 32 });
  privatePurchases.validateNotesEmail.mockRejectedValueOnce(Object.assign(new Error("ya enviado"), { status: 409 }));

  await service.linkCommunication({ id: communication.id, user, entityType: "private_purchase", entityId: "p-2" });

  expect(privatePurchases.completeNotesEmail).not.toHaveBeenCalled();
});
