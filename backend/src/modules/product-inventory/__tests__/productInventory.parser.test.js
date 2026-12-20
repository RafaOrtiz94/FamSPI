const fs = require("fs");
const path = require("path");
const { parseInventoryCsv } = require("../productInventory.parser");

// Fixture sintetico (sin datos reales) con la misma estructura del reporte del ERP:
// cabecera repetida, nombres y secciones con comas, cabecera doble, totales al final, latin1.
const sample = fs.readFileSync(path.join(__dirname, "fixtures", "inventario_erp_sintetico.csv"));
// Archivo real opcional, fuera del repo: si existe localmente se valida completo.
const fullCsv = path.join(__dirname, "../../../../../spi_front/control de consumibles/INVENTARIO CSV.csv");

describe("product-inventory parser (CSV del ERP)", () => {
  const { rows, errors } = parseInventoryCsv(sample);
  const byCode = (code) => rows.filter((r) => r.product_code === code);

  it("parsea todas las filas sin errores", () => {
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(13);
  });

  it("decodifica latin1 y mapea campos y fechas", () => {
    expect(rows[0]).toEqual({
      class_code: "CLSA",
      group_name: "INSUMOS Y MATERIALES",
      product_code: "TEST-0001",
      product_name: "LANCETAS PRUEBA X 100",
      warehouse: "BG1",
      sanitary_registration: "0000-DME-0001",
      product_stock: 50,
      lot_stock: 50,
      unit: "UND",
      section: null,
      manufactured_at: "2030-04-09",
      expires_at: "2030-04-09",
      stand: "PR3",
      lot: "LOTE0001",
    });
  });

  it("conserva nombres con comas sin comillas", () => {
    const [row] = byCode("TEST-0003");
    expect(row.product_name).toBe("REACTIVO PRUEBA GEN.3, 250T, ANALIZADOR X,MODELO Y");
    expect(row.product_stock).toBe(15);
  });

  it("acepta seccion con comas", () => {
    const [row] = byCode("TEST-0004");
    expect(row.section).toBe("A-I, PL1");
    expect(row.stand).toBe("P2CF");
    expect(row.lot).toBe("LOTE0004");
  });

  it("usa la ultima cabecera cuando la fila trae dos", () => {
    const [row] = byCode("TEST-0010");
    expect(row.group_name).toBe("INMUNOLOGIA");
    expect(row.product_name).toBe("LIMPIADOR PRUEBA");
  });

  it("lee existencias con separador de miles", () => {
    const [row] = byCode("TEST-0011");
    expect(row.product_stock).toBe(1234);
    expect(row.lot_stock).toBe(1234);
  });

  it("ignora los totales del reporte en la ultima fila", () => {
    const last = rows[rows.length - 1];
    expect(last.product_code).toBe("TEST-0013");
    expect(last.product_stock).toBe(0);
    expect(last.stand).toBe("PR3");
    expect(last.lot).toBeNull();
  });

  it("existencia del producto = suma de sus lotes", () => {
    const lots = byCode("TEST-0005");
    expect(lots).toHaveLength(5);
    expect(lots.reduce((sum, r) => sum + r.lot_stock, 0)).toBe(lots[0].product_stock);
  });

  it("reporta lineas no reconocidas", () => {
    expect(parseInventoryCsv("basura,sin,formato\n").errors).toHaveLength(1);
  });

  (fs.existsSync(fullCsv) ? it : it.skip)("archivo real local: sin errores", () => {
    const full = parseInventoryCsv(fs.readFileSync(fullCsv));
    expect(full.errors).toEqual([]);
    expect(full.rows.length).toBeGreaterThan(0);
  });
});
