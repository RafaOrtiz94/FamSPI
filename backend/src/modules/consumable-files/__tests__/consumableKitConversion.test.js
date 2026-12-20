jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));
jest.mock("../../../utils/drive", () => ({ ensureFolder: jest.fn(), uploadBase64File: jest.fn() }));

const { _validateErpDispatch: validate } = require("../consumableFiles.service");

// Kit de 4 unidades (3121313122) y unidad suelta (3121313122-FAM) de la misma familia.
const presentations = (kitStock = 5, unitStock = 2) => ({
  query: jest.fn(async () => ({
    rows: [
      { code: "3121313122", kind: "kit", factor: 4, root_id: 305, stock: kitStock },
      { code: "3121313122-FAM", kind: "unit", factor: 1, root_id: 305, stock: unitStock },
    ],
  })),
});
const rows = (...parts) => new Map([[1, parts.map((part) => ({ sentUnits: 0, convertKits: 0, convertFrom: null, ...part }))]]);

describe("egreso con kit y unidad suelta", () => {
  test("unidades desde el codigo kit se rechazan cuando existe codigo de unidad", async () => {
    await expect(validate(presentations(), rows({ sentUnits: 3, erpProductCode: "3121313122", dispatchMode: "unit" })))
      .rejects.toMatchObject({ code: "DISPATCH_UNITS_FROM_KIT" });
  });

  test("unidades sueltas por encima de la existencia exigen conversion", async () => {
    await expect(validate(presentations(), rows({ sentUnits: 7, erpProductCode: "3121313122-FAM", dispatchMode: "unit" })))
      .rejects.toMatchObject({ code: "DISPATCH_OVER_ERP_STOCK" });
  });

  test("con la conversion declarada alcanza y queda marcada para registrarse", async () => {
    const map = rows({ sentUnits: 7, erpProductCode: "3121313122-FAM", dispatchMode: "unit", convertKits: 2, convertFrom: "3121313122" });
    await validate(presentations(), map);
    expect(map.get(1)[0].conversion.kit.code).toBe("3121313122");
  });

  test("no se pueden convertir mas kits de los que hay", async () => {
    await expect(validate(presentations(1, 2), rows({ sentUnits: 7, erpProductCode: "3121313122-FAM", dispatchMode: "unit", convertKits: 2, convertFrom: "3121313122" })))
      .rejects.toMatchObject({ code: "DISPATCH_OVER_ERP_STOCK" });
  });

  test("la conversion debe venir de un kit hacia el codigo de unidad", async () => {
    await expect(validate(presentations(), rows({ sentUnits: 4, erpProductCode: "3121313122", dispatchMode: "kit", packages: 1, convertKits: 1, convertFrom: "3121313122-FAM" })))
      .rejects.toMatchObject({ code: "DISPATCH_CONVERSION_INVALID" });
  });

  test("kits completos dentro de la existencia pasan", async () => {
    await expect(validate(presentations(), rows({ sentUnits: 8, erpProductCode: "3121313122", dispatchMode: "kit" }))).resolves.toBeUndefined();
  });
});
