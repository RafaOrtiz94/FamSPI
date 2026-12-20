jest.mock("../../../config/db", () => ({
  query: jest.fn(),
}));

jest.mock("../../../utils/documentHash", () => ({
  HASH_ALGORITHM: "SHA-256",
  computeSha256HexFromBuffer: jest.fn(() => "hash"),
}));

const { __private } = require("../attendanceOvertimeJustification.service");

const { buildReportModel, offHoursSeconds, resolvePeriod } = __private;

const att = (key, entry, exit, overtime) => ({
  day: key, entry_time: `${key}T${entry}:00-05:00`, lunch_start_time: null, lunch_end_time: null, exit_time: `${key}T${exit}:00-05:00`, overtime_hours: overtime,
});

describe("attendanceOvertimeJustification.service", () => {
  test("offHoursSeconds cuenta solo lo que cae fuera de la jornada L-V", () => {
    // Miercoles 07:07-21:11 => 1h53 antes de las 09:00 + 3h11 despues de las 18:00
    expect(offHoursSeconds("2026-09-30T07:07:00-05:00", "2026-09-30T21:11:00-05:00")).toBe(5 * 3600 + 4 * 60);
    // Dentro de jornada
    expect(offHoursSeconds("2026-09-30T10:00:00-05:00", "2026-09-30T17:00:00-05:00")).toBe(0);
    // Domingo completo, cruza medianoche al lunes
    expect(offHoursSeconds("2026-09-27T12:42:00-05:00", "2026-09-28T00:29:00-05:00")).toBe(11 * 3600 + 47 * 60);
  });

  test("resolvePeriod cubre el mes calendario completo", () => {
    expect(resolvePeriod({ year: 2026, month: 12 })).toMatchObject({ from: "2026-12-01", to: "2027-01-01", key: "2026-12" });
    expect(() => resolvePeriod({ year: 2026, month: 13 })).toThrow();
  });

  test("buildReportModel arma un registro por salida y por marcacion sin sumar dos veces", () => {
    const model = buildReportModel({
      attendance: [
        att("2026-09-07", "08:59", "19:15", "1.00"), // jornada normal => "sistema"
        // Dia con salida operacional: la salida se cuenta primero; la marcacion solo suma lo que la salida no cubre
        att("2026-09-30", "07:07", "21:11", "6.06"),
        att("2026-09-24", "09:06", "18:11", "0.00"),
      ],
      exceptions: [
        { day: "2026-09-30", start_time: "2026-09-30T07:30:00-05:00", return_time: "2026-09-30T21:11:00-05:00" },
        { day: "2026-09-24", start_time: "2026-09-24T20:24:00-05:00", return_time: "2026-09-24T23:23:00-05:00", operational_destination_label: "TELETRABAJO" },
        // Olvidada abierta casi 24 h: no se suma
        { day: "2026-09-16", start_time: "2026-09-16T09:12:00-05:00", return_time: "2026-09-17T09:02:00-05:00" },
        // Prueba del flujo: abierta y cerrada en segundos
        { day: "2026-09-16", start_time: "2026-09-16T06:31:31-05:00", return_time: "2026-09-16T06:31:49-05:00" },
      ],
      closures: [
        { created_at: "2026-09-24T20:30:00-05:00", code: "TK-000051", title: "Filtro CRM" },
        { created_at: "2026-09-23T17:44:00-05:00", code: "TK-000049", title: "FamSign" },
      ],
      actions: [
        { ts: "2026-09-24T21:05:00-05:00", modulo: "business-case" },
        { ts: "2026-09-24T21:38:00-05:00", modulo: "business-case" },
        { ts: "2026-09-24T11:00:00-05:00", modulo: "crm-fam" }, // en jornada: no cuenta
      ],
    });

    // Marcaciones: 09-07 1h16 (08:59 y 18:00-19:15); 09-30 23 min (07:07-07:30, el resto lo cubre la salida); 09-24 11 min.
    // Salidas: 09-30 4h41 (07:30-09:00 + 18:00-21:11); 09-24 teletrabajo 2h59.
    expect(model.totals).toMatchObject({
      systemSeconds: (76 + 23 + 11) * 60,
      systemDays: 3,
      declaredSeconds: (4 * 60 + 41 + 2 * 60 + 59) * 60,
      declaredDays: 2,
    });
    expect(model.rows.map((row) => `${row.key} ${row.section}`)).toEqual([
      "2026-09-07 marcacion", "2026-09-24 marcacion", "2026-09-24 teletrabajo", "2026-09-30 marcacion", "2026-09-30 salida",
    ]);
    expect(model.rows[2]).toMatchObject({ entry: "20:24", exit: "23:23", basis: "TELETRABAJO",
      technical: "Tickets de soporte cerrados fuera de horario: TK-000051 (Filtro CRM). Actividad en el sistema fuera de horario: Business Case (realizo actividad) 21:05-21:38.",
    });
    expect(model.rows[0].technical).toBe("Sin detalle tecnico registrado en el sistema.");
    expect(model.rows[1].technical).toBe("Sin detalle tecnico registrado en el sistema.");
    expect(model.openExits).toHaveLength(1);
  });

  test("buildReportModel descuenta atrasos no justificados del total neto", () => {
    const model = buildReportModel({
      attendance: [
        att("2026-09-07", "08:59", "19:15", "1.00"),
        att("2026-09-08", "09:09", "18:00", "0.00"), // atraso de 9 min sin justificar
        att("2026-09-09", "09:20", "18:00", "0.00"), // atraso justificado
        att("2026-09-10", "09:06", "18:00", "0.00"), // dentro de tolerancia
        att("2026-09-22", "09:30", "18:00", "0.00"), // dia con salida operacional: no es atraso
      ],
      exceptions: [{ day: "2026-09-22", start_time: "2026-09-22T08:14:00-05:00", return_time: "2026-09-22T17:00:00-05:00" }],
      lateJustifiedDays: ["2026-09-09"],
    });

    expect(model.totals).toMatchObject({ systemSeconds: 76 * 60, lateSeconds: 9 * 60, lateDays: 1, netSeconds: 76 * 60 + 46 * 60 - 9 * 60 });
  });

  test("un permiso aprobado corre la hora de entrada esperada", () => {
    const permitStarts = __private.permitStartsFrom([
      { fecha_inicio: "2026-11-26", fecha_fin: "2026-11-26", fecha_inicio_hora: "2026-11-26T09:00:00-05:00", fecha_fin_hora: "2026-11-26T11:00:00-05:00" },
      { fecha_inicio: "2026-11-24", fecha_fin: "2026-11-25" }, // dia completo
      { fecha_inicio: "2026-11-23", fecha_fin: "2026-11-23", fecha_inicio_hora: "2026-11-23T15:00:00-05:00", fecha_fin_hora: "2026-11-23T17:00:00-05:00" }, // no cubre la entrada
    ]);
    const model = buildReportModel({
      attendance: [att("2026-11-26", "11:04", "18:00", "0"), att("2026-11-25", "14:00", "18:00", "0"), att("2026-11-23", "09:30", "18:00", "0")],
      permitStarts,
    });
    expect(model.totals).toMatchObject({ lateSeconds: 30 * 60, lateDays: 1 });
  });
});

