jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const db = require("../../../config/db");
const service = require("../consumableFiles.service");

const comercial = { id: 7, role: "comercial" };

describe("consumable-files – cantidades maximas solo desde el business case", () => {
  test.each([
    ["addLine", { sectionId: 1, payload: { box_qty: 3 } }],
    ["updateLine", { lineId: 1, payload: { box_qty: 9 } }],
    ["deleteLine", { lineId: 1 }],
    ["importEquipmentLines", { sectionId: 1, equipmentId: 2, boxQty: 4 }],
  ])("%s se rechaza sin tocar la base", async (fn, args) => {
    db.getClient.mockClear();
    await expect(service[fn]({ ...args, user: comercial })).rejects.toMatchObject({ code: "MAX_FROM_BUSINESS_CASE_ONLY", status: 403 });
    expect(db.getClient).not.toHaveBeenCalled();
  });
});

describe("consumable-files – createOrder: el excedente exige motivo", () => {
  // Expediente registrado con una linea de maximo 10 y nada consumido.
  const buildClient = () => {
    const client = {
      release: jest.fn(),
      query: jest.fn(async (sql) => {
        const text = String(sql);
        if (text.includes("INSERT INTO public.consumable_orders")) return { rows: [{ id: 50 }] };
        if (/FROM public\.consumable_files\b/.test(text)) {
          return { rows: [{ id: "f1", status: "registered", created_by: 7, metadata: { standalone: { advisor_user_id: 7 } } }] };
        }
        if (text.includes("FROM public.consumable_file_lines")) return { rows: [{ id: 1, max_units: 10 }] };
        return { rows: [] };
      }),
    };
    db.getClient.mockResolvedValue(client);
    db.query.mockResolvedValue({ rows: [] });
    return client;
  };

  test("pedir sobre el maximo sin motivo se rechaza", async () => {
    buildClient();
    await expect(service.createOrder({ fileId: "f1", period: "2026-12", lines: [{ consumable_file_line_id: 1, requested_new_units: 12 }], user: comercial }))
      .rejects.toMatchObject({ code: "EXTRA_REASON_REQUIRED" });
  });

  test("con motivo pasa y queda guardado en las notas del pedido", async () => {
    const client = buildClient();
    await service.createOrder({
      fileId: "f1", period: "2026-12", extraReason: "Campana de diabetes del hospital", lines: [{ consumable_file_line_id: 1, requested_new_units: 12 }], user: comercial,
    }).catch(() => null);
    const notesUpdate = client.query.mock.calls.find(([sql]) => String(sql).includes("SET notes = $2"));
    expect(notesUpdate?.[1]?.[1]).toContain("Motivo del excedente: Campana de diabetes del hospital");
  });
});
