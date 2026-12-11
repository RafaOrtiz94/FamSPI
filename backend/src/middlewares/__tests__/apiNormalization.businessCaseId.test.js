jest.mock("../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const { canonicalizeOutputData } = require("../apiNormalization");

describe("apiNormalization – business_case_id en respuestas", () => {
  test("emite businessCaseId y conserva business_case_id (anidado incluido)", () => {
    const out = canonicalizeOutputData({
      id: "p-1",
      business_case_id: "bc-1",
      business_case_gate: { business_case_id: "bc-1", status: "approved" },
    });
    expect(out).toMatchObject({
      businessCaseId: "bc-1",
      business_case_id: "bc-1",
      business_case_gate: { businessCaseId: "bc-1", business_case_id: "bc-1" },
    });
  });

  test("los demas campos legacy siguen saliendo solo con su nombre canonico", () => {
    const out = canonicalizeOutputData({ annual_quantity: 5 });
    expect(out).toEqual({ annualQuantity: 5 });
  });
});
