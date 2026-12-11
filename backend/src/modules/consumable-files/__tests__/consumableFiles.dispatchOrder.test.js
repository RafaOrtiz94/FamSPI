jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));
jest.mock("../../../utils/drive", () => ({
  ensureFolder: jest.fn(async (name) => ({ id: `folder-${name}` })),
  uploadBase64File: jest.fn(async () => ({ id: "drive-pdf-1", webViewLink: "https://drive.example/egreso.pdf" })),
}));

const db = require("../../../config/db");
const { dispatchOrder, shipDispatch, returnDispatch } = require("../consumableFiles.service");

// Flujo 2026-11-25: backoffice_comercial registra egreso + factura; jefe_logistica despacha.
const backoffice = { id: 9, role: "backoffice_comercial" };
let inventoryUploadedAt = "2026-11-06T10:00:00Z";
let pendingShipment = false;

// Pedido aprobado con 2 lineas de 10 unidades; la linea 2 ya tuvo 4 trasladadas a otro pedido.
const buildClient = () => {
  const inserts = [];
  const client = {
    release: jest.fn(),
    query: jest.fn(async (sql, params) => {
      const text = String(sql);
      if (text.includes("product_inventory_imports i ON i.is_current")) {
        return { rows: [{ import_id: 3, uploaded_at: inventoryUploadedAt, required_after: "2026-11-05T08:00:00Z" }] };
      }
      if (text.includes("consumable_dispatch_shipments WHERE consumable_order_id")) return { rows: pendingShipment ? [{ n: 1 }] : [] };
      if (text.includes("FROM public.consumable_orders")) return { rows: [{ id: 5, status: "approved", consumable_file_id: "f1" }] };
      if (text.includes("FROM public.consumable_files")) return { rows: [{ id: "f1", process_name: "Proceso", metadata: {} }] };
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

const base = {
  orderId: 5, invoiceDate: "2026-11-05", invoiceNumber: "001-002-45", egresoNumber: "EG-1", user: backoffice,
  egresoPdfBase64: "JVBERi0xLjQK", egresoPdfName: "egreso.pdf", egresoPdfMimeType: "application/pdf",
};
const oneLine = [{ order_line_id: 1, sent_units: 1 }];

describe("consumable-files – dispatchOrder (egreso)", () => {
  beforeEach(() => { inventoryUploadedAt = "2026-11-06T10:00:00Z"; pendingShipment = false; });

  test("exige numero y fecha de egreso; la factura es opcional", async () => {
    buildClient();
    await expect(dispatchOrder({ ...base, egresoNumber: " ", lines: oneLine })).rejects.toMatchObject({ code: "DISPATCH_EGRESO_REQUIRED" });
    await expect(dispatchOrder({ ...base, invoiceDate: "", lines: oneLine })).rejects.toMatchObject({ code: "EGRESO_DATE_REQUIRED" });
    await expect(dispatchOrder({ ...base, invoiceNumber: "x", lines: oneLine })).rejects.toMatchObject({ code: "EGRESO_INVOICE_INVALID" });
  });

  test("el PDF es opcional (2026-12-10), pero si se adjunta debe ser un PDF valido", async () => {
    buildClient();
    await expect(dispatchOrder({ ...base, egresoPdfBase64: null, lines: oneLine }).catch((e) => e.code)).resolves.not.toBe("EGRESO_PDF_REQUIRED");
    await expect(dispatchOrder({ ...base, egresoPdfName: "egreso.png", egresoPdfMimeType: "image/png", lines: oneLine })).rejects.toMatchObject({ code: "EGRESO_PDF_INVALID" });
  });

  test("sin factura registra el egreso y no crea la factura (queda Por facturar)", async () => {
    const { client, inserts } = buildClient();
    await dispatchOrder({ ...base, invoiceNumber: "", invoiceDate: null, egresoDate: "2026-11-05", lines: oneLine }).catch(() => null);
    expect(inserts.length).toBe(2);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes("INSERT INTO public.consumable_dispatch_shipments"))).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes("INSERT INTO public.consumable_dispatch_invoices"))).toBe(false);
  });

  test("solo backoffice_comercial registra egresos (logistica ya no)", async () => {
    buildClient();
    await expect(dispatchOrder({ ...base, user: { id: 1, role: "jefe_logistica" }, lines: [] }))
      .rejects.toMatchObject({ code: "FORBIDDEN_ORDER_EGRESO" });
  });

  test("sin inventario cargado despues del pedido o del ultimo egreso no hay egreso", async () => {
    buildClient();
    inventoryUploadedAt = "2026-11-04T10:00:00Z";
    await expect(dispatchOrder({ ...base, lines: oneLine })).rejects.toMatchObject({ code: "EGRESO_INVENTORY_OUTDATED" });
  });

  test("un egreso pendiente no bloquea otro egreso parcial del mismo pedido", async () => {
    const { client } = buildClient();
    pendingShipment = true;
    await dispatchOrder({ ...base, lines: oneLine }).catch(() => null);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes("INSERT INTO public.consumable_dispatch_shipments"))).toBe(true);
  });

  test("una linea ausente no sale y se guarda egreso/fecha de factura", async () => {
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

  test("despachar o devolver es solo de jefe_logistica; devolver exige motivo", async () => {
    const logistica = { id: 2, role: "jefe_logistica" };
    await expect(shipDispatch({ batchId: "x", shipDate: "2026-11-06", user: backoffice })).rejects.toMatchObject({ code: "FORBIDDEN_ORDER_DISPATCH" });
    await expect(returnDispatch({ batchId: "x", reason: "falta producto", user: backoffice })).rejects.toMatchObject({ code: "FORBIDDEN_ORDER_DISPATCH" });
    await expect(returnDispatch({ batchId: "x", reason: "no", user: logistica })).rejects.toMatchObject({ code: "RETURN_REASON_REQUIRED" });
    await expect(shipDispatch({ batchId: "x", shipDate: "", user: logistica })).rejects.toMatchObject({ code: "DISPATCH_DATE_REQUIRED" });
  });
});
