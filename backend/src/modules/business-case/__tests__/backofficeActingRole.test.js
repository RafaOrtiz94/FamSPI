jest.mock("../../../config/db", () => ({ query: jest.fn() }));
const db = require("../../../config/db");
const {
  resolveBcActingRole,
  actAsBackofficeComercialOnPrivateBc,
} = require("../backofficeActingRole");

const lorena = { id: 51, role: "financiero", extra_roles: ["backoffice_comercial", "bc_quality_summary"] };
const rafael = { id: 1, role: "jefe_ti", extra_roles: ["backoffice_comercial"] };

describe("backoffice comercial por rol adicional", () => {
  beforeEach(() => db.query.mockReset());

  it("actua como backoffice_comercial solo en BC privados", () => {
    expect(resolveBcActingRole(lorena, "private_comodato")).toBe("backoffice_comercial");
    expect(resolveBcActingRole(lorena, "comodato_privado")).toBe("backoffice_comercial");
    expect(resolveBcActingRole(lorena, "public")).toBe("financiero");
    expect(resolveBcActingRole(lorena, "comodato_publico")).toBe("financiero");
  });

  it("no reemplaza un rol principal propio del BC (jefe_ti)", () => {
    expect(resolveBcActingRole(rafael, "private_comodato")).toBe("jefe_ti");
  });

  it("el middleware cambia el rol solo si el BC es privado", async () => {
    db.query.mockResolvedValueOnce({ rows: [{ bc_purchase_type: "private_comodato" }] });
    const req = { user: lorena, params: { id: "bc-1" } };
    await actAsBackofficeComercialOnPrivateBc(req, {}, () => {});
    expect(req.user.role).toBe("backoffice_comercial");
    expect(req.user.main_role).toBe("financiero");

    db.query.mockResolvedValueOnce({ rows: [{ bc_purchase_type: "public" }] });
    const reqPublic = { user: lorena, params: { id: "bc-2" } };
    await actAsBackofficeComercialOnPrivateBc(reqPublic, {}, () => {});
    expect(reqPublic.user.role).toBe("financiero");
  });

  it("sin rol adicional no consulta la base", async () => {
    const req = { user: { id: 9, role: "comercial" }, params: { id: "bc-1" } };
    await actAsBackofficeComercialOnPrivateBc(req, {}, () => {});
    expect(db.query).not.toHaveBeenCalled();
    expect(req.user.role).toBe("comercial");
  });
});
