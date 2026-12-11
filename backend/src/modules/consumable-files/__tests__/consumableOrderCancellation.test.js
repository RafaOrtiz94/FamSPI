jest.mock("../../../config/db", () => ({ query: jest.fn(), getClient: jest.fn() }));
jest.mock("../../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock("../../notifications/notificationManager", () => ({ sendNotification: jest.fn() }));
jest.mock("uuid", () => ({ v4: () => "00000000-0000-4000-8000-000000000000" }));

const { assertOrderCanBeCancelled } = require("../consumableFiles.service");

describe("consumable order cancellation approval", () => {
  test.each(["draft", "submitted", "extra_pending", "approved"])("permite solicitar cancelacion para un pedido %s sin despacho", (status) => {
    expect(() => assertOrderCanBeCancelled({ status })).not.toThrow();
  });

  test("no permite solicitar cancelacion para un pedido ya cancelado", () => {
    expect(() => assertOrderCanBeCancelled({ status: "cancelled" })).toThrow(/ya esta cancelado/);
  });

  test.each(["partially_dispatched", "dispatched"])("no permite cancelar un pedido %s", (status) => {
    expect(() => assertOrderCanBeCancelled({ status })).toThrow(/despacho registrado/);
  });
});
