jest.mock("../../../config/db", () => ({
  query: jest.fn(async (sql, params) => {
    if (sql.includes("FROM equipment_purchase_requests") || sql.includes("FROM private_purchase_requests")) {
      return { rows: [{ id: params[0], label: "Cliente de prueba" }] };
    }
    if (sql.includes("SELECT id, fullname, email, role FROM users")) {
      return { rows: [{ id: 99, fullname: "Mencionado Uno", email: "m1@fam-project.com", role: "acp_comercial" }] };
    }
    if (sql.includes("JOIN gmail_context_communications c ON c.id = n.source_communication_id")) {
      return {
        rows: [{
          id: params[0],
          mailbox_email: "administrador@fam-project.com",
          gmail_thread_id: "gmail-thread-1",
          sender_email: "cliente@externo.com",
          subject: "Seguimiento comercial",
        }],
      };
    }
    if (sql.startsWith("SELECT id, author_id, author_name_snapshot") && sql.includes("FROM process_notes")) {
      const parent = global.__mockNotes.find((n) => n.id === params[0]);
      return { rows: parent ? [parent] : [] };
    }
    if (sql.startsWith("SELECT note_hash_sha256 FROM process_notes")) {
      const last = global.__mockNotes[global.__mockNotes.length - 1];
      return { rows: last ? [{ note_hash_sha256: last.note_hash_sha256 }] : [] };
    }
    if (sql.startsWith("INSERT INTO process_notes")) {
      const [
        entityType, entityId, parentNoteId, authorId, authorName, authorRole,
        body, mentions, noteType, emailMeta, attachments, sourceCommunicationId, payloadHash, prevHash, noteHash, createdAt,
        visibility, visibleTo,
      ] = params;
      const row = {
        id: global.__mockNotes.length + 1,
        entity_type: entityType,
        entity_id: entityId,
        parent_note_id: parentNoteId,
        author_id: authorId,
        author_name_snapshot: authorName,
        author_role_snapshot: authorRole,
        body,
        mentioned_user_ids: mentions,
        note_type: noteType,
        email_meta: emailMeta ? JSON.parse(emailMeta) : null,
        attachments: attachments ? JSON.parse(attachments) : [],
        source_communication_id: sourceCommunicationId,
        payload_hash_sha256: payloadHash,
        previous_note_hash_sha256: prevHash,
        note_hash_sha256: noteHash,
        created_at: createdAt,
        visibility,
        visible_to_user_ids: visibleTo,
      };
      global.__mockNotes.push(row);
      return { rows: [row] };
    }
    return { rows: [] };
  }),
}));

jest.mock("../../notifications/notificationManager", () => ({
  sendNotification: jest.fn().mockResolvedValue({}),
}));

// El correo de disponibilidad carga el servicio de compras privadas (usa uuid ESM).
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const mockSendMail = jest.fn();
jest.mock("../../../utils/mailer", () => ({
  sendMail: (...args) => mockSendMail(...args),
}));

const service = require("../processNotes.service");