describe("tipo de dia y valor (Codigo del Trabajo art. 55)", () => {
  const { dayRate, valueOvertime } = __private;

  it("clasifica entre semana, fin de semana y feriado con traslado", () => {
    expect(dayRate("2026-11-05")).toBe("S50"); // jueves
    expect(dayRate("2026-11-28")).toBe("E100"); // sabado
    expect(dayRate("2026-11-03")).toBe("F100"); // feriado
  });

  it("separa la madrugada entre semana (S100) y valoriza con sueldo/240", () => {
    const model = buildReportModel({
      attendance: [
        att("2026-11-05", "09:00", "20:00", "2.00"), // jueves: 2 h S50
        { ...att("2026-11-10", "09:00", "18:00", "0.00"), exit_time: "2026-11-11T01:00:00-05:00", overtime_hours: "7.00" }, // martes hasta la 01:00: 6 h S50 + 1 h S100
        att("2026-11-03", "09:00", "13:00", "4.00"), // feriado: 4 h F100
      ],
      exceptions: [{ day: "2026-11-28", start_time: "2026-11-28T10:00:00-05:00", return_time: "2026-11-28T13:00:00-05:00" }], // sabado: 3 h E100
    });
    expect(model.totals.byRate).toEqual({ S50: 8 * 3600, S100: 3600, E100: 3 * 3600, F100: 4 * 3600 });
    // Lo que pasa de medianoche va al dia siguiente: martes 6 h S50, miercoles 1 h S100.
    expect(model.rows.find((r) => r.key === "2026-11-10").rate).toBe("S50");
    expect(model.rows.find((r) => r.key === "2026-11-11")).toMatchObject({ rate: "S100", extraSeconds: 3600, entry: "00:00", exit: "01:00", continued: true });

    const value = valueOvertime(model.totals, 1200);
    expect(value.hourly).toBe(5);
    // 8 h x 7,50 + 1 h x 10 + 3 h x 10 + 4 h x 10
    expect(value.total).toBe(60 + 10 + 30 + 40);
    expect(valueOvertime(model.totals, null)).toBeNull();
  });

  it("suma la salida que cae fuera de la marcacion aunque asistencia ya calculara hora extra", () => {
    const model = buildReportModel({
      attendance: [att("2026-11-04", "08:03", "18:14", "1.07")],
      exceptions: [{ day: "2026-11-04", operational_category: "teletrabajo", start_time: "2026-11-04T23:05:00-05:00", return_time: "2026-11-05T05:26:00-05:00" }],
    });
    // Marcacion 1 h 11 m (08:03-09:00 + 18:00-18:14) y, aparte, teletrabajo nocturno partido a medianoche:
    // 55 m (S50) el 04/11 y 5 h 26 m (S100) el 05/11.
    expect(model.rows.map((r) => [r.key, r.section, r.extraSeconds])).toEqual([
      ["2026-11-04", "marcacion", 71 * 60],
      ["2026-11-04", "teletrabajo", 55 * 60],
      ["2026-11-05", "teletrabajo", 5 * 3600 + 26 * 60],
    ]);
    expect(model.totals.byRate.S100).toBe(5 * 3600 + 26 * 60);
  });

  it("registra las salidas a otra ciudad para el KPI sin pagarlas", () => {
    const model = buildReportModel({
      attendance: [att("2026-11-05", "09:00", "20:00", "2.00")],
      exceptions: [
        { day: "2026-11-11", start_time: "2026-11-11T13:00:00-05:00", return_time: "2026-11-11T21:00:00-05:00", operational_destination_city: "Riobamba" },
        { day: "2026-11-12", start_time: "2026-11-12T13:00:00-05:00", return_time: "2026-11-12T20:00:00-05:00", operational_destination_city: "Ambato" },
      ],
    });
    expect(model.totals).toMatchObject({ netSeconds: 2 * 3600 + 3 * 3600 + 2 * 3600, kpiOnlySeconds: 3 * 3600, kpiOnlyDays: 1, payableSeconds: 4 * 3600 });
    expect(model.totals.byRate.S50).toBe(4 * 3600);
    expect(model.rows.find((r) => r.key === "2026-11-11").rate).toBe("S50 (solo KPI)");
    expect(valueOvertime(model.totals, 1200).total).toBe(30);
  });

  it("cuenta el feriado completo como fuera de jornada", () => {
    expect(offHoursSeconds("2026-11-03T10:00:00-05:00", "2026-11-03T12:00:00-05:00")).toBe(2 * 3600);
  });
});

