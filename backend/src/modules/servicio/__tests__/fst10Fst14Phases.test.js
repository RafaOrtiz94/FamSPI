jest.mock("../../../config/logger", () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }));
jest.mock("../../../config/google", () => ({ docs: { documents: { get: jest.fn(), batchUpdate: jest.fn() } }, drive: { files: { delete: jest.fn() } } }));
jest.mock("../../../utils/drive", () => ({
  copyTemplate: jest.fn(),
  replaceTags: jest.fn(),
  insertDocsTableRows: jest.fn(),
  exportPdfBuffer: jest.fn(),
  deleteFile: jest.fn(),
  uploadBase64File: jest.fn(),
  ensureFolder: jest.fn(),
  isLocalStagingDrive: () => false,
}));
jest.mock("../../../utils/docsInlineImages", () => ({ publishFile: jest.fn(), insertImagesAtTags: jest.fn() }));

const { docs, drive } = require("../../../config/google");
const driveUtils = require("../../../utils/drive");
const { renderFst10Draft } = require("../fst10Document.service");
const { buildFst14Replacements } = require("../fst14Pdf.service");
const { computeInstallationClosureGate } = require("../installationWorkflow.service");

// Documento con la tabla del F.ST-10: encabezado + fila de etiquetas + 6 filas vacías.
const cell = (text, start) => ({ content: [{ startIndex: start, paragraph: { elements: [{ startIndex: start, textRun: { content: `${text}\n` } }] } }] });
const row = (texts, start) => ({ tableCells: texts.map((t, i) => cell(t, start + i * 10)) });
const fst10Doc = () => ({
  body: {
    content: [
      { paragraph: { elements: [] } },
      {
        startIndex: 100,
        table: {
          tableRows: [
            row(["Código", "Equipo", "Cantidad", "Serie"], 100),
            row(["<<Codigo>>", "<<Equipo>>", "<<Cantidad>>", "<<Serie>>"], 200),
            ...[0, 1, 2, 3, 4, 5].map((i) => row(["", "", "", ""], 300 + i * 100)),
          ],
        },
      },
    ],
  },
});
const items = (n) => Array.from({ length: n }, (_, i) => ({ sku: `C-${i + 1}`, name: `Equipo ${i + 1}`, quantity: 1, serial: `S-${i + 1}` }));

describe("F.ST-10 borrador", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    driveUtils.copyTemplate.mockResolvedValue({ id: "doc-1", webViewLink: "https://docs/doc-1" });
    docs.documents.get.mockResolvedValue({ data: fst10Doc() });
  });

  test("llena el primer equipo con etiquetas, los siguientes en filas vacías y agrega filas si sobran", async () => {
    const out = await renderFst10Draft({ actaNumber: "2026-SPI-0001", folderId: "f", client: { name: "Cliente" }, items: items(9) });
    expect(driveUtils.replaceTags.mock.calls[0][1]).toMatchObject({ "<<Codigo>>": "C-1", "<<Equipo>>": "Equipo 1", "<<Serie>>": "S-1" });
    const inserted = docs.documents.batchUpdate.mock.calls[0][0].requestBody.requests.map((r) => r.insertText.text);
    ["Equipo 2", "Equipo 7", "S-7"].forEach((t) => expect(inserted).toContain(t));
    expect(inserted).not.toContain("Equipo 8");
    const overflow = driveUtils.insertDocsTableRows.mock.calls[0][2];
    expect(overflow.map((i) => i.name)).toEqual(["Equipo 8", "Equipo 9"]);
    expect(out).toEqual({ fileId: "doc-1", link: "https://docs/doc-1" });
  });

  test("no agrega filas ni concatena equipos en una celda cuando caben", async () => {
    await renderFst10Draft({ actaNumber: "A", folderId: "f", items: items(3) });
    expect(driveUtils.insertDocsTableRows).not.toHaveBeenCalled();
    expect(driveUtils.replaceTags.mock.calls[0][1]["<<Equipo>>"]).toBe("Equipo 1");
  });

  test("el borrador queda editable: nunca se borra", async () => {
    await renderFst10Draft({ actaNumber: "A", folderId: "f", items: items(2) });
    expect(drive.files.delete).not.toHaveBeenCalled();
    expect(driveUtils.deleteFile).not.toHaveBeenCalled();
    expect(driveUtils.exportPdfBuffer).not.toHaveBeenCalled();
  });
});

describe("F.ST-14 fases", () => {
  const completedWorkflow = (finalFileId) => ({
    dispatch_request: { required_date: "2026-12-01", items: [{ name: "Equipo" }] },
    logistics_validation: { status: "validated" },
    visual_reception: { status: "completed", result: "pass", installation_completion: { status: "pending" } },
    delivery_act: { final_file_id: finalFileId },
    verification_decision: { applies: false, justification: "nuevo" },
  });

  test("sin F.ST-10 final el cierre queda bloqueado por FST10_FINAL_REQUIRED", () => {
    const gate = computeInstallationClosureGate({ workflow: completedWorkflow(null), requiresSiteInspection: false });
    expect(gate.blocked_reasons).toContain("FST10_FINAL_REQUIRED");
  });

  test("con F.ST-10 final solo falta completar la fase 2", () => {
    const gate = computeInstallationClosureGate({ workflow: completedWorkflow("fst10-final"), requiresSiteInspection: false });
    expect(gate.blocked_reasons).not.toContain("FST10_FINAL_REQUIRED");
    expect(gate.blocked_reasons).toContain("FST14_INSTALLATION_COMPLETION_PENDING");
  });

  test("solo usa X en las ocho casillas permitidas", () => {
    const tags = buildFst14Replacements({
      checklist: { packaging_integrity: "OK", tilt_indicator: "ISSUE", handling_indicator: "OK" },
      installationCompletion: { status: "completed", actions_performed: "X instalado", conclusions: "ok" },
    });
    const allowed = ["<<EsNuevo>>", "<<EsCU>>", "<<Indicador_Cumple>>", "<<Indicador_NoCumple>>", "<<Indicador_NoAplica>>",
      "<<Embalaje_Cumple>>", "<<Embalaje_NoCumple>>", "<<Embalaje_NoAplica>>"];
    const withX = Object.entries(tags).filter(([, v]) => v === "X").map(([k]) => k);
    withX.forEach((tag) => expect(allowed).toContain(tag));
    expect(withX).toEqual(expect.arrayContaining(["<<EsNuevo>>", "<<Indicador_NoCumple>>", "<<Embalaje_Cumple>>"]));
  });

  test("las fotos subidas conservan su etiqueta para insertarse como imagen", () => {
    const tags = buildFst14Replacements({
      installationCompletion: {
        status: "completed",
        reception_photo_file_id: "foto-1",
        reception_photo_link: "https://drive/foto-1",
        installed_equipment_photo_link: "https://drive/enlace",
      },
    });
    expect(tags).not.toHaveProperty("<<Imagen_RecepcionEquipos>>");
    expect(tags["<<Imagen_EquiposInstalados>>"]).toBe("https://drive/enlace");
    expect(tags["<<Imagen_EquipoCondiciones>>"]).toBe("");
  });
});
