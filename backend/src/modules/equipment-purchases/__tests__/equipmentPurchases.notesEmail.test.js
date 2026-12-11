// Correos al proveedor desde el chat del proceso: validacion previa al envio (compra publica).

jest.mock("../../../config/db", () => ({ query: jest.fn().mockResolvedValue({ rows: [] }), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const service = require("../equipmentPurchases.service");

describe("equipmentPurchases – validateNotesEmail", () => {
  it("rechaza un proposito que no aplica a la compra publica", async () => {
    await expect(service.validateNotesEmail("otro", "p-1", { id: 1, role: "acp_comercial" }))
      .rejects.toMatchObject({ status: 400 });
  });

  it("solo ACP o jefatura pueden enviar correos de flujo al proveedor", async () => {
    await expect(service.validateNotesEmail("proforma_request", "p-1", { id: 2, role: "comercial" }))
      .rejects.toMatchObject({ status: 403 });
  });
});
