jest.mock("../../../config/db", () => ({ query: jest.fn() }));
jest.mock("../../../config/logger", () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }));
jest.mock("../../../utils/drive", () => ({ ensureFolder: jest.fn(async () => ({ id: "acta-folder" })), uploadBase64File: jest.fn(async () => ({ id: "fst10-final", webViewLink: "https://drive/fst10-final" })) }));
jest.mock("../../servicio/fst10Document.service", () => ({ renderFst10Draft: jest.fn(async () => ({ fileId: "draft-1", link: "https://docs/draft-1" })) }));
jest.mock("../../servicio/fst14.service", () => ({ trackFst10WorkflowDocument: jest.fn(async () => null) }));
jest.mock("../equipmentPurchases.service", () => ({
  getById: jest.fn(async () => ({ id: "p1" })),
  mapRequestRow: jest.fn((row) => row),
  mergeExtra: (base, patch) => ({ ...(base || {}), ...patch }),
  safeJsonParse: (v, f) => { try { return JSON.parse(v); } catch { return f; } },
  hasRoleToken: (user, token) => String(user?.role || "") === token,
}));

const db = require("../../../config/db");
const { renderFst10Draft } = require("../../servicio/fst10Document.service");
const { runDeliveryActStep } = require("../publicDeliveryAct.service");

const baseRow = (overrides = {}) => ({
  id: "p1",
  status: "dispatch_ready",
  drive_folder_id: "root",
  client_id: null,
  client_name: "Hospital",
  equipment: [{ name: "cobas e 411", sku: "E411", quantity: 1 }],
  extra: { serial_number: "SER-1", installation_workflow: { visual_reception: { status: "completed" } }, otro_dato: "se conserva" },
  ...overrides,
});

const mockRow = (row) => {
  db.query.mockImplementation(async (sql, params) => {
    if (/^SELECT \* FROM equipment_purchase_requests/.test(sql)) return { rows: [row] };
    if (/nextval/.test(sql)) return { rows: [{ seq: 7 }] };
    if (/^UPDATE equipment_purchase_requests/.test(sql)) {
      const cols = sql.match(/SET (.*), updated_at/)[1].split(", ").map((a) => a.split(" = ")[0]);
      const updated = { ...row };
      cols.forEach((c, i) => { updated[c] = params[i + 1]; });
      return { rows: [updated] };
    }
    return { rows: [] };
  });
};

describe("F.ST-10 en compras públicas", () => {
  beforeEach(() => jest.clearAllMocks());

  test("logística genera el borrador con los equipos y la serie registrada", async () => {
    mockRow(baseRow());
    const out = await runDeliveryActStep({ id: "p1", step: "draft", user: { role: "jefe_logistica", fullname: "Log" }, payload: {} });
    expect(renderFst10Draft.mock.calls[0][0].items[0]).toMatchObject({ name: "cobas e 411", serial: "SER-1" });
    expect(out.delivery_act_draft_document_id).toBe("draft-1");
    expect(out.delivery_act_number).toBe(`${new Date().getFullYear()}-SPI-0007`);
  });

  test("un técnico no puede generar el borrador", async () => {
    mockRow(baseRow());
    await expect(runDeliveryActStep({ id: "p1", step: "draft", user: { role: "ing_servicio" } })).rejects.toMatchObject({ status: 403 });
  });

  test("el F.ST-10 final exige la firma de logística", async () => {
    mockRow(baseRow({ delivery_act_draft_document_id: "d", delivery_act_assigned_to_email: "t@x" }));
    await expect(runDeliveryActStep({ id: "p1", step: "final", user: { role: "ing_servicio", email: "t@x" }, payload: { actBase64: "QQ==", fileName: "a.pdf" } }))
      .rejects.toMatchObject({ status: 409, code: "LOGISTICS_SIGNATURE_REQUIRED" });
  });

  test("solo el técnico asignado sube el final", async () => {
    mockRow(baseRow({ delivery_act_logistics_signed_document_id: "l", delivery_act_assigned_to_email: "otro@x" }));
    await expect(runDeliveryActStep({ id: "p1", step: "final", user: { role: "ing_servicio", email: "t@x" }, payload: { actBase64: "QQ==", fileName: "a.pdf" } }))
      .rejects.toMatchObject({ status: 403, code: "TECH_ASSIGNED_ONLY" });
  });

  test("el F.ST-10 final habilita la fase 2 sin perder el resto de extra", async () => {
    mockRow(baseRow({ delivery_act_logistics_signed_document_id: "l", delivery_act_assigned_to_email: "t@x" }));
    const out = await runDeliveryActStep({ id: "p1", step: "final", user: { role: "ing_servicio", email: "t@x" }, payload: { actBase64: "QQ==", fileName: "a.pdf" } });
    const extra = JSON.parse(out.extra);
    expect(out.delivery_act_document_id).toBe("fst10-final");
    expect(extra.installation_workflow.delivery_act.final_file_id).toBe("fst10-final");
    expect(extra.otro_dato).toBe("se conserva");
    expect(extra.serial_number).toBe("SER-1");
  });
});
