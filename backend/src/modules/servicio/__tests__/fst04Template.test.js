jest.mock("../../../config/logger", () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn() }));
jest.mock("../../../config/google", () => ({ docs: {}, drive: {} }));
jest.mock("../../../utils/drive", () => ({ copyTemplate: jest.fn(), exportPdfBuffer: jest.fn(), ensureFolder: jest.fn(), uploadBase64File: jest.fn() }));
jest.mock("../../../utils/docsInlineImages", () => ({ publishImage: jest.fn(), walkParagraphs: jest.requireActual("../../../utils/docsInlineImages").walkParagraphs }));
jest.mock("../trainingWorkflow.service", () => ({ registerFst04TrainingDocument: jest.fn() }));

const { buildFst04Replacements, findFamprojectSignatureCell } = require("../fst04Template.service");
const { validateTrainingData } = require("../entrenamiento.service");

const base = { ORDNumero: "ORD-2026-015", ORDCliente: "Hospital", ORDEquipo: "cobas", Fecha_Inicio: "2026-12-15", Fecha_final: "2026-12-17", Dias: 3, Horas: 4, Num_P: 5, Firma_af_image: "x".repeat(200) };

describe("F.ST-04 V04", () => {
  test("llena las 12 etiquetas sin duplicar el prefijo ORD-", () => {
    const tags = buildFst04Replacements({ ...base, ORDSerie: "S1", ORDResponsable: "Resp", Obs_1: "Uno", Obs_3: "Tres", NombreCliente: "Dra. Ana" });
    expect(Object.keys(tags)).toHaveLength(12);
    expect(tags["<<NumeroOrden>>"]).toBe("2026-015");
    expect(tags["<<FechaInicioEntrenamiento>>"]).toBe("15/12/2026");
    expect(tags["<<Observaciones>>"]).toBe("Uno\nTres");
    expect(tags["<<NombreCliente>>"]).toBe("Dra. Ana");
  });

  test("ubica la celda de firma encima de 'Firma Famproject'", () => {
    const cell = (text, start) => ({ content: [{ startIndex: start, paragraph: { elements: [{ startIndex: start, textRun: { content: `${text}\n` } }] } }] });
    const document = { body: { content: [{ table: { tableRows: [
      { tableCells: [cell("", 500), cell("Nombre: X", 510)] },
      { tableCells: [cell("Firma Famproject", 520), cell("Firma Cliente", 540)] },
    ] } }] } };
    expect(findFamprojectSignatureCell(document)).toBe(500);
  });

  test("valida fechas, duración y firma de Famproject", () => {
    expect(validateTrainingData(base)).toBeNull();
    expect(validateTrainingData({ ...base, Firma_af_image: "" })).toMatch(/firma de Famproject/);
    expect(validateTrainingData({ ...base, Fecha_final: "2026-12-01" })).toMatch(/posterior/);
    expect(validateTrainingData({ ...base, Num_P: 0 })).toMatch(/profesional/);
  });
});
