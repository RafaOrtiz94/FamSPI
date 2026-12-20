// Enlazar con el catalogo una linea escrita a mano (Consumo y saldos): solo jefe de operaciones, solo el enlace.
jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const db = require("../../../config/db");
const { linkLineToCatalog } = require("../consumableFiles.service");

const ops = { id: 9, role: "jefe_operaciones" };
let calls;
function mockClient({ line, catalog }) {
  calls = [];
  const client = {
    query: jest.fn(async (q, params) => {
      calls.push({ q, params });
      if (/FROM public\.consumable_file_lines l/.test(q)) return { rows: line ? [line] : [] };
      if (/FROM public\.catalog_consumables/.test(q)) return { rows: catalog ? [catalog] : [] };
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  db.getClient.mockResolvedValue(client);
  return client;
}
const manualLine = { id: 5, catalog_consumable_id: null, snapshot: {}, consumable_file_id: "f1" };
const catalog = { id: 634, name: "A4 PRINTER PAPER", supplier_code: "4419987001", retired: false };
const updateCall = () => calls.find((c) => /UPDATE public\.consumable_file_lines/.test(c.q));

describe("consumable-files – enlazar linea con el catalogo", () => {
  beforeEach(() => { jest.clearAllMocks(); db.query.mockResolvedValue({ rows: [] }); });

  it("otro rol: 403 sin tocar la base", async () => {
    await expect(linkLineToCatalog({ lineId: 5, catalogId: 634, user: { id: 2, role: "jefe_comercial" } }))
      .rejects.toMatchObject({ status: 403 });
    expect(db.getClient).not.toHaveBeenCalled();
  });

  it("linea que vino del catalogo: 409 y rollback", async () => {
    mockClient({ line: { ...manualLine, catalog_consumable_id: 10 }, catalog });
    await expect(linkLineToCatalog({ lineId: 5, catalogId: 634, user: ops })).rejects.toMatchObject({ status: 409 });
    expect(updateCall()).toBeUndefined();
    expect(calls.some((c) => c.q === "ROLLBACK")).toBe(true);
  });

  it("version retirada: 400", async () => {
    mockClient({ line: manualLine, catalog: { ...catalog, retired: true } });
    await expect(linkLineToCatalog({ lineId: 5, catalogId: 634, user: ops })).rejects.toMatchObject({ status: 400 });
    expect(updateCall()).toBeUndefined();
  });

  it("linea manual: guarda el enlace y quien lo hizo, sin cambiar maximo ni unidades", async () => {
    mockClient({ line: manualLine, catalog });
    await linkLineToCatalog({ lineId: 5, catalogId: 634, user: ops }).catch(() => {}); // el detalle posterior no esta simulado
    const update = updateCall();
    expect(update.params[1]).toBe(634);
    expect(JSON.parse(update.params[2])).toMatchObject({ catalog_id: 634, code: "4419987001", by: 9, previous_catalog_id: null });
    expect(update.q).not.toMatch(/max_units|units_per_box|item_type/);
    expect(calls.some((c) => c.q === "COMMIT")).toBe(true);
  });

  it("corrige un enlace hecho por esta accion", async () => {
    mockClient({ line: { ...manualLine, catalog_consumable_id: 600, snapshot: { catalog_link: { catalog_id: 600 } } }, catalog });
    await linkLineToCatalog({ lineId: 5, catalogId: 634, user: ops }).catch(() => {});
    expect(JSON.parse(updateCall().params[2])).toMatchObject({ catalog_id: 634, previous_catalog_id: 600 });
  });
});
