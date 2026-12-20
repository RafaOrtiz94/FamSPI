jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));

const { summarizeProducts, diffProducts, importWarnings } = require("../productInventory.service");

const row = (code, stock, name = code) => ({ product_code: code, product_name: name, product_stock: stock });

describe("product-inventory – summarizeProducts", () => {
  it("agrupa lotes por codigo sin sumar la existencia repetida", () => {
    const products = summarizeProducts([row("A", 10), row("A", 10), row("B", 3)]);
    expect(products.get("A")).toEqual({ code: "A", name: "A", stock: 10, lots: 2 });
    expect(products.get("B").lots).toBe(1);
  });
});

describe("product-inventory – diffProducts", () => {
  it("detecta nuevos, retirados y cambios de existencia", () => {
    const before = summarizeProducts([row("A", 10), row("B", 5), row("C", 1)]);
    const after = summarizeProducts([row("A", 10), row("B", 2), row("D", 7)]);
    const { added, removed, changed } = diffProducts(before, after);
    expect(added.map((p) => p.code)).toEqual(["D"]);
    expect(removed.map((p) => p.code)).toEqual(["C"]);
    expect(changed).toEqual([{ code: "B", name: "B", stock: 2, lots: 1, previous_stock: 5, delta: -3 }]);
  });

  it("sin carga previa todo es nuevo", () => {
    expect(diffProducts(new Map(), summarizeProducts([row("A", 1)])).added).toHaveLength(1);
  });
});

describe("product-inventory – importWarnings", () => {
  const many = (n, stock = 1) => Array.from({ length: n }, (_, i) => row(`P${i}`, stock));
  const run = (beforeRows, afterRows, bw = ["BG01"], aw = ["BG01"]) => {
    const before = summarizeProducts(beforeRows);
    const after = summarizeProducts(afterRows);
    return importWarnings({ before, after, diff: diffProducts(before, after), beforeWarehouses: new Set(bw), afterWarehouses: new Set(aw) }).map((w) => w.code);
  };
  it("primera carga sin advertencias", () => expect(run([], many(3))).toEqual([]));
  it("archivo identico al vigente", () => expect(run(many(10), many(10))).toEqual(["NO_CHANGES"]));
  it("muchos productos desaparecen", () => expect(run(many(20), many(10, 2))).toContain("MANY_REMOVED"));
  it("falta una bodega", () => expect(run(many(10), many(10, 2), ["BG01", "BG02"], ["BG01"])).toEqual(["MISSING_WAREHOUSE"]));
  it("carga normal sin advertencias", () => expect(run(many(10), many(10, 2))).toEqual([]));
});
