jest.mock("../../../config/logger", () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }));
const captured = [];
jest.mock("../../../config/db", () => ({
  query: jest.fn(async (sql, params) => {
    captured.push({ sql: String(sql), params: params || [] });
    if (/INSERT INTO servicio\.training_events/.test(sql)) return { rows: [{ id: 1, stage: "coordination", status: "coordinated" }] };
    return { rows: [] };
  }),
  getClient: jest.fn(),
}));

const { registerFst04TrainingDocument } = require("../trainingWorkflow.service");

test("el alta del entrenamiento usa exactamente los parámetros que envía (regresión $43-$45)", async () => {
  await registerFst04TrainingDocument({
    payload: { source_type: "private_purchase", source_id: "p1", ORDNumero: "ORD-1", ORDCliente: "Cliente", Fecha_Inicio: "2026-12-15", Fecha_final: "2026-12-16", Dias: 2, Horas: 4, Num_P: 3 },
    document: { file_id: "f1", folder_id: "d1", link: null },
    user: { id: 1, email: "u@x" },
  }).catch(() => null);
  const insert = captured.find((q) => /INSERT INTO servicio\.training_events/.test(q.sql));
  expect(insert).toBeDefined();
  const used = [...new Set((insert.sql.match(/\$(\d+)/g) || []).map((m) => Number(m.slice(1))))];
  expect(Math.max(...used)).toBe(insert.params.length);
  for (let i = 1; i <= insert.params.length; i += 1) expect(used).toContain(i);
  // Las reglas por defecto llegan con tipo numérico explícito.
  expect(insert.sql).toMatch(/COALESCE\(\$17::numeric, \$40::numeric\)/);
});
