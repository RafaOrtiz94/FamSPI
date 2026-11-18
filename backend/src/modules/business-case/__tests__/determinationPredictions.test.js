jest.mock("../../../config/db", () => {
  const query = jest.fn(async () => ({ rows: [] }));
  return { query, getClient: jest.fn(async () => ({ query, release: jest.fn() })) };
});
jest.mock("../consumableSimulation.service", () => ({ getForBusinessCase: jest.fn() }));
jest.mock("../consumableRuleValidations.service", () => ({ listForBusinessCase: jest.fn(), saveValidation: jest.fn() }));
jest.mock("../businessCase.service", () => ({ syncConsumptionQuantitiesFromSheet: jest.fn() }));
jest.mock("../businessCasePricingLab.service", () => ({ buildPreview: jest.fn() }));

const simulationService = require("../consumableSimulation.service");
const validations = require("../consumableRuleValidations.service");
const service = require("../determinationPredictions.service");
const db = require("../../../config/db");
const pricingLab = require("../businessCasePricingLab.service");
const withRules = (...products) => pricingLab.buildPreview.mockResolvedValue({
  equipment: [{ ruleEngine: { simulationModel: { components: products.map(([itemType, code]) => ({ itemType, code })) } } }],
});

// Casos de otros BC (publicos de 12 meses, sin volumen): la mediana de pares da la cantidad.
const peers = (itemType, itemId, values, extra = {}) => values.map((planned, index) => ({
  id: `o-${itemType}-${itemId}-${index}`, private: false, months: 12, volume: 0, equipment_id: 16, item_type: itemType, item_id: itemId, planned, ...extra,
}));

const DEFAULT_PLANNED = [
  { equipment_id: 16, item_type: "reactivo", item_id: "1", planned: 100 },
  { equipment_id: 16, item_type: "calibrador", item_id: "010", planned: 20 },
  { equipment_id: 16, item_type: "control", item_id: "20", planned: 8 },
  { equipment_id: 16, item_type: "material", item_id: "30", planned: 3 },
];
const DEFAULT_CASES = [...peers("calibrador", "10", [12, 12, 12]), ...peers("control", "20", [5, 5]), ...peers("material", "30", [3])];

const mockDb = ({
  privateBc = false, months = 12, volume = 0, cases = DEFAULT_CASES, history = [], ownHistory = [], dispatched = [],
  planned = DEFAULT_PLANNED, deliveries = null, gate = null,
} = {}) => db.query.mockImplementation(async (sql) => {
  const text = String(sql);
  if (text.includes("determinations_gate")) return { rows: gate ? [{ gate }] : [] };
  if (text.includes("WITH others")) return { rows: cases };
  if (text.includes("FROM bc_delivery_history h")) return { rows: history };
  if (text.includes("FROM bc_delivery_history WHERE")) return { rows: ownHistory };
  if (text.includes("consumable_dispatch_lines")) return { rows: dispatched };
  if (text.includes("FROM equipment_purchase_requests r WHERE")) return { rows: [{ private: privateBc, volume }] };
  if (text.includes("FROM bc_requirements")) return { rows: [{ projected_deadline_months: months }] };
  if (text.includes("bc_deliveries")) return { rows: deliveries ? [deliveries] : [] };
  if (text.includes("FROM bc_consumption_items WHERE business_case_id")) return { rows: planned };
  return { rows: [] };
});