describe("tipo de salida operacional", () => {
  const exit = (overrides) => ({
    day: "2026-10-14",
    start_time: "2026-10-14T13:00:00-05:00",
    return_time: "2026-10-14T21:30:00-05:00",
    operational_category: "operacional",
    operational_destination_label: "Hospital Latacunga",
    operational_destination_city: "Latacunga",
    ...overrides,
  });
  const exitRows = (model) => model.rows.filter((r) => r.section !== "marcacion");
  const att = [{ day: "2026-10-14", entry_time: "2026-10-14T08:55:00-05:00", exit_time: "2026-10-14T18:00:00-05:00", overtime_hours: 0 }];

  it("distingue teletrabajo, visita a prospecto y otro motivo, y desglosa el total declarado", () => {
    const prospectVisits = [{ check_in_time: "2026-10-14T14:00:00-05:00", prospect_name: "Hospital Latacunga" }];
    const prospect = buildReportModel({ attendance: att, exceptions: [exit({})], prospectVisits });
    expect(exitRows(prospect)[0].kind).toBe("Visita a prospecto");

    const tele = buildReportModel({ attendance: att, exceptions: [exit({ operational_category: "teletrabajo", operational_destination_label: null })] });
    expect(exitRows(tele)[0].kind).toBe("Teletrabajo");

    const other = buildReportModel({ attendance: att, exceptions: [exit({ operational_category: "banco" })] });
    expect(exitRows(other)[0].kind).toBe("Otro motivo: banco");

    const none = buildReportModel({ attendance: att, exceptions: [exit({})] });
    expect(exitRows(none)[0].kind).toBe("Salida operacional sin visita registrada");
    expect(none.totals.byKind.get("Salida operacional sin visita registrada").seconds).toBe(none.totals.declaredSeconds);
  });

  it("no cuenta el teletrabajo como salida operacional (incluido el registro antiguo sin categoria)", () => {
    const model = buildReportModel({
      attendance: att,
      exceptions: [
        exit({ operational_category: "teletrabajo", operational_destination_label: null }),
        exit({ day: "2026-10-15", start_time: "2026-10-15T19:00:00-05:00", return_time: "2026-10-15T21:00:00-05:00", operational_category: null, operational_destination_label: "TELETRABAJO" }),
        exit({ day: "2026-10-16", start_time: "2026-10-16T18:00:00-05:00", return_time: "2026-10-16T20:00:00-05:00" }),
      ],
    });
    expect(exitRows(model).map((r) => r.telework)).toEqual([true, true, false]);
    expect(model.totals).toMatchObject({ teleworkDays: 2, operationalSeconds: 2 * 3600, operationalDays: 1 });
    expect(model.totals.teleworkSeconds + model.totals.operationalSeconds).toBe(model.totals.declaredSeconds);
  });

  it("muestra la salida abierta (cierre sin registrar) sin sumarla", () => {
    const model = buildReportModel({
      attendance: [{ day: "2026-10-22", entry_time: "2026-10-22T09:05:00-05:00", exit_time: "2026-10-22T20:21:00-05:00", overtime_hours: 2.26 }],
      exceptions: [exit({ day: "2026-10-21", start_time: "2026-10-21T12:23:00-05:00", return_time: "2026-10-23T22:46:00-05:00" })],
      prospectVisits: [{ check_in_time: "2026-10-21T13:00:00-05:00", prospect_name: "Interfaz XN550" }],
    });
    expect(model.openExits).toEqual([expect.objectContaining({ key: "2026-10-21", kind: "Visita a prospecto", exit: "Vie 23/10 22:46" })]);
    expect(model.totals.declaredSeconds).toBe(0);
  });
});

