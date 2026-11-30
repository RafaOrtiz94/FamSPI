// Disponibilidad ACP en paralelo a la oferta (comodato con Business Case) y requisitos del contrato.

jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const db = require("../../../config/db");
const service = require("../privatePurchases.service");

const bcComodato = (overrides = {}) => ({ id: "pp-1", business_case_id: "bc-1", offer_kind: "comodato", extra: {}, ...overrides });

describe("privatePurchases – pista paralela de disponibilidad", () => {
  beforeEach(() => jest.clearAllMocks());

  it("aplica a comodato con BC fuera de los status de disponibilidad", () => {
    expect(service._usesParallelAvailability(bcComodato({ status: "offer_sent" }))).toBe(true);
    expect(service._usesParallelAvailability(bcComodato({ status: "business_case_feasibility_approved" }))).toBe(true);
  });

  it("no aplica sin BC, a otra modalidad, ni si el status ya es de disponibilidad (flujo previo)", () => {
    expect(service._usesParallelAvailability({ status: "offer_sent", offer_kind: "comodato" })).toBe(false);
    expect(service._usesParallelAvailability(bcComodato({ status: "offer_sent", offer_kind: "venta" }))).toBe(false);
    expect(service._usesParallelAvailability(bcComodato({ status: "acp_availability_requested" }))).toBe(false);
  });

  it("la etapa sale de extra en la pista paralela y del status en el flujo lineal", () => {
    expect(service._effectiveAvailabilityStage(bcComodato({ status: "client_registered", extra: { availability_stage: "confirmed" } }))).toBe("confirmed");
    expect(service._effectiveAvailabilityStage(bcComodato({ status: "client_registered" }))).toBeNull();
    expect(service._effectiveAvailabilityStage({ status: "acp_availability_cu_pending" })).toBe("cu_pending");
    expect(service._effectiveAvailabilityStage({ status: "offer_sent" })).toBeNull();
  });

  it("avanzar la etapa en paralelo actualiza extra y no mueve el status", async () => {
    db.query.mockResolvedValue({ rows: [] });
    const transitionSpy = jest.spyOn(service, "transitionState");
    const result = await service._advanceAvailability(bcComodato({ status: "offer_sent" }), "requested", { id: 7 }, "motivo");
    expect(result).toEqual({ parallel: true, availability_stage: "requested" });
    expect(transitionSpy).not.toHaveBeenCalled();
    expect(db.query.mock.calls[0][1]).toEqual(["pp-1", "requested", 7, "motivo"]);
    transitionSpy.mockRestore();
  });

  it("la solicitud de proforma desde el chat valida sin enviar ni registrar (dryRun)", async () => {
    db.query.mockResolvedValue({ rows: [bcComodato({ status: "offer_sent", extra: { availability_stage: "confirmed" } })] });
    const result = await service.validateNotesEmail("proforma_request", "pp-1", { id: 7, role: "jefe_operaciones" });
    expect(result).toEqual({ ok: true });
    expect(db.query.mock.calls.some(([sql]) => String(sql).includes("UPDATE"))).toBe(false);
  });

  it("la solicitud de proforma desde el chat exige disponibilidad confirmada", async () => {
    db.query.mockResolvedValue({ rows: [bcComodato({ status: "offer_sent", extra: { availability_stage: "requested" } })] });
    await expect(service.validateNotesEmail("proforma_request", "pp-1", { id: 7, role: "jefe_operaciones" }))
      .rejects.toMatchObject({ status: 409 });
  });

  it("el contrato de un comodato con BC exige la proforma firmada (disponibilidad confirmada)", async () => {
    jest.spyOn(service, "_assertNotPaused").mockResolvedValue();
    db.query.mockResolvedValue({ rows: [bcComodato({ status: "client_registered", contract_document_id: null })] });
    await expect(
      service.uploadContract("pp-1", { fileId: "f-1" }, { id: 7, role: "comercial" }),
    ).rejects.toMatchObject({ status: 409, code: "AVAILABILITY_REQUIRED_BEFORE_CONTRACT" });
  });

  it("con proforma firmada, el contrato exige inspeccion del BC completada u operativa solicitada", async () => {
    jest.spyOn(service, "_assertNotPaused").mockResolvedValue();
    db.query.mockImplementation((sql) => {
      if (String(sql).includes("environment_inspection_request")) return Promise.resolve({ rows: [{ inspection: { status: "approved" } }] });
      return Promise.resolve({ rows: [bcComodato({ status: "client_registered", extra: { proforma_signed_file_id: "p-1" } })] });
    });
    await expect(
      service.uploadContract("pp-1", { fileId: "f-1" }, { id: 7, role: "comercial" }),
    ).rejects.toMatchObject({ status: 409, code: "INSPECTION_REQUIRED_BEFORE_CONTRACT" });
  });

  it("el contrato no se guarda si el estado no permite pasar a firma del cliente", async () => {
    jest.spyOn(service, "_assertNotPaused").mockResolvedValue();
    db.query.mockResolvedValue({ rows: [bcComodato({
      status: "client_registration_requested", business_case_id: null, offer_kind: "venta", contract_document_id: null,
    })] });
    await expect(
      service.uploadContract("pp-1", { fileId: "f-1" }, { id: 7, role: "backoffice_comercial" }),
    ).rejects.toMatchObject({ status: 409, code: "INVALID_STATUS_FOR_CONTRACT" });
    expect(db.query.mock.calls.some(([sql]) => /UPDATE private_purchase_requests/i.test(String(sql)))).toBe(false);
  });
});