describe("prediccion del motor en Determinaciones", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Sin modelo de reglas por defecto: se decide por participacion.
    pricingLab.buildPreview.mockResolvedValue({ equipment: [{ ruleEngine: {} }] });
    mockDb();
    validations.listForBusinessCase.mockResolvedValue([
      { origin: "expert", equipment_id: 16, item_type: "control", supplier_code: "20", validated_qty: 8, predicted_qty: 5, notes: "Corren 3 niveles", validated_by: "js@fam.com" },
    ]);
    validations.saveValidation.mockImplementation(async (id, input) => input);
  });

  test("no simula: la lectura no llama a la simulacion Monte Carlo", async () => {
    await service.getPredictions("bc");
    expect(simulationService.getForBusinessCase).not.toHaveBeenCalled();
  });

  test("no predice reactivos: solo calibradores, controles y materiales del Sheet, con lo ya validado", async () => {
    const result = await service.getPredictions("bc");
    expect(result.items.map((item) => `${item.itemType}:${item.predicted}`)).toEqual(["calibrador:12", "control:5", "material:3"]);
    expect(result.items[1].validation).toMatchObject({ quantity: 8, changed: true, reason: "Corren 3 niveles" });
    expect(result.items[0].validation).toBeNull();
    expect(result.items[0]).toMatchObject({ basis: "learned_sheets", equipmentId: 16 });
  });

  test("validar sin cambio guarda la prediccion; cambiar exige motivo", async () => {
    await service.validatePredictions("bc", [{ equipmentId: 16, itemType: "calibrador", supplierCode: "010" }], { email: "js@fam.com" });
    expect(validations.saveValidation).toHaveBeenCalledWith("bc", expect.objectContaining({
      itemType: "calibrador", validatedQty: 12, predictedQty: 12, notes: null,
    }), { email: "js@fam.com" }, expect.anything());

    await expect(service.validatePredictions("bc", [{ equipmentId: 16, itemType: "material", supplierCode: "30", quantity: 6, reason: "" }]))
      .rejects.toMatchObject({ status: 400 });
    await service.validatePredictions("bc", [{ equipmentId: 16, itemType: "material", supplierCode: "30", quantity: 6, reason: "Dos equipos de respaldo" }]);
    expect(validations.saveValidation).toHaveBeenLastCalledWith("bc", expect.objectContaining({
      validatedQty: 6, predictedQty: 3, notes: "Dos equipos de respaldo",
    }), {}, expect.anything());
  });

  test("no acepta reactivos ni productos fuera del Sheet, ni cantidades negativas", async () => {
    await expect(service.validatePredictions("bc", [{ equipmentId: 16, itemType: "reactivo", supplierCode: "1" }])).rejects.toMatchObject({ status: 400 });
    await expect(service.validatePredictions("bc", [{ equipmentId: 16, itemType: "control", supplierCode: "99" }])).rejects.toMatchObject({ status: 400 });
    await expect(service.validatePredictions("bc", [{ equipmentId: 16, itemType: "control", supplierCode: "20", quantity: -1, reason: "error" }])).rejects.toMatchObject({ status: 400 });
    expect(validations.saveValidation).not.toHaveBeenCalled();
  });

  describe("PRODUCTO A ENTREGAR del Sheet distinto de la prediccion", () => {
    test("la diferencia se informa con tolerancia ±10 % / ±1 y nunca exige justificacion", async () => {
      const { items } = await service.getPredictions("bc");
      const byType = Object.fromEntries(items.map((item) => [item.itemType, item]));
      expect(byType.calibrador).toMatchObject({ sheetPlanned: 20, sheetDifference: 8, sheetDeviation: "out_of_tolerance", needsJustification: false });
      expect(byType.control).toMatchObject({ sheetPlanned: 8, sheetDeviation: "out_of_tolerance", needsJustification: false });
      expect(byType.material).toMatchObject({ sheetPlanned: 3, sheetDifference: 0, sheetDeviation: "within_tolerance" });
    });

    test("justificar: un motivo y un dato que reproduzcan la cantidad del Sheet", async () => {
      const decision = { equipmentId: 16, itemType: "calibrador", supplierCode: "010", quantity: 20 };
      await expect(service.validatePredictions("bc", [{ ...decision, justification: {} }])).rejects.toThrow(/Elija el motivo/);
      // 1 por mes × 12 meses = 12, el Sheet dice 20: no cuadra.
      await expect(service.validatePredictions("bc", [{ ...decision, justification: { reason: "monthly_consumption", value: 1 } }]))
        .rejects.toThrow(/da 12 y PRODUCTO A ENTREGAR dice 20/);
      await service.validatePredictions("bc", [{ ...decision, justification: { reason: "monthly_consumption", value: 1.65 } }]);
      expect(validations.saveValidation).toHaveBeenLastCalledWith("bc", expect.objectContaining({
        validatedQty: 20, notes: "El laboratorio consume esa cantidad: consume 1.65 por mes → 20",
      }), {}, expect.anything());
      const insert = db.query.mock.calls.find(([sql]) => String(sql).includes("INSERT INTO bc_knowledge_matrix"));
      expect(insert[1]).toEqual(expect.arrayContaining(["bc", 16, "calibrador", "10", "monthly_consumption", 1.65, 20, 12, true]));
    });

    test("la decision comercial pide una nota y no se reutiliza", async () => {
      const decision = { equipmentId: 16, itemType: "calibrador", supplierCode: "010", quantity: 20 };
      await expect(service.validatePredictions("bc", [{ ...decision, justification: { reason: "commercial", note: "corto" } }])).rejects.toThrow(/minimo 10|mínimo 10/);
      await service.validatePredictions("bc", [{ ...decision, justification: { reason: "commercial", note: "Cortesia pactada con el cliente" } }]);
      const insert = db.query.mock.calls.filter(([sql]) => String(sql).includes("INSERT INTO bc_knowledge_matrix")).pop();
      expect(insert[1]).toEqual(expect.arrayContaining(["commercial", false]));
    });

    test("Sheet en 0 significa que no se entrega: se predice pero no hay diferencia", async () => {
      mockDb({ planned: [{ equipment_id: 16, item_type: "material", item_id: "30", planned: 0 }] });
      const { items } = await service.getPredictions("bc");
      expect(items[0]).toMatchObject({ predicted: 3, sheetPlanned: 0, sheetDifference: 0, sheetDeviation: "none" });
    });

    test("sin casos en otros procesos ni en el equipo: sin prediccion, hay que indicar la cantidad", async () => {
      mockDb({ cases: [], planned: [{ equipment_id: 16, item_type: "calibrador", item_id: "10", planned: 30 }] });
      const { items } = await service.getPredictions("bc");
      expect(items[0]).toMatchObject({ predicted: null, sheetPlanned: 30, sheetDifference: 30, sheetDeviation: "no_prediction", basis: "no_prediction" });
      await expect(service.validatePredictions("bc", [{ equipmentId: 16, itemType: "calibrador", supplierCode: "10" }])).rejects.toThrow(/indique la cantidad/);
    });

    test("si la prediccion cambio desde que el jefe la vio, rechaza con 409", async () => {
      await expect(service.validatePredictions("bc", [{ equipmentId: 16, itemType: "calibrador", supplierCode: " 010 ", predicted: 4 }]))
        .rejects.toMatchObject({ status: 409 });
      await service.validatePredictions("bc", [{ equipmentId: 16, itemType: "calibrador", supplierCode: " 010 ", predicted: 12, quantity: 20, justification: { reason: "commercial", note: "Cortesia pactada con el cliente" } }]);
      expect(validations.saveValidation).toHaveBeenCalled();
    });

    test("un fallo a mitad del lote hace ROLLBACK", async () => {
      validations.saveValidation.mockRejectedValueOnce(new Error("boom"));
      await expect(service.validatePredictions("bc", [{ equipmentId: 16, itemType: "calibrador", supplierCode: "010" }])).rejects.toThrow("boom");
      expect(db.query.mock.calls.map(([sql]) => sql)).toEqual(expect.arrayContaining(["BEGIN", "ROLLBACK"]));
    });
  });

  describe("fuentes de la prediccion", () => {
    test("entregas × ROUNDUP(consumo / entregas); sin entregas, el consumo", () => {
      expect(service.toDeliver(5, 4)).toBe(8);
      expect(service.toDeliver(8, 4)).toBe(8);
      expect(service.toDeliver(0.5, 4)).toBe(4);
      expect(service.toDeliver(5, 1)).toBe(5);
      expect(service.toDeliver(0, 4)).toBe(0);
    });

    test("con entregas parciales se compara con el Sheet lo que se entrega", async () => {
      mockDb({ deliveries: { delivery_type: "partial_time", partial_deliveries: 4 } });
      const { items, partialDeliveries } = await service.getPredictions("bc");
      expect(partialDeliveries).toBe(4);
      // Consumo 5 en 4 entregas: 2 por entrega = 8.
      expect(items.find((item) => item.itemType === "control")).toMatchObject({ expectedConsumption: 5, predicted: 8 });
    });

    test("el historial del propio cliente manda, llevado al horizonte del Sheet", async () => {
      // 6 cajas en 18 meses, proceso publico de 12 meses: 4.
      mockDb({ ownHistory: [{ item_type: "calibrador", supplier_code: "10", delivered_boxes: 6, period_months: 18 }] });
      const { items } = await service.getPredictions("bc");
      expect(items[0]).toMatchObject({ itemType: "calibrador", predicted: 4, basis: "client_history" });
    });

    test("el historial real de otro cliente reemplaza a lo planificado en su Sheet", async () => {
      mockDb({
        cases: peers("calibrador", "10", [40], { id: "otro" }),
        history: [{ id: "otro", private: false, months: 12, volume: 0, item_type: "calibrador", supplier_code: "10", boxes: 9, period: 18 }],
        planned: [{ equipment_id: 16, item_type: "calibrador", item_id: "10", planned: 6 }],
      });
      const { items } = await service.getPredictions("bc");
      // 9 cajas en 18 meses × 12 = 6 (no 40 del Sheet de ese cliente).
      expect(items[0]).toMatchObject({ predicted: 6, basis: "learned_sheets", sheetDeviation: "within_tolerance" });
    });

    test("compra privada: lo aprendido se lleva al año del Sheet", async () => {
      mockDb({
        privateBc: true, months: 60,
        cases: [4, 5, 6].map((planned, index) => ({ id: `o${index}`, private: true, months: 60, volume: 0, equipment_id: 16, item_type: "control", item_id: "0020", planned })),
        planned: [{ equipment_id: 16, item_type: "control", item_id: "20", planned: 9 }],
      });
      const result = await service.getPredictions("bc");
      expect(result).toMatchObject({ purchase: "private", horizonMonths: 12 });
      expect(result.items[0]).toMatchObject({ learnedQuantity: 5, predicted: 5, basis: "learned_sheets", sheetDeviation: "out_of_tolerance" });
      expect(result.items[0].basisDetail).toMatch(/Aprendido de 3 Sheet/);
    });

    test("producto de ningun Sheet: lo predicen los expedientes con consumo real", async () => {
      mockDb({
        months: 6, cases: [],
        dispatched: [{ id: "f1", months: 4, item_type: "material", supplier_code: "0030", presentations: 8 }],
        planned: [{ equipment_id: 16, item_type: "material", item_id: "30", planned: 12 }],
      });
      const { items } = await service.getPredictions("bc");
      // 8 presentaciones en 4 meses = 2 por mes × 6 meses del proceso publico = 12.
      expect(items[0]).toMatchObject({ predicted: 12, basis: "learned_sheets", sheetDeviation: "within_tolerance" });
    });

    test("codigo que casi ningun proceso entrega (< 20 %): se predice 0 y no se llena", async () => {
      // 1 de 6 procesos lo entrega (17 %): no se entrega.
      mockDb({ cases: peers("control", "99", [0, 0, 0, 0, 0, 3]), planned: [{ equipment_id: 16, item_type: "control", item_id: "99", planned: 0 }] });
      const { items } = await service.getPredictions("bc");
      expect(items[0]).toMatchObject({ predicted: 0, basis: "rarely_delivered", sheetDeviation: "none" });
      expect(items[0].basisDetail).toMatch(/Solo 17 %/);

      // 1 de 4 (25 %): se predice con lo aprendido de los que si lo entregan.
      mockDb({ cases: peers("control", "99", [0, 0, 0, 3]), planned: [{ equipment_id: 16, item_type: "control", item_id: "99", planned: 0 }] });
      expect((await service.getPredictions("bc")).items[0]).toMatchObject({ predicted: 3, basis: "learned_sheets" });
    });

    test("con modelo de reglas solo se predice lo que las reglas piden; el resto 0", async () => {
      withRules(["calibrador", "0010"], ["consumible", "30"]);
      const { items } = await service.getPredictions("bc");
      expect(items.map((item) => `${item.itemType}:${item.predicted}:${item.basis}`))
        .toEqual(["calibrador:12:learned_sheets", "control:0:not_required", "material:3:learned_sheets"]);
    });

    test("si las reglas fallan se decide por participacion, sin romper la lectura", async () => {
      pricingLab.buildPreview.mockRejectedValue(new Error("sin ficha"));
      const { items } = await service.getPredictions("bc");
      expect(items.find((item) => item.itemType === "control")).toMatchObject({ predicted: 5, basis: "learned_sheets" });
    });

    test("el historial del propio cliente manda aunque otros casi no lo entreguen", async () => {
      mockDb({
        cases: peers("control", "99", [0, 0, 0, 0, 0, 3]),
        ownHistory: [{ item_type: "control", supplier_code: "99", delivered_boxes: 2, period_months: 12 }],
        planned: [{ equipment_id: 16, item_type: "control", item_id: "99", planned: 2 }],
      });
      expect((await service.getPredictions("bc")).items[0]).toMatchObject({ predicted: 2, basis: "client_history" });
    });
  });

  describe("confianza y llenado del Sheet", () => {
    test("confiable solo si es aprendido, cantidad <= 3 y estimaciones parecidas", () => {
      const learned = (byRate, byPeers) => ({ basis: "learned_sheets", learned: { byRate, byPeers } });
      expect(service.confidenceOf({ ...learned(2, 3), predicted: 3 }).level).toBe("high");
      expect(service.confidenceOf({ ...learned(2, 3), predicted: 4 }).level).toBe("review");
      expect(service.confidenceOf({ ...learned(1, 4), predicted: 2 }).level).toBe("review");
      expect(service.confidenceOf({ basis: "rarely_delivered", predicted: 0 }).level).toBe("high");
      expect(service.confidenceOf({ basis: "not_required", predicted: 0 }).level).toBe("high");
      expect(service.confidenceOf({ basis: "no_prediction", predicted: null }).level).toBe("review");
      // 4 entregas parciales llevan 2 a 4: la confianza mira la cantidad antes del redondeo.
      expect(service.confidenceOf({ ...learned(2, 2), learnedQuantity: 2, predicted: 4 }).level).toBe("high");
    });

    test("llena el Sheet con la prediccion por equipo y codigo (consumible = material)", async () => {
      const businessCaseService = require("../businessCase.service");
      businessCaseService.syncConsumptionQuantitiesFromSheet.mockResolvedValue({ plannedFill: { written: 2, filled: 1, formulas: 0 } });
      mockDb({
        gate: { phase: "technical_review", section_locks: {} },
        planned: [...DEFAULT_PLANNED.slice(0, 3), { equipment_id: 16, item_type: "consumible", item_id: "30", planned: 0 }],
      });
      const result = await service.fillSheetWithPredictions("bc");
      const { plannedFill, itemTypes } = businessCaseService.syncConsumptionQuantitiesFromSheet.mock.calls[0][1];
      expect(itemTypes).toEqual(expect.arrayContaining(["calibrador", "control", "material", "consumible"]));
      expect(plannedFill({ equipment_id: 16, item_type: "control", item_id: "0020" })).toBe(5);
      expect(plannedFill({ equipment_id: 16, item_type: "consumible", item_id: "30" })).toBe(3);
      expect(plannedFill({ equipment_id: 99, item_type: "control", item_id: "20" })).toBeNull();
      expect(result).toMatchObject({ written: 2, filled: 1 });
    });

    test("fuera de revision tecnica no escribe, y no toca subsecciones bloqueadas", async () => {
      const businessCaseService = require("../businessCase.service");
      businessCaseService.syncConsumptionQuantitiesFromSheet.mockClear();
      mockDb({ gate: { phase: "locked" } });
      await expect(service.fillSheetWithPredictions("bc")).rejects.toMatchObject({ status: 409 });
      expect(businessCaseService.syncConsumptionQuantitiesFromSheet).not.toHaveBeenCalled();

      businessCaseService.syncConsumptionQuantitiesFromSheet.mockResolvedValue({ plannedFill: { written: 0 } });
      mockDb({ gate: { phase: "technical_review", section_locks: { controles: true } } });
      await service.fillSheetWithPredictions("bc");
      const { plannedFill } = businessCaseService.syncConsumptionQuantitiesFromSheet.mock.calls[0][1];
      expect(plannedFill({ equipment_id: 16, item_type: "control", item_id: "20" })).toBeNull();
      expect(plannedFill({ equipment_id: 16, item_type: "material", item_id: "30" })).toBe(3);
    });
  });
});