// Casos reales de octubre 2026 que el informe anterior mezclaba o duplicaba.
describe("salidas, teletrabajo y madrugada sin mezclar ni duplicar", () => {
  const ex = (day, start, end, extra = {}) => ({ day, start_time: start, return_time: end, operational_category: "operacional", ...extra });
  const tele = (day, start, end) => ex(day, start, end, { operational_category: "teletrabajo", operational_destination_city: "Ambato" });

  it("separa la salida a otra ciudad del teletrabajo nocturno del mismo dia (20/10)", () => {
    const model = buildReportModel({
      exceptions: [
        ex("2026-10-20", "2026-10-20T07:17:00-05:00", "2026-10-20T22:50:00-05:00", { operational_destination_city: "Tena" }),
        tele("2026-10-20", "2026-10-20T22:57:00-05:00", "2026-10-21T03:20:00-05:00"),
      ],
    });
    const [salida, noche, madrugada] = model.rows;
    expect(salida).toMatchObject({ section: "salida", extraSeconds: (6 * 60 + 33) * 60, kpiOnlySeconds: (6 * 60 + 33) * 60 });
    expect(noche).toMatchObject({ key: "2026-10-20", section: "teletrabajo", entry: "22:57", exit: "24:00", extraSeconds: 63 * 60, rate: "S50" });
    expect(madrugada).toMatchObject({ key: "2026-10-21", section: "teletrabajo", entry: "00:00", exit: "03:20", extraSeconds: 200 * 60, rate: "S100", continued: true, startedOn: "2026-10-20" });
    expect(model.totals).toMatchObject({ operationalSeconds: 393 * 60, teleworkSeconds: 263 * 60, payableSeconds: 263 * 60 });
  });

  it("no duplica la madrugada de una salida que termina al dia siguiente con la marcacion de ese dia", () => {
    const model = buildReportModel({
      attendance: [att("2026-10-13", "01:00", "18:10", "0")],
      exceptions: [tele("2026-10-12", "2026-10-12T21:50:00-05:00", "2026-10-13T02:26:00-05:00")],
    });
    // Union 21:50 (12/10) -> 18:10 (13/10) fuera de jornada = 2h10 + 9h + 10m = 11h20, contada una sola vez.
    // Teletrabajo partido a medianoche: 2 h 10 m el 12/10 y 2 h 26 m el 13/10.
    expect(model.rows.map((r) => [r.key, r.section, r.extraSeconds])).toEqual([
      ["2026-10-12", "teletrabajo", (2 * 60 + 10) * 60],
      ["2026-10-13", "teletrabajo", (2 * 60 + 26) * 60],
      ["2026-10-13", "marcacion", (6 * 60 + 44) * 60],
    ]);
    expect(model.totals.netSeconds).toBe((11 * 60 + 20) * 60);
  });

  it("cuenta una sola vez el tiempo en que dos salidas se cruzan", () => {
    const model = buildReportModel({
      exceptions: [
        ex("2026-10-05", "2026-10-05T19:00:00-05:00", "2026-10-05T21:00:00-05:00", { operational_destination_city: "Ambato" }),
        tele("2026-10-05", "2026-10-05T20:00:00-05:00", "2026-10-05T22:00:00-05:00"),
      ],
    });
    expect(model.rows.map((r) => r.extraSeconds)).toEqual([2 * 3600, 3600]);
    expect(model.totals.declaredSeconds).toBe(3 * 3600);
  });

  it("reparte el teletrabajo nocturno por dia calendario sin duplicar (mie 3 h, jue 7 h, vie 5 h)", () => {
    const model = buildReportModel({
      exceptions: [
        tele("2026-11-18", "2026-11-18T21:00:00-05:00", "2026-11-19T03:00:00-05:00"),
        tele("2026-11-19", "2026-11-19T20:00:00-05:00", "2026-11-20T05:00:00-05:00"),
      ],
    });
    const byDay = model.rows.reduce((map, r) => ({ ...map, [r.key]: (map[r.key] || 0) + r.extraSeconds }), {});
    expect(byDay).toEqual({ "2026-11-18": 3 * 3600, "2026-11-19": 7 * 3600, "2026-11-20": 5 * 3600 });
    expect(model.totals.teleworkSeconds).toBe(15 * 3600);
  });

  it("del periodo solo cuenta lo que cae dentro: la madrugada del 1 de diciembre entra en diciembre", () => {
    const exceptions = [tele("2026-11-30", "2026-11-30T21:00:00-05:00", "2026-12-01T03:00:00-05:00")];
    const dec = buildReportModel({ exceptions, range: { from: "2026-12-01", to: "2027-01-01" } });
    const nov = buildReportModel({ exceptions, range: { from: "2026-11-01", to: "2026-12-01" } });
    expect(dec.rows.map((r) => [r.key, r.extraSeconds])).toEqual([["2026-12-01", 3 * 3600]]);
    expect(nov.rows.map((r) => [r.key, r.extraSeconds])).toEqual([["2026-11-30", 3 * 3600]]);
  });

  it("el 20/11/2026 (decreto 507) es feriado: el teletrabajo en jornada es extra F100", () => {
    const model = buildReportModel({ exceptions: [tele("2026-11-20", "2026-11-20T13:00:00-05:00", "2026-11-20T15:12:00-05:00")] });
    expect(model.rows[0]).toMatchObject({ key: "2026-11-20", extraSeconds: (2 * 60 + 12) * 60, rate: "F100" });
  });

  it("cobra la madrugada segun el dia en que cae, no segun el dia de inicio (feriado 07/10 -> jueves 08/10)", () => {
    const model = buildReportModel({ exceptions: [tele("2026-10-07", "2026-10-07T23:36:00-05:00", "2026-10-08T04:06:00-05:00")] });
    expect(model.rows[0]).toMatchObject({ key: "2026-10-07", exit: "24:00", byRate: { S50: 0, S100: 0, E100: 0, F100: 24 * 60 } });
    expect(model.rows[1]).toMatchObject({ key: "2026-10-08", entry: "00:00", exit: "04:06", byRate: { S50: 0, S100: (4 * 60 + 6) * 60, E100: 0, F100: 0 } });
  });

  it("en fin de semana o feriado la marcacion cuenta completa (sin tope de 8 h)", () => {
    const model = buildReportModel({ attendance: [att("2026-10-03", "10:00", "12:00", "0")] });
    expect(model.totals.byRate.E100).toBe(2 * 3600);
  });
});
