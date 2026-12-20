jest.mock("../../config/db", () => ({ query: jest.fn() }));
jest.mock("../../config/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock("../../modules/notifications/notificationManager", () => ({ sendNotification: jest.fn().mockResolvedValue({ id: 1 }) }));

const db = require("../../config/db");
const notificationManager = require("../../modules/notifications/notificationManager");
const { processStaleOperationalExitReminders, runOnce } = require("../attendanceOvertimeScheduler");

const staleRow = { id: 956, user_id: 48, start_time: "2026-12-15T13:34:14Z", operational_destination_label: "MOVILAB", display_name: "Jefferson", start_date: "2026-12-15" };

function mockDb({ stale = [staleRow], sentSources = [] } = {}) {
  db.query.mockImplementation(async (sql, params = []) => {
    if (sql.includes("pg_try_advisory_lock") || sql.includes("user_attendance_records")) return { rows: [] };
    if (sql.includes("op_overtime_notified_at IS NULL")) return { rows: [] };
    if (sql.includes("AT TIME ZONE")) return { rows: stale };
    if (sql.includes("FROM notifications")) return { rows: sentSources.includes(params[0]) ? [{ 1: 1 }] : [] };
    if (sql.includes("talento_humano")) return { rows: [{ id: 900 }] };
    return { rows: [] };
  });
}

describe("processStaleOperationalExitReminders", () => {
  beforeEach(() => jest.clearAllMocks());

  it("avisa al colaborador y una vez a TH", async () => {
    mockDb();
    const result = await processStaleOperationalExitReminders();
    expect(result).toEqual({ scanned: 1, notified: 1 });
    const targets = notificationManager.sendNotification.mock.calls.map(([n]) => [n.userId, n.source]);
    expect(targets).toEqual([
      [48, "attendance.operational_open_reminder"],
      [900, "attendance.operational_open_th"],
    ]);
  });

  it("no repite avisos ya enviados", async () => {
    mockDb({ sentSources: ["attendance.operational_open_reminder", "attendance.operational_open_th"] });
    await processStaleOperationalExitReminders();
    expect(notificationManager.sendNotification).not.toHaveBeenCalled();
  });

  it("runOnce no cierra turnos si el cierre automatico esta apagado", async () => {
    mockDb({ stale: [] });
    const result = await runOnce();
    expect(result.overtime).toEqual({ skipped: true, reason: "auto_close_disabled" });
    expect(db.query.mock.calls.some(([sql]) => sql.includes("UPDATE user_attendance_records"))).toBe(false);
  });
});
