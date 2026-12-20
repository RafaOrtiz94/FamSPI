jest.mock("../../../config/google", () => ({ docs: {}, drive: {} }));
jest.mock("../../../utils/drive", () => ({ exportPdfBuffer: jest.fn() }));

const { scoreGrades, questionnaireText, buildEdits } = require("../fst08Template.service");

const questions = [{ id: "1", text: "¿Cuántas pruebas por hora?" }, { id: "2", text: "Soluciones externas" }];

describe("F.ST-08 · evaluación de los asistentes", () => {
  test("calificación: Correcta 1, Parcial 0,5, Incorrecta 0; aprueba con 80 %", () => {
    expect(scoreGrades(questions, { 1: "correct" }).ok).toBe(false);
    expect(scoreGrades(questions, { 1: "correct", 2: "correct" })).toMatchObject({ ok: true, percent: 100, passed: true });
    expect(scoreGrades(questions, { 1: "correct", 2: "partial" })).toMatchObject({ points: 1.5, percent: 75, passed: false });
    expect(scoreGrades(questions, { 1: "correct", 2: "bueno" }).ok).toBe(false);
  });

  test("cuestionario: sin calificar queda pendiente; calificado lleva nota por pregunta y final", () => {
    const answers = { 1: "300", 2: "Agua" };
    const pending = questionnaireText({ level: "basico", questions, answers });
    expect(pending).toContain("1.- ¿Cuántas pruebas por hora?\nRespuesta: 300");
    expect(pending).toContain("pendiente de revisión");
    const grading = { ...scoreGrades(questions, { 1: "correct", 2: "incorrect" }), comments: "Repasar" };
    const graded = questionnaireText({ level: "avanzado", questions, answers, grading });
    expect(graded).toContain("Calificación: Incorrecta");
    expect(graded).toContain("Calificación final: 50 % (1/2) · NO APROBADO");
    expect(graded).toContain("Nivel de la evaluación: Avanzado");
  });

  test("llena el encabezado (6 filas) y reemplaza el párrafo «1.- »", () => {
    const cell = (i) => ({ content: [{ startIndex: i, paragraph: { elements: [{ startIndex: i, textRun: { content: "\n" } }] } }] });
    const header = { tableRows: Array.from({ length: 6 }, (_, r) => ({ tableCells: [cell(100 + r * 10), cell(105 + r * 10)] })) };
    const first = { paragraph: { elements: [{ startIndex: 500, textRun: { content: "1.- \n" } }] } };
    const edits = buildEdits({ header, first }, {
      clientName: "Lab", participantName: "Ana", equipmentName: "c311", serial: "S1", responsibleName: "Ing", dateLabel: "26/11/2026",
      level: "basico", questions, answers: { 1: "a", 2: "b" },
    });
    expect(edits).toContainEqual({ start: 115, end: 115, text: "Ana" });
    expect(edits).toContainEqual({ start: 155, end: 155, text: "26/11/2026" });
    expect(edits.find((e) => e.start === 500)).toMatchObject({ end: 504 });
  });
});
