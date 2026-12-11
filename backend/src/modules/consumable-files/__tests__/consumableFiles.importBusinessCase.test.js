jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const db = require("../../../config/db");
const { importBusinessCaseLines } = require("../consumableFiles.service");

describe("consumable-files – importBusinessCaseLines", () => {
  test("el maximo usa los kits planificados del BC (cajas x unidades por caja), no annual_qty", async () => {
    const inserts = [];
    const client = {
      release: jest.fn(),
      query: jest.fn(async (sql, params) => {
        const text = String(sql);
        if (text.includes("FROM public.consumable_file_sections")) return { rows: [{ id: 26, consumable_file_id: "file-1" }] };
        if (text.includes("FROM public.consumable_files")) return { rows: [{ id: "file-1", status: "draft", business_case_id: "bc-1" }] };
        if (text.includes("FROM public.bc_consumption_items")) {
          return {
            rows: [
              // annual_qty en ml: el maximo sale de planned_qty (16 kits) y units_per_box del catalogo.
              { item_key: "cons:27:20", name: "CELLPACK DCL", item_type: "reactivo", annual_qty: "7200.00", box_qty: "16.00", units_per_box: "1" },
              { item_key: "cons:27:53", name: "XN Check", item_type: "control", annual_qty: "0.00", box_qty: "1.00", units_per_box: "3" },
            ],
          };
        }
        if (text.includes("INSERT INTO public.consumable_file_lines")) inserts.push(params);
        return { rows: [] };
      }),
    };
    db.getClient.mockResolvedValue(client);
    db.query.mockResolvedValue({ rows: [] }); // getFileDetail posterior: no es parte de esta prueba

    await importBusinessCaseLines({ sectionId: 26, user: { id: 7, role: "comercial" } }).catch(() => null);

    // params: [section, item_key, name, type, catalog, equipment, max_units, bc_key, snapshot, user, units_per_box, box_qty]
    expect(inserts.map((p) => ({ key: p[1], max: p[6], unitsPerBox: p[10], boxes: p[11] }))).toEqual([
      { key: "bc:cons:27:20", max: 16, unitsPerBox: 1, boxes: 16 },
      { key: "bc:cons:27:53", max: 3, unitsPerBox: 3, boxes: 1 },
    ]);
  });
});
