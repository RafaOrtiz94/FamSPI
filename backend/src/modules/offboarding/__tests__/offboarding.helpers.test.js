jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

const { buildOffboardingRequestCode } = require("../offboarding.service");

describe("offboarding – buildOffboardingRequestCode", () => {
  it("genera un codigo con prefijo OFF y el id del usuario", () => {
    const code = buildOffboardingRequestCode(42);
    expect(code).toMatch(/^OFF-42-[0-9A-Z]+$/);
  });
  it("genera codigos distintos en llamadas separadas", async () => {
    const a = buildOffboardingRequestCode(1);
    await new Promise((r) => setTimeout(r, 2));
    const b = buildOffboardingRequestCode(1);
    expect(a).not.toBe(b);
  });
});

describe("offboarding – etapa operativa desde el checklist de salida real", () => {
  const { getOnboardingFlags } = require("../offboarding.service");
  const clientWith = (onboarding) => ({ query: jest.fn().mockResolvedValue({ rows: [{ profile: { onboarding } }] }) });

  it("el acta de descargo de herramientas completa la etapa operativa (actas TI y CRM no son de TH)", async () => {
    const flags = await getOnboardingFlags(clientWith({ acta_descargo_herramientas: true }), 1);
    expect(flags.salida_equipos).toBe(true);
    expect(flags).not.toHaveProperty("salida_cuentas");
  });

  it("sin el acta de descargo la etapa sigue pendiente aunque TI haya marcado lo suyo", async () => {
    const flags = await getOnboardingFlags(clientWith({
      acta_entrega_equipos_comunicacion: true,
      eliminacion_accesos_sistemas: true,
    }), 1);
    expect(flags.salida_equipos).toBe(false);
  });
});
