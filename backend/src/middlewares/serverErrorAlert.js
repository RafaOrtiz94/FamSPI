/**
 * Aviso push a jefe_ti cuando una ruta responde 5xx, para enterarse antes de que el usuario lo reporte.
 * Una alerta por ruta (método + ruta sin ids/tokens) cada ALERT_WINDOW_MS por instancia; nunca rompe la respuesta.
 * Apagar con SERVER_ERROR_ALERTS=false.
 */
const logger = require("../config/logger");

const ALERT_WINDOW_MS = 6 * 60 * 60 * 1000;
const RECIPIENT_ROLES = ["jefe_ti"];
const lastSent = new Map();

// /api/v1/attendance/birthday-benefit/f933d8.../evidence -> /api/v1/attendance/birthday-benefit/:id/evidence
const normalizeRoute = (url = "") =>
  String(url).split("?")[0]
    .split("/")
    .map((part) => (/^\d+$/.test(part) || /^[0-9a-f-]{16,}$/i.test(part) ? ":id" : part))
    .join("/");

const shouldAlert = (key, now = Date.now()) => {
  const last = lastSent.get(key);
  if (last && now - last < ALERT_WINDOW_MS) return false;
  lastSent.set(key, now);
  return true;
};

const notifyServerError = async ({ method, url, user, status }) => {
  if (process.env.SERVER_ERROR_ALERTS === "false" || process.env.NODE_ENV === "test") return;
  const route = normalizeRoute(url);
  if (route.startsWith("/internal/")) return;
  const key = `${method} ${route}`;
  if (!shouldAlert(key)) return;
  try {
    const db = require("../config/db");
    const notificationManager = require("../modules/notifications/notificationManager");
    const { rows } = await db.query(
      "SELECT id FROM public.users WHERE active = true AND (LOWER(role) = ANY($1::text[]) OR COALESCE(extra_roles, '{}'::text[]) && $1::text[])",
      [RECIPIENT_ROLES],
    );
    const hora = new Date().toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
    await Promise.all(rows.map(({ id }) => notificationManager.sendNotification({
      userId: id,
      customTitle: `Error ${status} en SPI: ${key}`,
      customMessage: `A las ${hora} falló para ${user || "anon"}. Revisa los logs de spi-backend (siguiente aviso de esta ruta en 6 h).`,
      type: "alert",
      source: "server_error_alert",
      priority: 3,
      meta: { route: key, status },
      email: false,
      chat: false,
      push: true,
    })));
  } catch (err) {
    logger.warn({ err: err?.message }, "[SERVER_ERROR_ALERT] no se pudo avisar");
  }
};

module.exports = { notifyServerError, normalizeRoute, shouldAlert };
