jest.mock("../../../utils/drive", () => ({ ensureFolder: jest.fn(), uploadBase64File: jest.fn() }));
jest.mock("../fst02Template.service", () => {
  const actual = jest.requireActual("../fst02Template.service");
  return { ...actual, renderFst02FromTemplate: jest.fn() };
});
jest.mock("../../../config/google", () => ({ docs: {}, drive: {} }));

const { PDFDocument } = require("pdf-lib");
const { normalizeInput, validate, renderFallbackPdf } = require("../desinfeccion.service");
const { CHECK_KEYS } = require("../fst02Template.service");

// PNG 1x1 válido
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const bigSignature = Buffer.concat(Array(40).fill(Buffer.from(PNG, "base64"))).toString("base64");

const complete = (overrides = {}) => ({
  fecha: "2026-11-24",
  equipo: "cobas c 111",
  serie: "S-1",
  responsable: "Técnico",
  cargo_responsable: "Ingeniero",
  empresa: "Fam Project",
  checks: Object.fromEntries(CHECK_KEYS.map((k) => [k, true])),
  firma: `data:image/png;base64,${bigSignature}`,
  evidencias: [{ name: "f.png", type: "image/png", data: `data:image/png;base64,${PNG}`, description: "Limpieza" }],
  ...overrides,
});

describe("F.ST-02 desinfección", () => {
  test("un registro completo pasa la validación", () => {
    expect(validate(normalizeInput(complete()))).toEqual([]);
  });

  test("sin firma no se puede completar", () => {
    expect(validate(normalizeInput(complete({ firma: null })))).toContain("la firma del responsable");
  });

  test("cada paso necesita al menos una columna marcada (paso 1 no se confunde con 10-12)", () => {
    const checks = Object.fromEntries(CHECK_KEYS.map((k) => [k, true]));
    checks.paso_1_electricas = false;
    const errors = validate(normalizeInput(complete({ checks })));
    expect(errors.join(" ")).toMatch(/pasos 1\b/);
  });

  test("basta una columna por paso", () => {
    const checks = { paso_10: true };
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12].forEach((s) => { checks[CHECK_KEYS.find((k) => k.startsWith(`paso_${s}_`))] = true; });
    expect(validate(normalizeInput(complete({ checks })))).toEqual([]);
  });

  test("el PDF de respaldo incluye la firma y el anexo de fotos", async () => {
    const pdf = await renderFallbackPdf(normalizeInput(complete()));
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(2);
  });

  test("las etiquetas de casillas siguen la plantilla V05", () => {
    expect(CHECK_KEYS).toHaveLength(25);
    expect(CHECK_KEYS).toContain("paso_10");
    expect(CHECK_KEYS).toContain("paso_8_electricas");
  });
});
