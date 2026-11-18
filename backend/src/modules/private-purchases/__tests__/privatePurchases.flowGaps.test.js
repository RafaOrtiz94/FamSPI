// Huecos del flujo privado: reintento de disponibilidad rechazada, lista del ACP con la pista
// paralela y documento de identidad del cliente antes de gerencia.

jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));
jest.mock("../../../utils/drive", () => ({
  uploadBase64File: jest.fn().mockResolvedValue({ id: "drive-id-1" }),
  ensureFolder: jest.fn().mockResolvedValue({ id: "folder-1" }),
  drive: {},
}));

const db = require("../../../config/db");
const service = require("../privatePurchases.service");
const { PrivatePurchaseStateMachine } = require("../privatePurchaseStateMachine");

const comercial = { id: 7, role: "comercial" };

describe("privatePurchases – huecos del flujo", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it("disponibilidad rechazada en paralelo: se puede volver a pedir y el intento queda en el historial", async () => {
    const rejected = {
      id: "pp-1", status: "offer_sent", business_case_id: "bc-1", offer_kind: "comodato",
      forwarded_to_acp_at: "2026-10-01", availability_email_sent_at: "2026-10-02",
      provider_response: "sin stock", provider_response_at: "2026-10-03",
      extra: { availability_stage: "rejected", availability_stage_reason: "sin stock" },
    };
    db.query.mockImplementation((sql) => Promise.resolve({ rows: String(sql).trim().startsWith("SELECT") ? [rejected] : [] }));
    const advance = jest.spyOn(service, "_advanceAvailability").mockResolvedValue({ parallel: true });

    await expect(service.forwardToAcp("pp-1", comercial)).resolves.toEqual({ forwarded: true });

    const reset = db.query.mock.calls.find(([sql]) => String(sql).includes("availability_history"));
    expect(reset).toBeTruthy();
    expect(String(reset[0])).toContain("forwarded_to_acp_at = NULL");
    expect(JSON.parse(reset[1][1])).toMatchObject({ provider_response: "sin stock", rejected_reason: "sin stock" });
    expect(advance).toHaveBeenCalledWith(expect.objectContaining({ id: "pp-1" }), "requested", comercial, expect.any(String));
  });

  it("disponibilidad ya pedida y no rechazada: sigue sin permitir duplicar la solicitud", async () => {
    db.query.mockResolvedValue({ rows: [{
      id: "pp-1", status: "offer_sent", business_case_id: "bc-1", offer_kind: "comodato",
      forwarded_to_acp_at: "2026-10-01", extra: { availability_stage: "requested" },
    }] });
    await expect(service.forwardToAcp("pp-1", comercial)).rejects.toMatchObject({ status: 409, code: "DOC_ALREADY_EXISTS" });
  });

  it("la lista del ACP incluye la pista paralela (extra.availability_stage) y los estados CU/importacion", async () => {
    db.query.mockResolvedValue({ rows: [] });
    await service.listByRole({ id: 9, role: "acp_comercial" }, "acp_comercial");
    const listCall = db.query.mock.calls.find(([sql]) => String(sql).includes("extra->>'availability_stage' = ANY($2)"));
    expect(listCall).toBeTruthy();
    expect(listCall[1][0]).toEqual(expect.arrayContaining(["acp_availability_cu_pending", "acp_availability_import_pending"]));
    expect(listCall[1][1]).toEqual(["requested", "cu_pending", "import_pending", "rejected"]);
  });

  it("contrato firmado por el cliente: si falta la cedula se rechaza ANTES de guardar el archivo", async () => {
    db.query.mockResolvedValue({ rows: [{ status: "pending_contract_client_signature", contract_document_id: "c-1", client_snapshot: {} }] });
    jest.spyOn(PrivatePurchaseStateMachine, "_checkRequiredDocumentsForGerencia")
      .mockResolvedValue({ missingDocs: ["CLIENT_ID", "CONTRACT_CLIENT_SIGNED"] });

    await expect(service.uploadClientSignedContract("pp-1", { contractBase64: "QQ==", fileName: "c.pdf" }, comercial))
      .rejects.toMatchObject({ status: 409, code: "DOCS_INCOMPLETE_FOR_GERENCIA", details: { missingDocs: ["CLIENT_ID"] } });
    expect(db.query.mock.calls.some(([sql]) => String(sql).includes("UPDATE"))).toBe(false);
  });

  it("compra trabada (contrato firmado ya cargado): reintentar la pasa a gerencia sin exigir el archivo", async () => {
    db.query.mockResolvedValue({ rows: [{ status: "pending_contract_client_signature", contract_document_id: "c-1", contract_client_signed_document_id: "s-1" }] });
    jest.spyOn(PrivatePurchaseStateMachine, "_checkRequiredDocumentsForGerencia").mockResolvedValue({ missingDocs: [] });
    const transition = jest.spyOn(service, "transitionState").mockResolvedValue({});

    await service.uploadClientSignedContract("pp-1", {}, comercial);
    expect(transition).toHaveBeenCalledWith("pp-1", "pending_contract_approval", comercial, expect.any(String));
  });

  it("subir la cedula la guarda en la compra y en el cliente aprobado, y reanuda la compra trabada", async () => {
    db.query.mockResolvedValue({ rows: [{
      id: "pp-1", status: "pending_contract_client_signature", contract_client_signed_document_id: "s-1",
      client_request_id: null, client_snapshot: { registered_client_id: 55 }, drive_folder_id: "f-0",
    }] });
    jest.spyOn(service, "_ensureDriveFolder").mockResolvedValue("f-0");
    const transition = jest.spyOn(service, "transitionState").mockResolvedValue({});

    const result = await service.uploadClientIdDocument("pp-1", { fileBase64: "QQ==", fileName: "cedula.pdf" }, comercial);

    expect(result).toEqual({ id_file_id: "drive-id-1", resumed: true });
    const sqls = db.query.mock.calls.map(([sql, params]) => [String(sql), params]);
    expect(sqls.some(([sql, p]) => sql.includes("'{id_file_id}'") && p[1] === "drive-id-1")).toBe(true);
    expect(sqls.some(([sql, p]) => sql.includes("UPDATE client_requests") && sql.includes("id_file_id IS NULL") && p[1] === "55")).toBe(true);
    expect(transition).toHaveBeenCalledWith("pp-1", "pending_contract_approval", comercial, expect.any(String));
  });

  it("el tecnico ing_servicio (rol migrado desde tecnico) puede registrar el F.ST-07", async () => {
    db.query.mockResolvedValue({ rows: [] });
    // Solo verificamos que pase la guarda de rol: sin compra devuelve 404, no 403.
    await expect(service.registerSiteInspection("pp-1", { result: "compliant" }, { id: 66, role: "ing_servicio" }))
      .rejects.not.toMatchObject({ status: 403 });
  });

  it("la ruta del acta final admite al tecnico asignado (el servicio valida que sea esa persona)", () => {
    const fs = require("fs");
    const routes = fs.readFileSync(require.resolve("../privatePurchases.routes.js"), "utf8");
    const line = routes.split("\n").find((l) => l.includes("/delivery-act/finalize"));
    expect(line).toContain("'ing_servicio'");
  });

  it("fechas de entrega: acepta delivery_start_at/delivery_end_at (lo que envia el frontend)", async () => {
    db.query.mockImplementation((sql) => Promise.resolve({ rows: String(sql).includes("delivery_dates_json,") ? [{ status: "delivery_dates_requested", delivery_dates_json: null }] : [{ id: "pp-1" }] }));
    const transition = jest.spyOn(service, "transitionState").mockResolvedValue({});
    jest.spyOn(service, "_assertSiteReadyForInstallation").mockImplementation(() => {});
    await service.setDeliveryDates("pp-1", { delivery_start_at: "2026-11-24", delivery_end_at: "2026-11-26" }, { id: 3, role: "jefe_operaciones" }).catch(() => {});
    const update = db.query.mock.calls.find(([sql]) => String(sql).includes("delivery_start_at = $3"));
    expect(update[1][2]).toBeInstanceOf(Date);
    expect(update[1][3]).toBeInstanceOf(Date);
    expect(transition.mock.calls[0][3]).toBe("Fechas de entrega establecidas: 2026-11-24 - 2026-11-26");
  });

  it("fechas de entrega: YYYY-MM-DD se guarda como fecha de Ecuador (no medianoche UTC)", async () => {
    db.query.mockImplementation((sql) => Promise.resolve({ rows: String(sql).includes("delivery_dates_json,") ? [{ status: "delivery_dates_requested", delivery_dates_json: null }] : [{ id: "pp-1" }] }));
    jest.spyOn(service, "transitionState").mockResolvedValue({});
    await service.setDeliveryDates("pp-1", { delivery_start_at: "2026-11-24", delivery_end_at: "2026-11-26" }, { id: 3, role: "jefe_operaciones" }).catch(() => {});
    const update = db.query.mock.calls.find(([sql]) => String(sql).includes("delivery_start_at = $3"));
    expect(update[1][2].toISOString()).toBe("2026-11-24T05:00:00.000Z");
  });

  it("fechas de entrega: en un estado que no admite la transicion no escribe nada", async () => {
    db.query.mockImplementation((sql) => Promise.resolve({ rows: String(sql).includes("delivery_dates_json,") ? [{ status: "pending_contract_approval", delivery_dates_json: null }] : [{ id: "pp-1" }] }));
    await expect(service.setDeliveryDates("pp-1", { delivery_start_at: "2026-11-24", delivery_end_at: "2026-11-26" }, { id: 3, role: "jefe_operaciones" }))
      .rejects.toMatchObject({ status: 400, code: "INVALID_TRANSITION" });
    expect(db.query.mock.calls.some(([sql]) => String(sql).includes("delivery_start_at = $3"))).toBe(false);
  });

  it("aviso a gerencia: nombra los documentos faltantes en español, no el codigo", async () => {
    db.query.mockResolvedValue({ rows: [{ status: "pending_contract_client_signature", contract_document_id: "c-1", client_snapshot: {} }] });
    jest.spyOn(PrivatePurchaseStateMachine, "_checkRequiredDocumentsForGerencia").mockResolvedValue({ missingDocs: ["CLIENT_ID"] });
    await expect(service.uploadClientSignedContract("pp-1", { contractBase64: "QQ==", fileName: "c.pdf" }, comercial))
      .rejects.toThrow("documento de identidad del cliente");
  });

  it("CRM: el contrato firmado (contract_available) pasa la oportunidad a Entrega e instalacion", () => {
    const fs = require("fs");
    const src = fs.readFileSync(require.resolve("../privatePurchases.service.js"), "utf8");
    expect(src).toMatch(/\[PRIVATE_PURCHASE_STATES\.CONTRACT_AVAILABLE\]: \[crmPurchaseSyncService\.STAGE_NAMES\.DELIVERY, null\]/);
  });

  describe("stock interno (comodato con BC)", () => {
    const purchase = { id: "pp-1", status: "business_case_in_progress", business_case_id: "bc-1", offer_kind: "comodato", extra: {}, equipment: [{ name: "Mindray BS-240" }], created_by: 7, client_snapshot: { name: "Cliente" } };
    const mockDb = ({ purchaseRow = purchase, unitRow = { id: 4, estado: "no_asignado", serial: "SN1" } } = {}) => {
      db.query.mockImplementation((sql) => {
        const q = String(sql);
        if (q.includes("FROM private_purchase_requests WHERE id")) return Promise.resolve({ rows: [purchaseRow] });
        if (q.includes("FROM public.equipos_unidad")) return Promise.resolve({ rows: unitRow ? [unitRow] : [] });
        return Promise.resolve({ rows: [] });
      });
    };

    it("otro asesor no puede reservar en un expediente ajeno", async () => {
      mockDb();
      await expect(service.reserveInternalUnit("pp-1", 4, { id: 99, role: "comercial" }))
        .rejects.toMatchObject({ status: 403, code: "ROLE_NOT_ALLOWED" });
    });

    it("no reserva una unidad que ya no esta no_asignado", async () => {
      mockDb({ unitRow: { id: 4, estado: "reservado", serial: "SN1" } });
      await expect(service.reserveInternalUnit("pp-1", 4, comercial))
        .rejects.toMatchObject({ status: 409, code: "UNIT_NOT_AVAILABLE" });
    });

    it("no permite una segunda reserva activa", async () => {
      mockDb({ purchaseRow: { ...purchase, extra: { internal_reservation: { unit_id: 3 } } } });
      await expect(service.reserveInternalUnit("pp-1", 4, comercial))
        .rejects.toMatchObject({ status: 409, code: "ALREADY_RESERVED" });
    });

    it("liberar sin reserva activa no hace nada", async () => {
      mockDb();
      await expect(service.releaseInternalReservation("pp-1", comercial)).resolves.toEqual({ released: false });
    });

    it("BC no factible libera la reserva interna despues de reescribir extra", () => {
      const src = require("fs").readFileSync(require.resolve("../../business-case/businessCase.service.js"), "utf8");
      const update = src.indexOf("JSON.stringify(privateExtra)],");
      const release = src.indexOf("releaseInternalReservation(privatePurchaseId");
      expect(update).toBeGreaterThan(0);
      expect(release).toBeGreaterThan(update);
    });
  });

  it("la cedula exige archivo", async () => {
    await expect(service.uploadClientIdDocument("pp-1", {}, comercial)).rejects.toMatchObject({ status: 400 });
  });
});
