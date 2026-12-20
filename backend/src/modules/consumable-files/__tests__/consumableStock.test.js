jest.mock("../../../config/db", () => ({ query: jest.fn() }));
const { allocateStock } = require("../consumableStock.service");

describe("allocateStock (estado de stock por pedido)", () => {
  test("reparte del pedido mas antiguo al mas nuevo", () => {
    const lines = [
      { order_id: "1", root: 10, per_box: 100, remaining: 100 },
      { order_id: "2", root: 10, per_box: 100, remaining: 100 },
      { order_id: "3", root: 10, per_box: 100, remaining: 100 },
    ];
    const r = allocateStock(lines, [{ root: 10, code: "K10", stock: 1.5, upp: null }]);
    expect([r.get("1"), r.get("2"), r.get("3")]).toEqual(["complete", "partial", "none"]);
  });

  test("usa la presentacion revisada y no cuenta sueltas -FAM sin equivalencia", () => {
    const lines = [{ order_id: "1", root: 5, per_box: 2, remaining: 3 }];
    expect(allocateStock(lines, [{ root: 5, code: "K5", stock: 1, upp: 2 }, { root: 5, code: "K5-FAM1", stock: 4, upp: null }]).get("1")).toBe("partial");
    expect(allocateStock(lines, [{ root: 5, code: "K5", stock: 1, upp: 2 }, { root: 5, code: "K5-FAM1", stock: 4, upp: 0.5 }]).get("1")).toBe("complete");
  });

  test("lineas sin enlace al catalogo: desconocido o parcial", () => {
    expect(allocateStock([{ order_id: "1", root: null, per_box: 1, remaining: 2 }], []).get("1")).toBe("unknown");
    const r = allocateStock([{ order_id: "1", root: 7, per_box: 1, remaining: 1 }, { order_id: "1", root: null, per_box: 1, remaining: 2 }],
      [{ root: 7, code: "K7", stock: 5, upp: null }]);
    expect(r.get("1")).toBe("partial");
  });

  test("lo ya egresado (pendiente 0) queda sin estado: no avisa", () => {
    expect(allocateStock([{ order_id: "1", root: 7, per_box: 1, remaining: 0 }], []).get("1")).toBeNull();
  });

  test("lo que falta por producto y pedido (para avisar a jefe_operaciones)", () => {
    const short = [];
    allocateStock([
      { order_id: "1", root: 7, per_box: 100, remaining: 150 },
      { order_id: "2", root: 7, per_box: 100, remaining: 100 },
      { order_id: "2", root: 8, per_box: 1, remaining: 3 },
    ], [{ root: 7, code: "K7", stock: 2, upp: null }, { root: 8, code: "K8", stock: 3, upp: null }], short);
    expect(short).toEqual([
      { order_id: "2", root: 7, missing: 50 },
    ]);
  });
});