describe("process-notes service", () => {
  beforeEach(() => {
    global.__mockNotes = [];
    jest.clearAllMocks();
    mockSendMail.mockResolvedValue({ delivered: true, via: "service_account" });
  });

  test("chains each note's hash to the previous one in the same thread", async () => {
    const author = { id: 1, fullname: "Autor Uno", role: "acp_comercial" };
    const first = await service.createNote({
      entityType: "public_purchase",
      entityId: "abc-123",
      author,
      body: "Primera nota del hilo",
    });
    expect(first.previous_note_hash_sha256).toBeNull();
    expect(first.note_hash_sha256).toHaveLength(64);
    expect(first.note_type).toBe("note");

    const second = await service.createNote({
      entityType: "public_purchase",
      entityId: "abc-123",
      author,
      body: "Respondo a la primera",
      parentNoteId: first.id,
    });
    expect(second.previous_note_hash_sha256).toBe(first.note_hash_sha256);
    expect(second.note_hash_sha256).not.toBe(first.note_hash_sha256);
  });

  test("rejects a role with no access to the entity type", async () => {
    const outsider = { id: 2, fullname: "Sin acceso", role: "pasante" };
    await expect(
      service.createNote({ entityType: "public_purchase", entityId: "abc-123", author: outsider, body: "hola" }),
    ).rejects.toMatchObject({ status: 403 });
  });

  test("allows backoffice to use private-purchase notes, as in the private purchase viewer routes", async () => {
    await expect(service.createNote({
      entityType: "private_purchase",
      entityId: "private-123",
      author: { id: 3, fullname: "Backoffice Uno", role: "backoffice" },
      body: "Seguimiento de la compra privada",
    })).resolves.toMatchObject({ entity_type: "private_purchase" });
  });

  test.each(["backoffice", "operaciones", "ing_servicio", "esp_app", "jefe_ti", "jefe_logistica"])("allows %s to use business-case notes", async (role) => {
    await expect(service.createNote({
      entityType: "business_case",
      entityId: "bc-role-access",
      author: { id: 2, fullname: "Participante", role },
      body: "Seguimiento del Business Case",
    })).resolves.toMatchObject({ entity_type: "business_case" });
  });

  test.each(["jefe_financiero", "jefe_ti"])("allows %s to use public-purchase notes from the linked Business Case", async (role) => {
    await expect(service.createNote({
      entityType: "public_purchase",
      entityId: "abc-123",
      author: { id: 2, fullname: "Participante", role },
      body: "Seguimiento del expediente",
    })).resolves.toMatchObject({ entity_type: "public_purchase" });
  });

  test("rejects an empty note body", async () => {
    const author = { id: 1, fullname: "Autor Uno", role: "acp_comercial" };
    await expect(
      service.createNote({ entityType: "public_purchase", entityId: "abc-123", author, body: "   " }),
    ).rejects.toMatchObject({ status: 400 });
  });

  test("sends an email and records it as an append-only note in the same chain", async () => {
    const author = { id: 1, fullname: "Autor Uno", role: "acp_comercial", email: "autor@fam-project.com" };
    const note = await service.createNote({
      entityType: "public_purchase", entityId: "abc-123", author, body: "nota previa",
    });

    const emailNote = await service.sendProcessEmail({
      entityType: "public_purchase",
      entityId: "abc-123",
      author,
      to: "cliente@externo.com, otro@fam-project.com",
      subject: "Propuesta actualizada",
      body: "Adjunto la propuesta revisada.",
      attachments: [{ filename: "propuesta.pdf", contentType: "application/pdf", contentBase64: Buffer.from("hola").toString("base64") }],
    });

    expect(mockSendMail).toHaveBeenCalledTimes(1);
    const sentArgs = mockSendMail.mock.calls[0][0];
    expect(sentArgs.to).toEqual(["cliente@externo.com", "otro@fam-project.com"]);
    expect(sentArgs.attachments).toHaveLength(1);
    // Sale de la cuenta del autor: queda en sus Enviados de Gmail.
    expect(sentArgs.from).toBe("autor@fam-project.com");
    expect(sentArgs.delegatedUser).toBe("autor@fam-project.com");

    expect(emailNote.note_type).toBe("email");
    expect(emailNote.email_meta.to).toEqual(["cliente@externo.com", "otro@fam-project.com"]);
    expect(emailNote.email_meta.attachments[0].filename).toBe("propuesta.pdf");
    expect(emailNote.previous_note_hash_sha256).toBe(note.note_hash_sha256);
  });

  describe("privacidad de notas y correos", () => {
    const author = { id: 1, fullname: "Autor Uno", role: "acp_comercial", email: "autor@fam-project.com" };
    const db = require("../../../config/db");

    test("una nota privada guarda solo a las personas elegidas validas y a los mencionados", async () => {
      const note = await service.createNote({
        entityType: "public_purchase", entityId: "abc-123", author,
        body: "Solo para ti @[Mencionado Uno](99)", mentionedUserIds: [99],
        visibility: "restricted", visibleToUserIds: [1, 12345],
      });
      expect(note.visibility).toBe("restricted");
      // 12345 no es participante del proceso y el autor no se repite en la audiencia.
      expect(note.visible_to_user_ids).toEqual([99]);
    });

    test("una respuesta a una nota privada hereda su audiencia aunque pidan publico", async () => {
      const parent = await service.createNote({
        entityType: "public_purchase", entityId: "abc-123", author,
        body: "Privada", visibility: "restricted", visibleToUserIds: [99],
      });
      const reply = await service.createNote({
        entityType: "public_purchase", entityId: "abc-123",
        author: { id: 99, fullname: "Mencionado Uno", role: "acp_comercial" },
        body: "Respondo", parentNoteId: parent.id, visibility: "all",
      });
      expect(reply.visibility).toBe("restricted");
      expect(reply.visible_to_user_ids).toEqual([1]);
    });

    test("quien no esta en la audiencia no puede responder la nota privada (no existe para el)", async () => {
      const parent = await service.createNote({
        entityType: "public_purchase", entityId: "abc-123", author,
        body: "Privada", visibility: "restricted", visibleToUserIds: [],
      });
      await expect(service.createNote({
        entityType: "public_purchase", entityId: "abc-123",
        author: { id: 99, fullname: "Mencionado Uno", role: "acp_comercial" },
        body: "Intento", parentNoteId: parent.id,
      })).rejects.toMatchObject({ status: 404 });
    });

    test("listNotes filtra en la base por quien mira", async () => {
      await service.listNotes("business_case", "bc-1", { id: 42 });
      const call = db.query.mock.calls.find(([sql]) => String(sql).includes("visible_to_user_ids)"));
      expect(call[0]).toMatch(/n\.visibility = 'all' OR n\.author_id = \$4 OR \$4 = ANY\(n\.visible_to_user_ids\)/);
      expect(call[1][3]).toBe(42);
    });

    test("un correo privado queda registrado como nota privada", async () => {
      const note = await service.sendProcessEmail({
        entityType: "public_purchase", entityId: "abc-123", author,
        to: "proveedor@externo.com", subject: "Precio", body: "Confidencial",
        visibility: "restricted", visibleToUserIds: [99],
      });
      expect(note.note_type).toBe("email");
      expect(note.visibility).toBe("restricted");
      expect(note.visible_to_user_ids).toEqual([99]);
    });
  });

  describe("correo de disponibilidad (purpose availability_request)", () => {
    const privateService = require("../../private-purchases/privatePurchases.service");
    const acp = { id: 1, fullname: "ACP Uno", role: "acp_comercial", email: "acp@fam-project.com" };
    const send = (overrides = {}) => service.sendProcessEmail({
      entityType: "private_purchase", entityId: "pp-1", author: acp,
      to: "proveedor@externo.com", subject: "Disponibilidad", body: "Solicito disponibilidad",
      purpose: "availability_request", ...overrides,
    });

    afterEach(() => jest.restoreAllMocks());

    test("valida el flujo antes de enviar: si no corresponde, el correo no sale", async () => {
      jest.spyOn(privateService, "validateNotesEmail").mockRejectedValue(Object.assign(new Error("no pedida"), { status: 409 }));
      await expect(send()).rejects.toMatchObject({ status: 409 });
      expect(mockSendMail).not.toHaveBeenCalled();
    });

    test("tras enviar registra el correo en la compra con destinatarios e hilo", async () => {
      jest.spyOn(privateService, "validateNotesEmail").mockResolvedValue({});
      const register = jest.spyOn(privateService, "completeNotesEmail").mockResolvedValue({});
      mockSendMail.mockResolvedValue({ delivered: true, via: "gmail", providerThreadId: "thr-1", rfc822MessageId: "<m1>" });
      const note = await send();
      expect(note.email_meta.purpose).toBe("availability_request");
      expect(note.email_meta.gmail_thread_id).toBe("thr-1");
      expect(register).toHaveBeenCalledWith("availability_request", "pp-1", acp, expect.objectContaining({ to: ["proveedor@externo.com"], threadId: "thr-1", messageId: "<m1>" }));
    });

    test("solo aplica a expedientes de compra", async () => {
      await expect(send({ entityType: "business_case", entityId: "bc-1" })).rejects.toMatchObject({ status: 400 });
      expect(mockSendMail).not.toHaveBeenCalled();
    });
  });

  test("rejects sending an email with an invalid recipient address", async () => {
    const author = { id: 1, fullname: "Autor Uno", role: "acp_comercial", email: "autor@fam-project.com" };
    await expect(
      service.sendProcessEmail({
        entityType: "public_purchase", entityId: "abc-123", author,
        to: "no-es-un-correo", subject: "Asunto", body: "Cuerpo",
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  test("replies to a linked Gmail communication in its original thread and records it as a child note", async () => {
    const author = { id: 1, fullname: "Autor Uno", role: "acp_comercial", email: "autor@fam-project.com" };
    const reply = await service.sendProcessEmail({
      entityType: "public_purchase",
      entityId: "abc-123",
      author,
      to: "no-debe-usarse@externo.com",
      subject: "Asunto alterado",
      body: "Respuesta enviada desde SPI.",
      replyToNoteId: 81,
    });

    const sentArgs = mockSendMail.mock.calls[0][0];
    expect(sentArgs.to).toEqual(["cliente@externo.com"]);
    expect(sentArgs.subject).toBe("Re: Seguimiento comercial");
    expect(sentArgs.threadId).toBe("gmail-thread-1");
    expect(sentArgs.delegatedUser).toBe("administrador@fam-project.com");
    expect(sentArgs.requireThreading).toBe(true);
    expect(reply.parent_note_id).toBe(81);
    expect(reply.email_meta.reply_to_note_id).toBe(81);
  });

  test("surfaces a clean error when the mailer fails to deliver", async () => {
    mockSendMail.mockResolvedValue({ delivered: false, via: "none" });
    const author = { id: 1, fullname: "Autor Uno", role: "acp_comercial", email: "autor@fam-project.com" };
    await expect(
      service.sendProcessEmail({
        entityType: "public_purchase", entityId: "abc-123", author,
        to: "cliente@externo.com", subject: "Asunto", body: "Cuerpo",
      }),
    ).rejects.toMatchObject({ status: 502 });
  });

  test("allows attaching an image to a plain note", async () => {
    const author = { id: 1, fullname: "Autor Uno", role: "acp_comercial" };
    const note = await service.createNote({
      entityType: "public_purchase",
      entityId: "abc-123",
      author,
      body: "Mira esta foto",
      attachments: [{ filename: "foto.png", contentType: "image/png", contentBase64: Buffer.from("img").toString("base64") }],
    });
    expect(note.attachments).toHaveLength(1);
    expect(note.attachments[0].filename).toBe("foto.png");
  });

  test("rejects a non-image attachment on a plain note", async () => {
    const author = { id: 1, fullname: "Autor Uno", role: "acp_comercial" };
    await expect(
      service.createNote({
        entityType: "public_purchase",
        entityId: "abc-123",
        author,
        body: "Mira este archivo",
        attachments: [{ filename: "reporte.pdf", contentType: "application/pdf", contentBase64: Buffer.from("pdf").toString("base64") }],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  test("records an outbound flow email as an email note without sending anything", async () => {
    const author = { id: 1, fullname: "ACP Uno", role: "acp_comercial" };
    const note = await service.recordOutboundEmail({
      entityType: "private_purchase",
      entityId: 77,
      author,
      to: "proveedor@externo.com, otro@externo.com",
      subject: "Solicitud de disponibilidad",
      html: "<p>Equipo <strong>cobas</strong></p>",
    });
    expect(note).toMatchObject({ note_type: "email", entity_type: "private_purchase", entity_id: "77" });
    expect(note.email_meta).toMatchObject({ direction: "outbound", to: ["proveedor@externo.com", "otro@externo.com"] });
    expect(note.body).toContain("Equipo cobas");
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  test("automatic notes never throw: missing author or database failure returns null", async () => {
    await expect(
      service.recordAutomaticNote({ entityType: "business_case", entityId: "bc-1", author: null, body: "Sección cerrada" }),
    ).resolves.toBeNull();

    const db = require("../../../config/db");
    db.query.mockRejectedValueOnce(new Error("db caida"));
    await expect(
      service.recordAutomaticNote({ entityType: "business_case", entityId: "bc-1", author: { id: 1 }, body: "Sección cerrada" }),
    ).resolves.toBeNull();
  });

  test("records an automatic note when the authenticated user is identified by JWT subject", async () => {
    const note = await service.recordAutomaticNote({
      entityType: "business_case",
      entityId: "bc-1",
      author: { sub: "8", fullname: "Actor JWT", role: "comercial" },
      body: "Sección cerrada en Business Case: Datos Generales",
    });

    expect(note).toMatchObject({
      entity_type: "business_case",
      entity_id: "bc-1",
      author_id: 8,
      author_name_snapshot: "Actor JWT",
    });
  });
});

describe("process-notes: hilo de compra unido al del Business Case de origen", () => {
  const db = require("../../../config/db");
  const service = require("../processNotes.service");

  beforeEach(() => db.query.mockReset());

  test("listNotes de una compra incluye las notas del BC que la origino", async () => {
    db.query
      .mockResolvedValueOnce({ rows: [{ business_case_id: "bc-1" }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, thread_entity_type: "business_case" }, { id: 2, thread_entity_type: "private_purchase" }] });

    const notes = await service.listNotes("private_purchase", "pp-9");

    expect(notes).toHaveLength(2);
    expect(db.query.mock.calls[0][0]).toMatch(/FROM private_purchase_requests/);
    expect(db.query.mock.calls[1][0]).toMatch(/n\.entity_type = 'business_case' AND n\.entity_id = \$3/);
    expect(db.query.mock.calls[1][1]).toEqual(["private_purchase", "pp-9", "bc-1", 0]);
  });

  test("listNotes de un BC no busca hilo de origen", async () => {
    db.query.mockResolvedValueOnce({ rows: [] });

    await service.listNotes("business_case", "bc-1");

    expect(db.query).toHaveBeenCalledTimes(1);
    expect(db.query.mock.calls[0][1]).toEqual(["business_case", "bc-1", null, 0]);
  });

  test("markNoteRead acepta una nota del hilo del BC de origen", async () => {
    db.query
      .mockResolvedValueOnce({ rows: [] }) // no esta en el hilo de la compra
      .mockResolvedValueOnce({ rows: [{ business_case_id: "bc-1" }] })
      .mockResolvedValueOnce({ rows: [{ id: 5 }] }) // si esta en el hilo del BC
      .mockResolvedValueOnce({ rows: [] }); // insert de lectura

    await expect(service.markNoteRead("private_purchase", "pp-9", 5, 7)).resolves.toBeUndefined();
    expect(db.query.mock.calls[2][1]).toEqual([5, "bc-1"]);
  });
});

describe("etiqueta del proceso en compras privadas", () => {
  it("lee el nombre del cliente desde client_snapshot, no de una columna client_name inexistente", async () => {
    const db = require("../../../config/db");
    const service = require("../processNotes.service");
    db.query.mockReset();
    db.query.mockResolvedValue({ rows: [{ id: "pp-1", label: "Cliente" }] });
    await service.assertParticipantAccess("private_purchase", "pp-1", { id: 1, role: "admin" });
    const labelQuery = db.query.mock.calls.map(([sql]) => sql).find((sql) => sql.includes("AS label FROM private_purchase_requests"));
    expect(labelQuery).toMatch(/client_snapshot->>'name'/);
    expect(labelQuery).not.toMatch(/\bclient_name\b/);
  });
});
