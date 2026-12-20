const { buildFst07Visit, fst07DocumentArgs, getSiteInspectionState } = require("../siteInspectionRules.service");

const firstInput = {
  result: "non_compliant",
  checklist: { area_min_space: "NO" },
  observations: "Falta toma dedicada",
  recommendations: "Instalar toma",
  additionalRequirements: ["UPS", " "],
  responsibleName: "Ing. Uno",
  clientSignerName: "Cliente Uno",
  followUpDate: "2026-12-05",
  normalizeChecklist: (value) => value,
};

describe("F.ST-07 · inspección y re-inspección", () => {
  test("primera inspección: guarda puntos 1-7 y la fecha propuesta de re-inspección", () => {
    const visit = buildFst07Visit({ state: {}, ...firstInput });
    expect(visit.isReinspection).toBe(false);
    expect(visit.reinspection).toBeNull();
    expect(visit.first).toMatchObject({
      checklist: { area_min_space: "NO" },
      additional_requirements: ["UPS"],
      responsible_name: "Ing. Uno",
      client_signer_name: "Cliente Uno",
      initial_follow_up_date: "2026-12-05",
    });
  });

  test("re-inspección sin el F.ST-07 no conforme firmado: se bloquea", () => {
    const state = getSiteInspectionState({ result: "non_compliant", follow_up_date: "2026-12-05" });
    expect(() => buildFst07Visit({ state, result: "compliant", responsibleName: "Ing. Dos", clientSignerName: "Cliente Dos" }))
      .toThrow(/firmado/);
  });

  test("re-inspección: conserva la primera inspección y solo llena el punto 8", () => {
    const first = buildFst07Visit({ state: {}, ...firstInput });
    const state = getSiteInspectionState({
      result: "non_compliant",
      follow_up_date: "2026-12-05",
      client_signed_report_file_id: "signed-1",
      ...first.first,
      checklist: { area_min_space: "NO" },
    });
    const visit = buildFst07Visit({
      state,
      result: "compliant",
      checklist: { area_min_space: "SI" }, // se ignora
      observations: "otra", // se ignora
      responsibleName: "Ing. Dos",
      clientSignerName: "Cliente Dos",
    });
    expect(visit.isReinspection).toBe(true);
    expect(visit.first.observations).toBe("Falta toma dedicada");
    expect(visit.first.client_signer_name).toBe("Cliente Uno");

    const args = fst07DocumentArgs(visit, { clientName: "Lab", equipmentName: "cobas", scheduledDate: "2026-11-28", result: "compliant" });
    expect(args).toMatchObject({
      scheduledDate: "2026-11-28",
      responsibleName: "Ing. Uno",
      clientSignerName: "Cliente Uno",
      followUpDate: "2026-12-05",
      additionalRequirements: ["UPS"],
      reinspection: { date: "2026-12-05", responsibleName: "Ing. Dos", clientSignerName: "Cliente Dos", compliant: true },
    });
  });
});
