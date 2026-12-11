jest.mock("../../../config/db", () => ({ query: jest.fn() }));
jest.mock("../applicants.service", () => ({ importApplicant: jest.fn() }));

const db = require("../../../config/db");
const { importApplicant } = require("../applicants.service");
const { submitPublicApplication, getPublicVacancy } = require("../applicantsPublicLink.service");

const vacancy = (status) => ({ rows: [{ id: 7, position_title: "Asesor Comercial", status }] });
const validBody = {
  nombres: "Ana", apellidos: "Paz", email: "ana@example.com",
  curriculum_vitae_base64: "QUJD", acepta_tratamiento_datos: true,
};

beforeEach(() => jest.clearAllMocks());

test("una vacante abierta envia el postulante a su pipeline, sin campos fuera de la lista blanca", async () => {
  db.query.mockResolvedValueOnce(vacancy("aprobada"));
  importApplicant.mockResolvedValueOnce({ fullname: "Ana Paz" });

  await submitPublicApplication("tok", { ...validBody, estado: "hired", puesto_al_que_aplica: "Gerente" });

  const [payload, context] = importApplicant.mock.calls[0];
  expect(payload.estado).toBeUndefined();
  expect(payload.puesto_al_que_aplica).toBe("Asesor Comercial");
  expect(context).toMatchObject({ personnelRequestId: 7, applicantSource: "enlace_publico" });
  // sin login: no reescribe un correo ya registrado y exige que la hoja de vida quede guardada
  expect(context).toMatchObject({ rejectExistingEmail: true, requireCv: true });
});

test("una vacante completada o cancelada ya no acepta postulaciones", async () => {
  db.query.mockResolvedValueOnce(vacancy("completada"));
  await expect(submitPublicApplication("tok", validBody)).rejects.toMatchObject({ status: 409 });
  expect(importApplicant).not.toHaveBeenCalled();
});

test("sin consentimiento de datos o sin hoja de vida se rechaza", async () => {
  db.query.mockResolvedValue(vacancy("en_proceso"));
  await expect(submitPublicApplication("tok", { ...validBody, acepta_tratamiento_datos: false })).rejects.toMatchObject({ status: 400 });
  await expect(submitPublicApplication("tok", { ...validBody, curriculum_vitae_base64: "" })).rejects.toMatchObject({ status: 400 });
});

test("un token inexistente responde 404 y la vista publica no expone el estado interno", async () => {
  db.query.mockResolvedValueOnce({ rows: [] });
  await expect(getPublicVacancy("x")).rejects.toMatchObject({ status: 404 });

  db.query.mockResolvedValueOnce(vacancy("aprobada"));
  const data = await getPublicVacancy("tok");
  expect(data).toMatchObject({ position_title: "Asesor Comercial", open: true });
  expect(data.status).toBeUndefined();
});
