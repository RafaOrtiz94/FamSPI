import api, { isTransientApiError } from "../index";
import {
  buildRegularCanonicalFlow,
  projectQueuedMarks,
  getAttendanceLivePresence,
  getAttendancePunctualitySummary,
  getTodayAttendance,
} from "../attendanceApi";

jest.mock("../index", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
  isTransientApiError: jest.fn(),
}));

describe("attendanceApi - cache fallback de lecturas", () => {
  beforeEach(() => {
    localStorage.clear();
    api.get.mockReset();
    isTransientApiError.mockReset();
  });

  const todayKey = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
  const snapshotKey = () => `spi_pwa_cache:attendance_today_snapshot:anon:${todayKey()}`;
  const queueMark = (endpoint, occurredAt = new Date().toISOString()) => {
    const raw = JSON.parse(localStorage.getItem("spi_pwa_queue:attendance_offline_queue") || "null");
    const items = Array.isArray(raw?.data) ? raw.data : [];
    items.push({ id: String(items.length + 1), endpoint, payload: { occurred_at: occurredAt }, queuedAt: occurredAt });
    localStorage.setItem("spi_pwa_queue:attendance_offline_queue", JSON.stringify({ data: items, savedAt: new Date().toISOString(), meta: {} }));
  };

  test("getTodayAttendance guarda snapshot local por usuario y dia cuando responde el backend", async () => {
    api.get.mockResolvedValueOnce({ data: { ok: true, data: { entry_time: "2026-08-12T09:00:00.000Z" } } });

    const result = await getTodayAttendance();

    expect(result.data.entry_time).toBe("2026-08-12T09:00:00.000Z");
    expect(api.get).toHaveBeenCalledWith("/attendance/today", expect.objectContaining({ timeout: expect.any(Number) }));
    expect(localStorage.getItem(snapshotKey())).toContain("entry_time");
  });

  test("getTodayAttendance usa la copia de hoy aunque tenga mas de 30 minutos", async () => {
    localStorage.setItem(snapshotKey(), JSON.stringify({
      data: { ok: true, data: { entry_time: "2026-08-12T13:59:00.000Z" } },
      savedAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
      meta: {},
    }));
    api.get.mockRejectedValueOnce(new Error("Network Error"));
    isTransientApiError.mockReturnValueOnce(true);

    const result = await getTodayAttendance();

    expect(result.data.entry_time).toBe("2026-08-12T13:59:00.000Z");
    expect(result.data.offline_state.source).toBe("cache");
  });

  test("sin conexion proyecta la marca en cola y ofrece la siguiente (entrada en cola -> salida a almuerzo)", async () => {
    localStorage.setItem(snapshotKey(), JSON.stringify({
      data: { ok: true, data: { canonical_flow: { next_step: "entrada", context_flags: {} } } },
      savedAt: new Date().toISOString(),
      meta: {},
    }));
    queueMark("/attendance/marcar/entrada");
    api.get.mockRejectedValueOnce(new Error("timeout of 8000ms exceeded"));
    isTransientApiError.mockReturnValueOnce(true);

    const result = await getTodayAttendance();

    expect(result.data.entry_time).toBeTruthy();
    expect(result.data.canonical_flow.next_step).toBe("almuerzo-salida");
    expect(result.data.offline_state.pending_marks).toBe(1);
  });

  test("sin copia de hoy y sin conexion estima la jornada (pide entrada) en vez de quedar vacio", async () => {
    api.get.mockRejectedValueOnce(new Error("Network Error"));
    isTransientApiError.mockReturnValueOnce(true);

    const result = await getTodayAttendance();

    expect(result.data.canonical_flow.next_step).toBe("entrada");
    expect(result.data.offline_state.source).toBe("estimated");
  });

  test("no proyecta marcas en cola de otro dia ni pisa marcas confirmadas", async () => {
    queueMark("/attendance/marcar/salida", "2026-01-02T23:00:00.000Z");
    const result = projectQueuedMarks({ ok: true, data: { entry_time: "x", canonical_flow: { next_step: "almuerzo-salida", context_flags: {} } } });
    expect(result.data.exit_time).toBeUndefined();
    expect(result.data.canonical_flow.next_step).toBe("almuerzo-salida");
  });

  test("con una excepcion activa no recalcula el flujo regular", () => {
    queueMark("/attendance/marcar/entrada");
    const result = projectQueuedMarks({ ok: true, data: { canonical_flow: { next_step: "cierre-viaje", context_flags: { has_active_operational: true } } } });
    expect(result.data.canonical_flow.next_step).toBe("cierre-viaje");
  });

  test("buildRegularCanonicalFlow sigue el orden de la jornada", () => {
    expect(buildRegularCanonicalFlow({}).next_step).toBe("entrada");
    expect(buildRegularCanonicalFlow({ entry_time: 1 }).next_step).toBe("almuerzo-salida");
    expect(buildRegularCanonicalFlow({ entry_time: 1, lunch_start_time: 1 }).next_step).toBe("almuerzo-entrada");
    expect(buildRegularCanonicalFlow({ entry_time: 1, lunch_start_time: 1, lunch_end_time: 1 }).next_step).toBe("salida");
    expect(buildRegularCanonicalFlow({ entry_time: 1, lunch_start_time: 1, lunch_end_time: 1, exit_time: 1 }).current_step).toBe("day_closed");
  });

  test("getAttendanceLivePresence no oculta errores no transitorios", async () => {
    const error = new Error("Forbidden");
    error.response = { status: 403 };
    api.get.mockRejectedValueOnce(error);
    isTransientApiError.mockReturnValueOnce(false);

    await expect(getAttendanceLivePresence()).rejects.toBe(error);
  });

  test("getAttendancePunctualitySummary falla si no hay cache aunque el error sea transitorio", async () => {
    const error = new Error("Timeout");
    api.get.mockRejectedValueOnce(error);
    isTransientApiError.mockReturnValueOnce(true);

    await expect(getAttendancePunctualitySummary()).rejects.toBe(error);
  });
});
