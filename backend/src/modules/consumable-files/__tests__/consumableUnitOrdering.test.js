// Decision 2026-12-10: calibradores, controles y materiales se piden en unidades (1 = 1 frasco); los reactivos
// siguen en kits completos (el kit no se parte).
jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const db = require("../../../config/db");
const { createOrder } = require("../consumableFiles.service");

const FILE_ID = "11111111-1111-4111-8111-111111111111";
const user = { id: 9, role: "admin" };
function mockClient(itemType) {
  const client = {
    query: jest.fn(async (q) => {
      const text = typeof q === "string" ? q : q.text;
      if (/FROM public\.consumable_files/.test(text)) return { rows: [{ id: FILE_ID, status: "registered", metadata: {} }] };
      if (/FROM public\.consumable_file_lines l/.test(text) && /FOR UPDATE/.test(text)) {
        return { rows: [{ id: 1, consumable_file_id: FILE_ID, item_name: "FT4 CalSet", item_type: itemType, units_per_box: 2, max_units: 10, catalog_consumable_id: 455 }] };
      }
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  db.getClient.mockResolvedValue(client);
  db.query.mockResolvedValue({ rows: [] });
}
const order = () => createOrder({ fileId: FILE_ID, period: "2026-12", lines: [{ id: 1, requested_units: 1, request_mode: "unit", request_qty: 1 }], user });
const codeOf = (promise) => promise.then(() => null, (error) => error.code);

describe("consumable-files – pedido por unidad", () => {
  beforeEach(() => jest.clearAllMocks());

  it("calibrador: 1 unidad de un kit de 2 no choca con la regla del kit completo", async () => {
    mockClient("calibrador");
    expect(await codeOf(order())).not.toBe("ORDER_PARTIAL_KIT");
  });

  it("control y material: igual, por unidad", async () => {
    mockClient("control");
    expect(await codeOf(order())).not.toBe("ORDER_PARTIAL_KIT");
    mockClient("material");
    expect(await codeOf(order())).not.toBe("ORDER_PARTIAL_KIT");
  });

  it("reactivo: sigue en kits completos", async () => {
    mockClient("reactivo");
    expect(await codeOf(order())).toBe("ORDER_PARTIAL_KIT");
  });
});
