// Bandeja de facturas automaticas: identificacion del comprador y lectura de adjuntos XML de Gmail.

jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const db = require("../../../config/db");
const { normalizeBuyerCedula, collectXmlAttachments, decodeBase64Url, syncInvoiceMailboxes, retryPending } = require("../viaticosInvoiceInbox.service");

describe("syncInvoiceMailboxes", () => {
  const OLD_ENV = process.env.VIATICOS_INVOICE_MAILBOXES;
  afterAll(() => { process.env.VIATICOS_INVOICE_MAILBOXES = OLD_ENV; });

  it("sin correos nuevos no consulta la base de datos, y la siguiente lectura pide a Gmail solo lo nuevo", async () => {
    process.env.VIATICOS_INVOICE_MAILBOXES = "facturas@fam-project.com";
    db.query.mockClear();
    const queries = [];
    const gmailFactory = () => ({ users: { messages: { list: async ({ q }) => { queries.push(q); return { data: { messages: [] } }; } } } });

    const first = await syncInvoiceMailboxes({ gmailFactory });
    const second = await syncInvoiceMailboxes({ gmailFactory });

    expect(first.message).toBe("Sin correos nuevos con facturas");
    expect(second.mensajes).toBe(0);
    expect(db.query).not.toHaveBeenCalled();
    expect(queries[0]).toMatch(/newer_than:\d+d/);
    expect(queries[1]).toMatch(/after:\d+/);
  });
});

describe("normalizeBuyerCedula", () => {
  it("la factura a la cedula o al RUC de persona natural identifica a la misma persona", () => {
    expect(normalizeBuyerCedula("1805344353")).toBe("1805344353");
    expect(normalizeBuyerCedula("1805344353001")).toBe("1805344353");
    expect(normalizeBuyerCedula(" 1805344353-001 ")).toBe("1805344353");
  });

  it("un RUC que no termina en 001 no se recorta (no corresponde a ninguna cedula)", () => {
    expect(normalizeBuyerCedula("1790012345002")).toBe("1790012345002");
    expect(normalizeBuyerCedula(null)).toBe("");
  });
});

describe("collectXmlAttachments", () => {
  it("encuentra los .xml en partes anidadas e ignora el PDF y el cuerpo", () => {
    const payload = {
      parts: [
        { mimeType: "text/html", filename: "", body: { data: "x" } },
        {
          mimeType: "multipart/mixed",
          parts: [
            { filename: "Factura-001.XML", body: { attachmentId: "att-1" } },
            { filename: "RIDE-001.pdf", body: { attachmentId: "att-2" } },
          ],
        },
        { filename: "autorizacion.xml", body: { data: "PHg-PC94Pg" } },
      ],
    };
    expect(collectXmlAttachments(payload)).toEqual([
      { filename: "Factura-001.XML", attachmentId: "att-1", data: null },
      { filename: "autorizacion.xml", attachmentId: null, data: "PHg-PC94Pg" },
    ]);
  });
});

describe("decodeBase64Url", () => {
  it("decodifica el base64url que entrega la API de Gmail", () => {
    const xml = "<factura><infoTributaria>á</infoTributaria></factura>";
    const encoded = Buffer.from(xml, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(decodeBase64Url(encoded)).toBe(xml);
  });
});

describe("retryPending: orden automatico por salida", () => {
  // Simula la base segun el SQL: item pendiente de una fecha pasada, sin viatico editable.
  const mockDb = ({ exitOnDate }) => {
    const updates = [];
    db.query.mockReset();
    db.query.mockImplementation(async (sql, params = []) => {
      if (/FROM travel_allowance_invoice_inbox\s+WHERE/.test(sql) && /SELECT \*/.test(sql)) {
        return { rows: [{ id: 1, user_id: 7, access_key: "x", kind: "xml", issue_date: "2026-10-01", status: "pendiente" }] };
      }
      if (/FROM users WHERE id/.test(sql)) return { rows: [{ id: 7, email: "a@b.c", role: "comercial" }] };
      if (/FROM travel_allowances ta\s+JOIN attendance_exceptions/.test(sql)) return { rows: [] };
      if (/SELECT EXISTS/.test(sql)) return { rows: [{ found: exitOnDate }] };
      if (/UPDATE travel_allowance_invoice_inbox/.test(sql)) { updates.push(params); return { rows: [] }; }
      return { rows: [] };
    });
    return updates;
  };

  it("sin salida ese dia la factura se descarta sola", async () => {
    const updates = mockDb({ exitOnDate: false });
    await retryPending({ userId: 7 });
    expect(updates[0]).toEqual([1, "descartada", null, expect.stringMatching(/automaticamente/)]);
  });

  it("con salida ese dia pero viatico cerrado queda por revisar", async () => {
    const updates = mockDb({ exitOnDate: true });
    await retryPending({ userId: 7 });
    expect(updates[0][1]).toBe("pendiente");
  });
});
