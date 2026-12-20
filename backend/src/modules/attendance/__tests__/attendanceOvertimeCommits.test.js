jest.mock("../../../config/db", () => ({ query: jest.fn() }));
jest.mock("../../../utils/documentHash", () => ({ HASH_ALGORITHM: "SHA-256", computeSha256HexFromBuffer: jest.fn(() => "hash") }));

const { __private } = require("../attendanceOvertimeJustification.service");

const commit = {
  hash: "33ed4f5abcdef",
  time: "2026-10-20T23:48:43-05:00",
  subject: "V2.0.1.1",
  changes: [
    { path: "backend/src/modules/crm-fam/crm.service.js", insertions: 400, deletions: 30 },
    { path: "spi_front/src/modules/crm-fam/pages/Crm.jsx", insertions: 200, deletions: 5 },
    { path: "backend/src/modules/business-case/offer.service.js", insertions: 350, deletions: 50 },
    { path: "backend/migrations/337_offer_types.sql", insertions: 40, deletions: 0 },
    { path: "backend/package-lock.json", insertions: 9000, deletions: 8000 },
    { path: "docs/guia.md", insertions: 500, deletions: 0 },
  ],
};

describe("describeCommits", () => {
  it("resume por modulo las lineas de codigo nuevas, sin terminos tecnicos", () => {
    const text = __private.describeCommits([commit]);
    expect(text).toContain("CRM Fam: 600 lineas de codigo nuevas");
    expect(text).toContain("Business Case: 350 lineas de codigo nuevas");
    expect(text).toContain("Base de datos: 40 lineas de codigo nuevas");
    expect(text).toContain("(incluye trabajo fuera de horario)");
    expect(text).not.toMatch(/commit|33ed4f5|package-lock|guia.md|.js/i);
  });

  it("no agrega comentarios sobre fechas, solo lo realizado", () => {
    const text = __private.describeCommits([{ ...commit, editStart: "2026-10-14T09:10:00-05:00", editEnd: "2026-10-14T21:40:00-05:00", distributed: true }]);
    expect(text).toContain("(incluye trabajo fuera de horario)");
    expect(text).not.toMatch(/commit|sin fecha|acumulad|horario de trabajo/i);
  });

  it("no muestra el trabajo sin fecha exacta en el dia", () => {
    expect(__private.describeCommits([{ ...commit, changes: [], undated: commit.changes, windowFrom: "2026-10-08T10:00:00-05:00" }])).toBe("");
  });

  it("no indica fuera de horario si el trabajo fue en jornada", () => {
    const text = __private.describeCommits([{ ...commit, time: "2026-10-20T11:00:00-05:00" }]);
    expect(text.startsWith("Actualizacion de modulos del sistema: CRM Fam")).toBe(true);
  });

  it("limita a 3 modulos y resume el resto", () => {
    const many = ["a", "b", "c", "d", "e", "f"].map((m, i) => ({ path: "backend/src/modules/" + m + "/x.js", insertions: 100 - i, deletions: 0 }));
    const text = __private.describeCommits([{ ...commit, changes: many }]);
    expect(text).toContain("otros 3 modulos: 288 lineas");
  });
});

describe("describeDevelopment", () => {
  const commits = {
    "2026-10-14": [{ time: "2026-10-14T10:00:00-05:00", changes: [{ path: "backend/src/modules/crm-fam/a.js", insertions: 400, deletions: 50 }], undated: [{ path: "backend/src/modules/business-case/b.js", insertions: 200, deletions: 10 }] }],
  };

  it("resume modulos, lineas y el tiempo medido", () => {
    const lines = __private.describeDevelopment(commits, { recordedSeconds: 7200, sessionCount: 3 });
    expect(lines[0]).toContain("2 modulos actualizados, 600 lineas de codigo nuevas");
    expect(lines[1]).toContain("2h 00m (2,00 h)");
    expect(lines).toHaveLength(2);
  });

  it("solo estima por volumen si se indica una productividad", () => {
    const lines = __private.describeDevelopment(commits, { recordedSeconds: 7200, locPerHour: 20 });
    expect(lines[2]).toContain("30h 00m (30,00 h)");
    expect(lines[2]).toContain("no una medicion");
  });

  it("no genera nada sin cambios", () => {
    expect(__private.describeDevelopment({}, {})).toBeNull();
  });
});
