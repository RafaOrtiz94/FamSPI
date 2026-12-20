jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const { buildControlLines } = require("../consumableFiles.service");

describe("consumable-files – buildControlLines", () => {
  const sections = [{
    label: "Hematologia",
    lines: [
      { id: 1, item_name: "A", item_type: "reactivo", max_units: 10, base_consumed_units: 5, available_units: 5, unit_price: 2.5 },
      { id: 2, item_name: "B", item_type: "reactivo", max_units: 10, base_consumed_units: 8, available_units: 2 },
      { id: 3, item_name: "C", item_type: "control", max_units: 4, base_consumed_units: 4, available_units: 0 },
    ],
  }];
  const orders = [
    {
      status: "partially_dispatched",
      lines: [
        { consumable_file_line_id: 1, dispatched_units: 3, remaining_dispatch_units: 2, dispatched_value: 7.5, unpriced_dispatched_units: 0 },
        { consumable_file_line_id: 3, extra_status: "approved", approved_extra_units: 2, dispatched_units: 6, remaining_dispatch_units: 0 },
      ],
    },
    // Un pedido cancelado no cuenta.
    { status: "cancelled", lines: [{ consumable_file_line_id: 1, dispatched_units: 99, remaining_dispatch_units: 99 }] },
  ];

  test("calcula pedido, enviado, pendiente y estado por item", () => {
    const rows = buildControlLines(sections, orders);
    expect(rows.map((r) => [r.item_name, r.ordered_units, r.dispatched_units, r.pending_dispatch_units, r.usage_pct, r.status])).toEqual([
      ["A", 5, 3, 2, 50, "ok"],
      ["B", 8, 0, 0, 80, "alerta"],
      ["C", 6, 6, 0, 150, "agotado"],
    ]);
    expect(rows.map((r) => [r.item_name, r.dispatched_value, r.price_status])).toEqual([
      ["A", 7.5, "con_precio"],
      ["B", 0, "sin_precio"],
      ["C", 0, "sin_precio"],
    ]);
  });

  test("omite sugeridos en 0 que nunca se pidieron", () => {
    const rows = buildControlLines(
      [{ label: "Quimica", lines: [{ id: 9, item_name: "Z", max_units: 0, base_consumed_units: 0, available_units: 0 }, ...sections[0].lines] }],
      orders,
    );
    expect(rows.map((r) => r.item_name)).toEqual(["A", "B", "C"]);
  });

  test("varios pedidos en el mismo mes: el sugerido trabaja por mes y descuenta lo ya pedido este mes", () => {
    const line = { id: 7, item_name: "TSH", item_type: "reactivo", max_units: 1200, base_consumed_units: 0, available_units: 1200 };
    const order = (period, units) => ({ period, status: "dispatched", lines: [{ consumable_file_line_id: 7, requested_new_units: units, dispatched_units: units, remaining_dispatch_units: 0 }] });
    // Octubre: 2 pedidos de 50 (100 en el mes); noviembre: 1 de 100. Diciembre (mes en curso): ya se pidieron 30.
    const orders = [order("2026-10", 50), order("2026-10", 50), order("2026-11", 100), order("2026-12", 30)];
    const [row] = buildControlLines([{ label: "Inmuno", lines: [line] }], orders, { period: "2026-12" });
    expect(row.suggestion).toMatchObject({ basis: "historico", monthly_reference: 100, suggested_units: 70 });
  });
});
