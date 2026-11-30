jest.mock("../../../config/google", () => ({ docs: {}, drive: {} }));
jest.mock("../../../utils/drive", () => ({ copyTemplate: jest.fn(), exportPdfBuffer: jest.fn() }));

const { QUESTION_KEYS, QUESTION_ROWS, scoreSurvey, buildEdits } = require("../fst06Template.service");

const cell = (startIndex, text = "\n") => ({ content: [{ startIndex, paragraph: { elements: [{ startIndex, textRun: { content: text } }] } }] });
const row = (base, cols) => ({ tableCells: Array.from({ length: cols }, (_, c) => cell(base + c * 10)) });

describe("F.ST-06 · encuesta de satisfacción", () => {
  test("13 preguntas en las filas de la plantilla (las de título se saltan)", () => {
    expect(QUESTION_KEYS).toHaveLength(13);
    expect(Object.values(QUESTION_ROWS)).toEqual([2, 3, 4, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16]);
  });

  test("puntaje: exige todas las respuestas de 1 a 4 y calcula el %", () => {
    expect(scoreSurvey({}).ok).toBe(false);
    const all4 = Object.fromEntries(QUESTION_KEYS.map((k) => [k, 4]));
    expect(scoreSurvey(all4)).toMatchObject({ ok: true, total: 52, max: 52, percent: 100, average: 4 });
    expect(scoreSurvey({ ...all4, course_time: 5 }).ok).toBe(false);
  });

  test("marca la X en la columna de la nota (4 → col 1, 1 → col 4) y llena el encabezado", () => {
    const header = { tableRows: Array.from({ length: 5 }, (_, r) => row(1000 + r * 100, 2)) };
    const criteria = { tableRows: Array.from({ length: 17 }, (_, r) => row(2000 + r * 100, 5)) };
    const answers = Object.fromEntries(QUESTION_KEYS.map((k) => [k, 4]));
    answers.course_objectives = 1;
    const edits = buildEdits({ header, criteria, blank: null }, {
      clientName: "Lab", participantName: "Ana", equipmentName: "cobas", serial: "SN1", responsibleName: "Ing", answers,
    });
    expect(edits.filter((e) => e.text === "X")).toHaveLength(13);
    expect(edits).toContainEqual({ start: 2000 + 2 * 100 + 4 * 10, end: 2000 + 2 * 100 + 4 * 10, text: "X" });
    expect(edits).toContainEqual({ start: 2000 + 3 * 100 + 10, end: 2000 + 3 * 100 + 10, text: "X" });
    expect(edits).toContainEqual({ start: 1000 + 100 + 10, end: 1000 + 100 + 10, text: "Ana" });
  });
});

describe("Regla de aprobación del entrenamiento", () => {
  const { computeWorkflowMetrics } = require("../trainingWorkflow.service");
  const survey = { survey: { submitted_at: "2026-11-25T00:00:00Z" } };
  const p = (over = {}) => ({ attendance_percent: 100, evaluation_payload: {}, specialist_evaluation_score: null, ...over });
  const event = { stage: "evaluation", status: "in_progress" };

  test("sin F.ST-08 no hay reentrenamiento (null no cuenta como 0)", () => {
    const m = computeWorkflowMetrics({ event, participants: [p({ evaluation_payload: survey }), p()] });
    expect(m).toMatchObject({ re_training_required: false, stage: "evaluation", surveys_completed: 1, surveys_total: 2 });
  });

  test("F.ST-08 ≥ 80 % pero falta una encuesta: no aprueba todavía", () => {
    const m = computeWorkflowMetrics({ event, participants: [p({ evaluation_payload: survey, specialist_evaluation_score: 90 }), p({ specialist_evaluation_score: 85 })] });
    expect(m).toMatchObject({ training_passed: false, re_training_required: false });
  });

  test("encuestas completas y F.ST-08 ≥ 80 %: aprueba y pasa a conformidad", () => {
    const m = computeWorkflowMetrics({ event, participants: [p({ evaluation_payload: survey, specialist_evaluation_score: 90 })] });
    expect(m).toMatchObject({ training_passed: true, stage: "conformity" });
  });

  test("F.ST-08 bajo 80 %: reentrenamiento", () => {
    const m = computeWorkflowMetrics({ event, participants: [p({ evaluation_payload: survey, specialist_evaluation_score: 60 })] });
    expect(m.retraining_reasons).toContain("EVALUATION_BELOW_80");
  });
});
