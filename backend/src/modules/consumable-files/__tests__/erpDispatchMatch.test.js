jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
const { evaluateMatch, normalizeDispatch } = require("../erpDispatches.service");

const doc = (over = {}) => ({ status: "VG", transaction_code: "046", client_ruc: "1760000000001", doc_date: "2026-12-11T15:00:00Z", observation: "", ...over });
const line = (root, units, code = `C${root}`) => ({ root_id: root, base_units: units, product_code: code });
const order = (id, lines, over = {}) => ({ id, number: id, status: "approved", approved_at: "2026-12-10T10:00:00Z", lines, ...over });
const file = (id, orders, process_code = null) => ({ id, name: `F${id}`, process_code, orders });

describe("evaluateMatch (cotejo egreso Silver vs pedido)", () => {
  test("un solo pedido que cubre todo: auto_ready", () => {
    const r = evaluateMatch(doc(), [line(1, 3), line(2, 2)], [file("f1", [order(9, [{ root_id: 1, remaining: 3 }, { root_id: 2, remaining: 5 }])])]);
    expect(r.status).toBe("auto_ready");
    expect(r.order_id).toBe(9);
  });

  test("excedente o producto fuera del pedido: por revisar con la razon", () => {
    const r = evaluateMatch(doc(), [line(1, 4), line(3, 1)], [file("f1", [order(9, [{ root_id: 1, remaining: 3 }])])]);
    expect(r.status).toBe("pending_review");
    expect(r.reasons.join(" ")).toMatch(/Excedente/);
    expect(r.reasons.join(" ")).toMatch(/C3 no esta en el pedido/);
  });

  test("dos pedidos posibles: desempata el codigo del proceso en la observacion", () => {
    const files = [
      file("f1", [order(1, [{ root_id: 1, remaining: 5 }])], "SIE-HGJMVI-2025-0047"),
      file("f2", [order(2, [{ root_id: 1, remaining: 5 }])], "SIE-HGP-2025-0042"),
    ];
    const r = evaluateMatch(doc({ observation: "Tercera entrega Código de proceso: SIEHGJMVI-2025-0047" }), [line(1, 2)], files);
    expect(r.status).toBe("auto_ready");
    expect(r.order_id).toBe(1);
    const amb = evaluateMatch(doc({ observation: "sin codigo" }), [line(1, 2)], files);
    expect(amb.status).toBe("pending_review");
    expect(amb.reasons[0]).toMatch(/Varios pedidos/);
  });

  test("producto que no esta en ningun expediente del cliente: se deja fuera y el vinculo es a mano (caso SA 16083)", () => {
    const f = { ...file("f1", [order(12, [{ root_id: 1, remaining: 1 }])]), roots: [1, 2] };
    const r = evaluateMatch(doc(), [line(1, 0.5, "A-FAM1"), line(1, 0.5, "A-FAM2"), line(8, 1, "5170478001")], [f]);
    expect(r.status).toBe("pending_review");
    expect(r.order_id).toBe(12);
    expect(r.candidates[0].complete).toBe(true);
    expect(r.reasons.join(" ")).toMatch(/5170478001 no esta en ningun expediente del cliente/);
    // Si el producto si esta en el expediente (otra linea), sigue siendo "no esta en el pedido".
    const inFile = evaluateMatch(doc(), [line(1, 1), line(2, 1)], [f]);
    expect(inFile.candidates[0].complete).toBe(false);
    expect(inFile.reasons.join(" ")).toMatch(/C2 no esta en el pedido/);
  });

  test("codigo sin catalogo, anulado, transformacion y RUC sin expediente nunca son automaticos", () => {
    expect(evaluateMatch(doc(), [{ root_id: null, base_units: null, product_code: "X1" }], [file("f1", [order(9, [{ root_id: 1, remaining: 3 }])])]).status).toBe("pending_review");
    expect(evaluateMatch(doc({ status: "AN" }), [line(1, 1)], []).status).toBe("annulled");
    expect(evaluateMatch(doc({ transaction_code: "002" }), [line(1, 1)], []).status).toBe("transformation");
    expect(evaluateMatch(doc(), [line(1, 1)], []).status).toBe("no_match");
  });

  test("pedido aprobado despues del egreso no es candidato", () => {
    const r = evaluateMatch(doc({ doc_date: "2026-12-10T08:00:00Z" }), [line(1, 1)], [file("f1", [order(9, [{ root_id: 1, remaining: 3 }])])]);
    expect(r.status).toBe("pending_review");
  });
});

describe("normalizeDispatch", () => {
  test("una fila por lote, ignora entradas y arma la clave", () => {
    const d = normalizeDispatch({ company: "FAMP", office: "001", doc_type: "SA", number: "16060", date: "2026-12-10T20:00:00Z",
      lines: [
        { dtmv_id: 1, product_code: "A", quantity: 3, direction: "S", lots: [{ lot: "L1", quantity: 2 }, { lot: "L2", quantity: 1 }] },
        { dtmv_id: 2, product_code: "A-FAM", quantity: 10, direction: "E" },
      ] });
    expect(d.source_key).toBe("FAMP|001|SA|16060");
    expect(d.lines.map((l) => [l.lot, l.quantity])).toEqual([["L1", 2], ["L2", 1]]);
  });
});

describe("evaluateMatch: aprobacion tardia y reparto entre pedidos", () => {
  test("pedido aprobado despues del egreso (<= 3 dias): candidato, nunca automatico", () => {
    const r = evaluateMatch(doc(), [line(1, 1)], [file("f1", [order(10, [{ root_id: 1, remaining: 1 }], { approved_at: "2026-12-12T18:00:00Z" })])]);
    expect(r.status).toBe("pending_review");
    expect(r.order_id).toBe(10);
    expect(r.reasons.join(" ")).toMatch(/#10 se aprobo despues del egreso/);
    expect(r.candidates[0].approved_after).toBe(true);
  });

  test("pedido aprobado mas de 3 dias despues: motivo claro", () => {
    const r = evaluateMatch(doc(), [line(1, 1)], [file("f1", [order(10, [{ root_id: 1, remaining: 1 }], { approved_at: "2026-12-20T18:00:00Z" })])]);
    expect(r.status).toBe("pending_review");
    expect(r.reasons[0]).toMatch(/#10 se aprobaron mas de 3 dias despues/);
  });

  test("caso SA 16030: un egreso cubre parte del #9 y todo el #10 -> propone repartir", () => {
    const files = [file("f1", [
      order(9, [{ root_id: 455, remaining: 1 }, { root_id: 490, remaining: 1 }], { approved_at: "2026-12-11T22:52:00Z" }),
      order(10, [{ root_id: 535, remaining: 1 }], { approved_at: "2026-12-12T18:04:00Z" }),
    ])];
    const r = evaluateMatch(doc(), [line(535, 0.5), line(535, 0.5), line(455, 0.5), line(455, 0.5)], files);
    expect(r.status).toBe("pending_review");
    const split = r.candidates.find((c) => c.split);
    expect(split.order_ids).toEqual([9, 10]);
    expect(r.reasons.join(" ")).toMatch(/se reparte entre #9, #10/);
    expect(r.reasons.join(" ")).toMatch(/aprobaron despues del egreso/);
  });

  test("sin cobertura completa entre pedidos: no propone reparto", () => {
    const files = [file("f1", [order(9, [{ root_id: 1, remaining: 1 }]), order(10, [{ root_id: 2, remaining: 1 }])])];
    const r = evaluateMatch(doc(), [line(1, 1), line(2, 1), line(3, 1)], files);
    expect(r.candidates.some((c) => c.split)).toBe(false);
  });
});
