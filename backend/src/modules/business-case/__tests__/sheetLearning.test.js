const { learnFromSheets, sheetHorizon } = require("../sheetLearning");

const sheetCase = (planned, extra = {}) => ({ itemType: "control", code: "20", planned, private: true, months: 60, volume: 0, source: "sheet", ...extra });

describe("aprendizaje desde los Sheets de otros BC", () => {
  test("horizonte del Sheet: privada anual, publica el proceso", () => {
    expect(sheetHorizon({ private: true, months: 60 })).toBe(12);
    expect(sheetHorizon({ private: false, months: 15 })).toBe(15);
    expect(sheetHorizon({ private: false, months: null })).toBe(12);
  });

  test("sin el mismo producto en otros procesos no hay aprendizaje", () => {
    expect(learnFromSheets([sheetCase(4, { code: "99" })], { itemType: "control", code: "20", private: true, months: 60, volume: 0 })).toBeNull();
  });

  test("mediana de pares del mismo tipo de compra, llevada al horizonte del BC", () => {
    const cases = [sheetCase(2), sheetCase(4), sheetCase(9), sheetCase(100, { private: false, months: 12 })];
    // Privada: mediana anual de privados = 4.
    expect(learnFromSheets(cases, { itemType: "control", code: "20", private: true, months: 60, volume: 0 }).quantity).toBe(4);
    // Publica de 6 meses: 100 por año → 50.
    expect(learnFromSheets(cases, { itemType: "control", code: "20", private: false, months: 6, volume: 0 }).quantity).toBe(50);
  });

  test("la tasa por determinacion escala con el laboratorio, acotada a [mitad, doble] de los pares", () => {
    const cases = [sheetCase(4, { volume: 10000 }), sheetCase(4, { volume: 10000 })];
    // Tasa 4/10000 × 25000 = 10, pares 4 → tope 8.
    expect(learnFromSheets(cases, { itemType: "control", code: "20", private: true, months: 60, volume: 25000 }).quantity).toBe(8);
    // Laboratorio de 15000: tasa da 6, dentro del rango.
    expect(learnFromSheets(cases, { itemType: "control", code: "20", private: true, months: 60, volume: 15000 }).quantity).toBe(6);
  });

  test("solo expedientes y BC privado: sin pares del mismo tipo ni tasa, no inventa", () => {
    const dispatched = [sheetCase(24, { private: false, months: 12, source: "dispatch" })];
    expect(learnFromSheets(dispatched, { itemType: "control", code: "20", private: true, months: 60, volume: 5000 })).toBeNull();
    const learned = learnFromSheets(dispatched, { itemType: "control", code: "20", private: false, months: 6, volume: 0 });
    expect(learned).toMatchObject({ quantity: 12 });
    expect(learned.detail).toMatch(/1 expediente\(s\) con consumo real/);
  });
});
