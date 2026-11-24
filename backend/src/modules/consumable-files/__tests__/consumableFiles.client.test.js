// El expediente standalone exige cliente (client_requests) al crearse y al registrarse (CC-LC-008).
jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const db = require("../../../config/db");
const { createStandaloneFile, validateStandaloneRegistration } = require("../consumableFiles.service");

const comercial = { id: 7, role: "comercial" };
const base = { processName: "HGP Consumibles 2027", contractObject: "Reactivos", equipmentIds: [1], user: comercial };

describe("consumable-files – cliente obligatorio", () => {
  beforeEach(() => jest.clearAllMocks());

  it("crear sin cliente falla antes de abrir la transacción", async () => {
    await expect(createStandaloneFile({ ...base, clientId: null })).rejects.toMatchObject({ code: "STANDALONE_CLIENT_REQUIRED" });
    await expect(createStandaloneFile({ ...base, clientId: "abc" })).rejects.toMatchObject({ code: "STANDALONE_CLIENT_REQUIRED" });
    expect(db.getClient).not.toHaveBeenCalled();
  });

  it("registrar sin cliente falla; con cliente en la columna o en metadata pasa esa validación", () => {
    const meta = { contracting_entity: "HGP", contract_object: "Reactivos", advisor_user_id: 7, selected_equipment_ids: [1] };
    expect(() => validateStandaloneRegistration({ client_id: null, metadata: { standalone: meta } })).toThrow(expect.objectContaining({ code: "STANDALONE_CLIENT_REQUIRED" }));
    // Con cliente, la siguiente validación que falla es la de documentos (no la de cliente)
    expect(() => validateStandaloneRegistration({ client_id: 1463, metadata: { standalone: meta } })).not.toThrow(expect.objectContaining({ code: "STANDALONE_CLIENT_REQUIRED" }));
    expect(() => validateStandaloneRegistration({ client_id: null, metadata: { standalone: { ...meta, client_id: 1463 } } })).not.toThrow(expect.objectContaining({ code: "STANDALONE_CLIENT_REQUIRED" }));
  });
});
