jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../notifications/notificationManager", () => ({ sendNotification: jest.fn() }));
jest.mock("../../product-inventory/productInventory.service", () => ({ getStockByCatalog: jest.fn() }));

const inventory = require("../../product-inventory/productInventory.service");
const flow = require("../consumableFlow.service");

describe("stripMoney", () => {
  it("quita precios y valores en cualquier nivel y deja has_price", () => {
    const body = {
      ok: true,
      data: {
        control: [{ item_name: "ALB2", unit_price: 85.75, dispatched_value: 343, max_units: 24 }],
        orders: [{ lines: [{ dispatched_value: 10, approved_units: 4 }], dispatches: [{ unit_price: null, sent_units: 4 }] }],
        swaps: [{ target_value: 368, given_value: 428.75, sources: [{ unit_price: 85.75, value: 428.75, units: 5 }] }],
      },
    };
    const out = flow.stripMoney(body);
    expect(out.data.control[0]).toEqual({ item_name: "ALB2", max_units: 24, has_price: true });
    expect(out.data.orders[0].lines[0]).toEqual({ approved_units: 4 });
    expect(out.data.orders[0].dispatches[0]).toEqual({ sent_units: 4, has_price: false });
    expect(out.data.swaps[0]).toEqual({ sources: [{ units: 5, has_price: true }] });
  });

  it("no toca campos value que no acompanan a un precio", () => {
    expect(flow.stripMoney({ value: 3, label: "x" })).toEqual({ value: 3, label: "x" });
  });
});

describe("canSeeMoney", () => {
  it("usa rol principal y roles extra, no el scope", () => {
    expect(flow.canSeeMoney({ role: "operaciones" })).toBe(true);
    expect(flow.canSeeMoney({ role: "jefe_financiero" })).toBe(true);
    expect(flow.canSeeMoney({ role: "comercial", scope: "comercial" })).toBe(false);
    expect(flow.canSeeMoney({ role: "financiero", extra_roles: ["backoffice_comercial"] })).toBe(true);
    expect(flow.canSeeMoney({ role: "jefe_comercial" })).toBe(false);
  });
});

describe("getStockStatus", () => {
  it("clasifica sin exponer cantidades", async () => {
    inventory.getStockByCatalog.mockResolvedValue({ 1: { stock: 10 }, 2: { stock: 1 } });
    const control = [
      { file_line_id: 11, catalog_consumable_id: 1, units_per_box: 1, pending_dispatch_units: 2, suggestion: { suggested_units: 2 } },
      { file_line_id: 12, catalog_consumable_id: 2, units_per_box: 1, pending_dispatch_units: 3, suggestion: null },
      { file_line_id: 13, catalog_consumable_id: 3, units_per_box: 1, pending_dispatch_units: 0 },
      { file_line_id: 14, catalog_consumable_id: null },
    ];
    expect(await flow.getStockStatus(control)).toEqual([
      { file_line_id: 11, level: "ok" },
      { file_line_id: 12, level: "low" },
      { file_line_id: 13, level: "none" },
      { file_line_id: 14, level: "unknown" },
    ]);
  });

  it("sin inventario cargado todo queda desconocido", async () => {
    inventory.getStockByCatalog.mockResolvedValue({});
    expect(await flow.getStockStatus([{ file_line_id: 1, catalog_consumable_id: 5 }])).toEqual([{ file_line_id: 1, level: "unknown" }]);
  });
});
