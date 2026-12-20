jest.mock("../../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
const { validate } = require("../registros.service");
const { DEFINITIONS } = require("../definitions");

const retiro = DEFINITIONS.CA0106.kinds.retiro;
const base = { tipo: "real", clase: "I", origen: "arcsa", fecha_notificacion: "2026-12-03", producto: "Reactivo X", lotes: "L-1", motivo: "Defecto", responsable: "Bodega" };

describe("validación de registros de Calidad", () => {
  it("acepta un retiro completo y descarta campos desconocidos", () => {
    const { data } = validate(retiro, { ...base, extra: "x" });
    expect(data.clase).toBe("I");
    expect(data.extra).toBeUndefined();
  });

  it("exige los campos obligatorios con un mensaje en español", () => {
    expect(() => validate(retiro, { ...base, motivo: "  " })).toThrow("Falta «Motivo del retiro».");
  });

  it("rechaza opciones, fechas, números y enlaces no válidos", () => {
    expect(() => validate(retiro, { ...base, clase: "IV" })).toThrow(/no está permitido/);
    expect(() => validate(retiro, { ...base, fecha_notificacion: "03/12/2026" })).toThrow(/fecha válida/);
    expect(() => validate(retiro, { ...base, cantidad_distribuida: "-2" })).toThrow(/número positivo/);
    expect(() => validate(retiro, { ...base, comunicado_url: "drive" })).toThrow(/https/);
  });

  it("el cliente exige su retiro (registro padre)", () => {
    const cliente = DEFINITIONS.CA0106.kinds.cliente;
    expect(() => validate(cliente, { cliente: "Lab" })).toThrow("Falta «Retiro».");
    expect(validate(cliente, { cliente: "Lab", parent_id: "7" }).parentId).toBe(7);
  });
});

describe("codigos secuenciales CA-01-09", () => {
  const { DEFINITIONS } = require("../definitions");
  it("CAPA usa tipo + año e incidencia año + mes", () => {
    expect(DEFINITIONS.CA0109.kinds.capa.sequence.prefix({ tipo: "AP" }, "2026-12-03")).toBe("AP2026");
    expect(DEFINITIONS.CA0109.kinds.incidencia.sequence.prefix({}, "2026-12-03")).toBe("202612");
  });
});

describe("hora y temperatura negativa (CA-01-08)", () => {
  const { DEFINITIONS } = require("../definitions");
  const { validate } = require("../registros.service");
  const k = DEFINITIONS.CA0108.kinds.evento;
  const base = { fecha: "2026-12-03", hora: "03:15", tipo: "descenso", equipo: "camara", horario: "fuera", responsable: "Bodega" };
  it("acepta -1.5 °C y una hora HH:MM", () => {
    expect(validate(k, { ...base, temperatura: "-1.5" }).data).toMatchObject({ temperatura: -1.5, hora: "03:15" });
  });
  it("rechaza hora mal escrita y temperatura bajo el mínimo", () => {
    expect(() => validate(k, { ...base, hora: "25:00" })).toThrow(/hora/);
    expect(() => validate(k, { ...base, temperatura: -50 })).toThrow(/menor que -40/);
  });
});

describe("estado inicial según los datos (CA-01-03)", () => {
  const { DEFINITIONS } = require("../definitions");
  const { kinds } = DEFINITIONS.CA0103;
  it("control conforme e inspección sin hallazgos nacen cerrados", () => {
    expect(kinds.control.initialFrom({ resultado: "conforme" })).toBe("conforme");
    expect(kinds.control.initialFrom({ resultado: "no_conforme" })).toBe("registrado");
    expect(kinds.inspeccion.initialFrom({})).toBe("cerrada");
    expect(kinds.inspeccion.initialFrom({ hallazgos: "Pallet roto" })).toBe("abierta");
  });
});

describe("CA-01-10 a 17", () => {
  const { DEFINITIONS: D, sampleFor } = require("../definitions");
  it("riesgo con valor 9 o más nace en tratamiento", () => {
    const r = D.CA0110.kinds.riesgo;
    expect(r.initialFrom({ probabilidad: "3", impacto: "4" })).toBe("tratamiento");
    expect(r.initialFrom({ probabilidad: "2", impacto: "4" })).toBe("vigente");
  });
  it("tamaño de muestra S-4 del ejemplo del procedimiento (4.200 → G, 32)", () => {
    expect(sampleFor(4200)).toEqual({ letter: "G", n: 32, ac: 3 });
    expect(sampleFor(10)).toMatchObject({ letter: "A", n: 2 });
    expect(sampleFor(2000000)).toMatchObject({ letter: "K", n: 125 });
  });
  it("muestreo: crítico o mayor rechaza; menores hasta el número de aceptación", () => {
    const m = D.CA0116.kinds.muestreo;
    expect(m.initialFrom({ tamano_lote: 4200, criticos: 0, mayores: 0, menores: 3 })).toBe("aprobado");
    expect(m.initialFrom({ tamano_lote: 4200, criticos: 0, mayores: 0, menores: 4 })).toBe("rechazado");
    expect(m.initialFrom({ tamano_lote: 4200, criticos: 1, mayores: 0, menores: 0 })).toBe("rechazado");
    expect(m.initialFrom({ tamano_lote: 50, criticos: 0, mayores: 1, menores: 0 })).toBe("rechazado");
  });
  it("todas las acciones apuntan a estados que existen", () => {
    for (const def of Object.values(D)) {
      for (const [key, k] of Object.entries(def.kinds)) {
        expect(k.statuses[k.initial]).toBeDefined();
        for (const [from, list] of Object.entries(k.actions)) {
          expect(k.statuses[from]).toBeDefined();
          for (const a of list) expect([def.code, key, k.statuses[a.to] ? "ok" : a.to]).toEqual([def.code, key, "ok"]);
        }
        for (const s of Object.keys(k.statuses)) expect([def.code, key, s, Array.isArray(k.actions[s])]).toEqual([def.code, key, s, true]);
      }
    }
  });
});
