const { describeAction } = require("../attendanceOvertimeActivities");

const BC = "9f8ff2db-dbaf-427e-a71a-ff2e969771d7";

describe("describeAction", () => {
  it("describe acciones con el modulo y una frase corta, sin identificadores internos", () => {
    expect(describeAction({ modulo: "business-case", accion: "crear", descripcion: `POST /api/v1/business-case/${BC}/investments/values/sync-sheet (200)` }))
      .toEqual({ label: "Business Case", text: "actualizo la hoja de inversiones" });
    expect(describeAction({ modulo: "business-case", accion: "crear", descripcion: `POST /api/v1/business-case/${BC}/sheets/generate (202)` }).text)
      .toBe("genero la hoja de oferta");
    expect(describeAction({ modulo: "business-case", accion: "crear", descripcion: "POST business-case/17 (201)" }).text)
      .toBe("creo un Business Case");
    expect(describeAction({ modulo: "crm-fam", accion: "actualizar", descripcion: `PUT /api/v1/crm-fam/accounts/${BC} (200)` }))
      .toEqual({ label: "CRM Fam", text: "actualizo datos de una cuenta" });
  });

  it("descarta telemetria de la interfaz e intentos fallidos", () => {
    expect(describeAction({ modulo: "business-case", accion: "crear", descripcion: "POST /api/v1/business-case/observability/frontend-events (200)" })).toBeNull();
    expect(describeAction({ modulo: "business-case", accion: "crear_failed", descripcion: `POST /api/v1/business-case/${BC}/ownership/complete (409)` })).toBeNull();
  });

  it("referencia el ticket; resuelto/cerrado ya se listan aparte", () => {
    expect(describeAction({ modulo: "support-tickets", accion: "actualizar", descripcion: "PATCH support-tickets/54 (200)", datos_nuevos: { status: "en_progreso" } }).text)
      .toBe("actualizo el ticket TK-000054");
    expect(describeAction({ modulo: "support-tickets", accion: "actualizar", descripcion: "PATCH support-tickets/54 (200)", datos_nuevos: { status: "resuelto" } })).toBeNull();
  });

  it("usa el modulo como respaldo cuando no hay regla ni descripcion", () => {
    expect(describeAction({ modulo: "business-case" })).toEqual({ label: "Business Case", text: "realizo actividad" });
  });
});
