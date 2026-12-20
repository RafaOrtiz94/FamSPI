// Huecos encontrados en el E2E multirrol del workspace de compras (2026-11-28, venta privada).

jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));
jest.mock("../../../utils/drive", () => ({ uploadBase64File: jest.fn(), ensureFolder: jest.fn(), drive: {} }));

const db = require("../../../config/db");
const service = require("../privatePurchases.service");

describe("privatePurchases – huecos del E2E del workspace", () => {
  beforeEach(() => jest.clearAllMocks());

  it("venta: la disponibilidad sigue confirmada despues de enviar la oferta (la proforma no queda bloqueada)", () => {
    const venta = { status: "offer_sent", offer_kind: "venta", provider_response_at: "2026-11-28", extra: {} };
    expect(service._effectiveAvailabilityStage(venta)).toBe("confirmed");
    expect(service._effectiveAvailabilityStage({ ...venta, status: "inspection_requested" })).toBe("confirmed");
    // Sin respuesta del proveedor (p. ej. reserva interna) o ya en contrato: no aplica.
    expect(service._effectiveAvailabilityStage({ ...venta, provider_response_at: null })).toBeNull();
    expect(service._effectiveAvailabilityStage({ ...venta, status: "contract_available" })).toBeNull();
    expect(service._effectiveAvailabilityStage({ ...venta, status: "acp_availability_requested" })).toBe("requested");
  });

  it("fechas de entrega: sin inicio/fin no se avanza a delivery_dates_submitted", async () => {
    db.query.mockResolvedValue({ rows: [{ status: "delivery_dates_requested", delivery_dates_json: null }] });
    jest.spyOn(service, "_hasRoleToken").mockReturnValue(true);
    await expect(service.setDeliveryDates("pp-1", undefined, { id: 1, role: "jefe_operaciones" }))
      .rejects.toMatchObject({ code: "DELIVERY_DATES_REQUIRED" });
    const updates = db.query.mock.calls.filter(([sql]) => /UPDATE private_purchase_requests/i.test(sql) && /delivery_dates_json/.test(sql));
    expect(updates).toHaveLength(0);
  });
});
