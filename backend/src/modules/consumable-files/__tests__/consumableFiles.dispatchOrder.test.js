jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const db = require("../../../config/db");
const { dispatchOrder } = require("../consumableFiles.service");

const logistica = { id: 9, role: "jefe_logistica" };

// Pedido aprobado con 2 lineas de 10 unidades; la linea 2 ya tuvo 4 trasladadas a otro pedido.
const buildClient = () => {
  const inserts = [];
  const client = {
    release: jest.fn(),
    query: jest.fn(async (sql, params) => {
      const text = String(sql);
      if (text.includes("FROM public.consumable_orders")) return { rows: [{ id: 5, status: "approved", consumable_file_id: "f1" }] };
      if (text.includes("FROM public.consumable_order_lines")) {
        return {
          rows: [
            { id: 1, base_requested_units: 10, carryover_units: 0, extra_status: null, current_unit_price: "12.5000" },
            { id: 2, base_requested_units: 10, carryover_units: 0, extra_status: null, current_unit_price: null },
          ],
        };
      }
      if (text.includes("SUM(sent_units)")) return { rows: [{ consumable_order_line_id: 2, sent_units: 0, carried_units: 4 }] };
      if (text.includes("INSERT INTO public.consumable_dispatch_lines")) inserts.push(params);
      return { rows: [] };
    }),
  };
  db.getClient.mockResolvedValue(client);
  db.query.mockResolvedValue({ rows: [] });
  return { client, inserts };
};

const base = { orderId: 5, dispatchDate: "2026-11-05", egresoNumber: "EG-1", user: logistica };

describe("consumable-files – dispatchOrder", () => {
  test("exige numero de egreso y fecha", async () => {
    buildClient();
    await expect(dispatchOrder({ ...base, egresoNumber: " ", lines: [{ order_line_id: 1, sent_units: 1 }] }))
      .rejects.toMatchObject({ code: "DISPATCH_EGRESO_REQUIRED" });
    await expect(dispatchOrder({ ...base, dispatchDate: "", lines: [{ order_line_id: 1, sent_units: 1 }] }))
      .rejects.toMatchObject({ code: "DISPATCH_DATE_REQUIRED" });
  });

  test("solo jefe_logistica despacha", async () => {
    buildClient();
    await expect(dispatchOrder({ ...base, user: { id: 1, role: "gerencia" }, lines: [] }))
      .rejects.toMatchObject({ code: "FORBIDDEN_ORDER_DISPATCH" });
  });

  test("una linea ausente no se despacha y se guarda egreso/fecha", async () => {
    const { inserts } = buildClient();
    await dispatchOrder({ ...base, lines: [{ order_line_id: 1, sent_units: 3 }] }).catch(() => null);
    // params: [order, line, sent, pending, notes, user, date, egreso, batch, price congelado]
    expect(inserts.map((p) => ({ line: p[1], sent: p[2], pending: p[3], date: p[6], egreso: p[7], price: p[9] }))).toEqual([
      { line: 1, sent: 3, pending: 7, date: "2026-11-05", egreso: "EG-1", price: 12.5 },
      { line: 2, sent: 0, pending: 6, date: "2026-11-05", egreso: "EG-1", price: null },
    ]);
  });

  test("rechaza enviar mas de lo pendiente (descontando lo trasladado)", async () => {
    buildClient();
    await expect(dispatchOrder({ ...base, lines: [{ order_line_id: 2, sent_units: 7 }] }))
      .rejects.toMatchObject({ code: "DISPATCH_EXCEEDS_REMAINING" });
  });
});
