jest.mock("../../../config/db", () => ({ query: jest.fn() }));
const db = require("../../../config/db");
const { computeDifferences, getAccess } = require("../productInventoryCount.service");

describe("toma física: diferencias", () => {
  beforeEach(() => db.query.mockReset());

  it("separa cuadrados, diferencias de cantidad, de lote y sin contar", async () => {
    db.query
      .mockResolvedValueOnce({ rows: [
        { product_code: "A", product_name: "Prod A", lot: "L1", qty: "10" },
        { product_code: "B", product_name: "Prod B", lot: "L1", qty: "5" },
        { product_code: "B", product_name: "Prod B", lot: "L2", qty: "5" },
        { product_code: "C", product_name: "Prod C", lot: "X", qty: "3" },
        { product_code: "D", product_name: "Prod D", lot: "Z", qty: "4" },
      ] })
      .mockResolvedValueOnce({ rows: [
        { product_code: "A", product_name: "Prod A", lot: "L1", qty: "10", coordinates: "R1", locations: "ambiente" },
        { product_code: "B", product_name: "Prod B", lot: "L1", qty: "7", coordinates: null, locations: "cuarto_frio" },
        { product_code: "B", product_name: "Prod B", lot: "L3", qty: "3", coordinates: null, locations: "cuarto_frio" },
        { product_code: "C", product_name: "Prod C", lot: "X", qty: "2", coordinates: null, locations: "ambiente" },
      ] });
    const d = await computeDifferences(1);
    expect(d.squared.map((r) => r.code)).toEqual(["A"]);
    // B: total 10 = 10 pero lotes no cuadran -> no está cuadrado, sin diferencia de cantidad
    expect(d.quantity.map((r) => [r.code, r.difference])).toEqual([["C", -1]]);
    expect(d.lots.map((r) => [r.code, r.lot, r.difference])).toEqual([["B", "L1", 2], ["B", "L2", -5], ["B", "L3", 3], ["C", "X", -1]]);
    expect(d.summary).toEqual({ counted: 3, squared: 1, with_differences: 2, uncounted: 1 });
    expect(d.squared[0].locations).toBe("Ambiente");
  });

  it("marca producto fuera de sistema y posible error de tipeo en el lote", async () => {
    db.query
      .mockResolvedValueOnce({ rows: [{ product_code: "A", product_name: "Prod A", lot: "AB1234", qty: "5" }] })
      .mockResolvedValueOnce({ rows: [
        { product_code: "A", product_name: "Prod A", lot: "AB1243", qty: "5", coordinates: null, locations: "ambiente" },
        { product_code: "NUEVO", product_name: "SOBRANTE", lot: "", qty: "2", coordinates: null, locations: "ambiente" },
      ] });
    const d = await computeDifferences(1);
    expect(d.lots.find((r) => r.lot === "AB1243").note).toBe("¿Error de tipeo? Parecido a AB1234");
    expect(d.lots.find((r) => r.lot === "AB1234").note).toBe("");
    expect(d.quantity.find((r) => r.code === "NUEVO")).toMatchObject({ system: 0, counted: 2, note: "Producto no está en sistema" });
  });

  it("acceso por rol: jefes revisan, operaciones solo cuenta, financiero fuera", () => {
    expect(getAccess({ role: "admin" })).toEqual({ can_count: true, can_review: true });
    expect(getAccess({ role: "jefe_logistica" })).toEqual({ can_count: true, can_review: true });
    expect(getAccess({ role: "operaciones" })).toEqual({ can_count: true, can_review: false });
    expect(getAccess({ role: "financiero" })).toEqual({ can_count: false, can_review: false });
    expect(db.query).not.toHaveBeenCalled();
  });
});
