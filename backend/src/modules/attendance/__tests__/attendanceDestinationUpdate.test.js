// Caso real 2026-12-15 (Clara Arroyo): la salida operacional se abrio en la
// manana hacia Riobamba; en la tarde marco entrada a un cliente de Ambato y la
// salida seguia diciendo "Laboratorio Sucre - Riobamba". Estos tests fijan que
// el destino siempre siga al ultimo lugar marcado.
jest.mock("../../../config/db", () => ({ query: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("../../../utils/offHoursPolicy", () => ({
  getBusinessHours: jest.fn(() => ({
    timezone: "America/Guayaquil", workDays: [1, 2, 3, 4, 5], startHour: 7, startMinute: 30, endHour: 20, endMinute: 0,
  })),
  isOffHours: jest.fn(() => ({ isOffHours: false })),
}));

const db = require("../../../config/db");
const controller = require("../attendance.controller");

const createRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

const activeTrip = () => ({
  id: 958,
  user_id: 35,
  type: "operacion_campo",
  status: "ACTIVE",
  start_time: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
  start_location: "-1.6716,-78.6512",
  arrival_time: null,
  operational_destination_label: "Laboratorio Sucre",
  operational_destination_city: "Riobamba",
});

// Responde segun el texto del SQL (independiente del orden de las consultas).
const routeQueries = (trip) => async (sql, params = []) => {
  const text = String(sql);
  if (text.includes("FROM attendance_exceptions") && text.includes("<> 'COMPLETED'")) {
    return { rows: params[1] && text.includes("= ANY($2") ? [trip] : [] };
  }
  if (text.includes("FROM client_requests cr WHERE cr.id")) {
    return { rows: [{ id: 836, commercial_name: "MOVILAB SERVICIOS MEDICOS COMPLEMENTARIOS S.A.", city: "AMBATO" }] };
  }
  if (text.includes("INSERT INTO client_visit_logs")) {
    return { rows: [{ id: 622, client_request_id: 836, status: "in_visit" }] };
  }
  if (text.includes("UPDATE attendance_exceptions") && text.includes("operational_destination_label")) {
    return { rows: [{ operational_destination_label: params[1] ?? params[5], operational_destination_city: params[2] ?? params[4] }] };
  }
  return { rows: [], rowCount: 0 };
};

const destinationUpdate = () =>
  db.query.mock.calls.find(([sql]) =>
    String(sql).includes("UPDATE attendance_exceptions") && String(sql).includes("operational_destination_label"));

describe("destino de la salida operacional sigue al ultimo lugar marcado", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.query.mockReset();
  });

  test("entrada a cliente toma ciudad y nombre del cliente aunque el telefono no envie ciudad", async () => {
    db.query.mockImplementation(routeQueries(activeTrip()));
    const req = {
      user: { id: 35, email: "ing@fam.com", role: "ing_servicio" },
      body: { location: "-1.2428,-78.6314", location_accuracy: 20, client_id: 836 },
    };
    const res = createRes();

    await controller.clockInField(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const call = destinationUpdate();
    expect(call).toBeDefined();
    const params = call[1];
    expect(params).toContain("Ambato");
    expect(params).toContain("MOVILAB SERVICIOS MEDICOS COMPLEMENTARIOS S.A.");
    expect(params).not.toContain("Riobamba");
  });

  test("nueva salida con otra salida en curso actualiza el destino en vez de descartarlo", async () => {
    db.query.mockImplementation(routeQueries(activeTrip()));
    const req = {
      user: { id: 35, email: "ing@fam.com", role: "ing_servicio" },
      body: {
        location: "-1.2428,-78.6314",
        location_accuracy: 20,
        operational_category: "cliente",
        destination: "MOVILAB SERVICIOS MEDICOS COMPLEMENTARIOS S.A.",
        city: "AMBATO",
      },
    };
    const res = createRes();

    await controller.clockOutOperational(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const call = destinationUpdate();
    expect(call).toBeDefined();
    expect(call[1]).toEqual([958, "MOVILAB SERVICIOS MEDICOS COMPLEMENTARIOS S.A.", "Ambato"]);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      code: "OPERATIONAL_ALREADY_ACTIVE",
      data: expect.objectContaining({ operational_destination_city: "Ambato" }),
    }));
  });
});
