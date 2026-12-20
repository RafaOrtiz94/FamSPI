jest.mock("../../config/db", () => ({ query: jest.fn() }));
jest.mock("../../modules/notifications/notificationManager", () => ({ sendNotification: jest.fn() }));
const { buildMessages } = require("../supportTicketSlaAlertsScheduler");

const alert = (id, level, hoursLeft) => ({
  id, code: `TK-${id}`, title: "Impresora", priority: "alta", target: "resolution", level, hours_left: hoursLeft, assignee: null,
});

describe("SLA tickets TI: mensajes push", () => {
  test("hasta 5 avisos: uno por ticket con enlace al ticket", () => {
    const msgs = buildMessages([alert(1, "por_vencer", 2), alert(2, "vencido", -3)]);
    expect(msgs).toHaveLength(2);
    expect(msgs[0].title).toBe("SLA por vencer: TK-1");
    expect(msgs[0].message).toContain("vence en 2 h");
    expect(msgs[1].message).toContain("vencido hace 3 h");
    expect(msgs[1].path).toBe("/dashboard/ti/workspace?ticketId=2");
    expect(msgs[0].message).toContain("sin asignar");
  });

  test("mas de 5 avisos: un solo resumen por niveles", () => {
    const alerts = [1, 2, 3].map((i) => alert(i, "muy_alto", -100)).concat([4, 5, 6].map((i) => alert(i, "por_vencer", 1)));
    const msgs = buildMessages(alerts);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].title).toBe("SLA de tickets TI: 6 avisos");
    expect(msgs[0].message).toContain("3 muy altos, 3 por vencer");
  });
});
