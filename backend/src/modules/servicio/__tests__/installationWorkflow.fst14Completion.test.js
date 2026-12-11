jest.mock("../../../config/logger", () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn() }));
jest.mock("../../../utils/drive", () => ({
  copyTemplate: jest.fn(),
  replaceTags: jest.fn(),
  exportPdfBuffer: jest.fn(),
  deleteFile: jest.fn(),
  uploadBase64File: jest.fn(),
}));
jest.mock("../../../utils/docsInlineImages", () => ({ publishFile: jest.fn(), insertImagesAtTags: jest.fn() }));

const {
  buildInstallationCompletionPatch,
  normalizeInstallationWorkflowState,
} = require("../installationWorkflow.service");
const { buildFst14Replacements } = require("../fst14Pdf.service");

describe("F.ST-14 installation completion", () => {
  const phaseOne = {
    visual_reception: {
      status: "completed",
      result: "pass",
      report_file_id: "phase-one-file",
      report_link: "https://drive.test/phase-one",
      checklist: {
        guide_vs_proforma: "OK",
        packaging_integrity: "OK",
        tilt_indicator: "OK",
        handling_indicator: "OK",
        serial_match: "OK",
        accessories_match: "OK",
      },
    },
  };

  it("normaliza una fase 2 pendiente sin perder el reporte de fase 1", () => {
    const normalized = normalizeInstallationWorkflowState(phaseOne);

    expect(normalized.visual_reception.report_file_id).toBe("phase-one-file");
    expect(normalized.visual_reception.installation_completion).toMatchObject({
      status: "pending",
      final_report_file_id: null,
    });
  });

  it("completa la fase 2 y conserva la evidencia historica de fase 1", () => {
    const completed = buildInstallationCompletionPatch({
      workflow: phaseOne,
      payload: {
        actions_performed: "Instalacion y pruebas funcionales",
        reception_photo_link: "https://drive.test/reception",
        equipment_condition_photo_link: "https://drive.test/condition",
        installed_equipment_photo_link: "https://drive.test/installed",
        conclusions: "Equipo operativo",
      },
      user: { id: 22, email: "tecnico@fam.test" },
      report: {
        file_id: "final-file",
        link: "https://drive.test/final",
        generated_at: "2026-11-24T15:00:00.000Z",
      },
    });

    expect(completed.visual_reception.report_file_id).toBe("phase-one-file");
    expect(completed.visual_reception.installation_completion).toMatchObject({
      status: "completed",
      completed_by: 22,
      final_report_file_id: "final-file",
      conclusions: "Equipo operativo",
    });
  });

  it("deja vacias las etiquetas de fase 2 en preinstalacion y usa enlaces en el informe final", () => {
    const phaseOneTags = buildFst14Replacements({
      checklist: { packaging_integrity: "OK", tilt_indicator: "OK", handling_indicator: "OK" },
    });
    expect(phaseOneTags["<<Imagen_RecepcionEquipos>>"]).toBe("");
    expect(phaseOneTags["<<NombreTecnico>>"]).toBe("");

    const finalTags = buildFst14Replacements({
      responsibleName: "Tecnico Demo",
      installationCompletion: {
        status: "completed",
        completed_at: "2026-11-24T15:00:00.000Z",
        actions_performed: "Instalacion final",
        reception_photo_link: "https://drive.test/reception",
        equipment_condition_photo_link: "https://drive.test/condition",
        installed_equipment_photo_link: "https://drive.test/installed",
      },
    });
    expect(finalTags["<<Imagen_RecepcionEquipos>>"]).toBe("https://drive.test/reception");
    expect(finalTags["<<Imagen_RecepcionEquipos>>"]).not.toBe("X");
    expect(finalTags["<<NombreTecnico>>"]).toBe("Tecnico Demo");
  });
});
