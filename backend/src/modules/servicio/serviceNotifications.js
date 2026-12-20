const db = require("../../config/db");
const logger = require("../../config/logger");
const notificationManager = require("../notifications/notificationManager");

// Roles reales del equipo de servicio (en producción: jefe_servicio e ing_servicio) más los alias
// históricos. Antes los avisos de correctivos iban solo a alias que ningún usuario tiene.
const SERVICE_TEAM_ROLES = [
  "jefe_servicio",
  "jefe_servicio_tecnico",
  "jefe_de_servicio_tecnico",
  "jefe_tecnico",
  "jefe_de_tecnico",
  "ing_servicio",
  "servicio_tecnico",
  "tecnico",
];

const SCHEDULE_TARGET = { target_path: "/dashboard/servicio-tecnico/cronograma", cta_label: "Ver cronograma" };

/** Usuarios activos con alguno de los roles (rol principal o extra_roles). */
async function getActiveUserIdsByRoles(roles = SERVICE_TEAM_ROLES) {
  const normalized = roles.map((r) => String(r).toLowerCase());
  const { rows } = await db.query(
    `SELECT id FROM public.users
      WHERE active IS NOT FALSE
        AND (LOWER(COALESCE(role, '')) = ANY($1)
             OR COALESCE(extra_roles, ARRAY[]::text[]) && $1::text[])`,
    [normalized],
  );
  return rows.map((r) => Number(r.id));
}

/**
 * Aviso de actividad de servicio: campana del SPI + push (sin correo, por requerimiento).
 * Nunca lanza: un fallo de aviso no revierte la acción.
 */
async function notifyServiceUsers({ userIds = [], title, message, source, priority = 1, meta = {}, skipUserId = null }) {
  const ids = [...new Set(userIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))].filter(
    (id) => !skipUserId || id !== Number(skipUserId),
  );
  await Promise.all(
    ids.map((userId) =>
      notificationManager
        .sendNotification({
          userId,
          customTitle: title,
          customMessage: message,
          type: "task",
          source,
          priority,
          email: false, // Requerimiento 2026-11-29: los avisos de servicio no van por correo.
          push: true,
          chat: false,
          meta: { ...SCHEDULE_TARGET, ...meta },
        })
        .catch((err) => logger.warn({ err, userId, source }, "No se pudo enviar aviso de servicio")),
    ),
  );
}

const humanDate = (value) => {
  const key = value instanceof Date ? value.toISOString().slice(0, 10) : String(value || "").slice(0, 10);
  const [y, m, d] = key.split("-").map(Number);
  if (!y || !m || !d) return key || "sin fecha";
  return new Date(y, m - 1, d).toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long" });
};

module.exports = { SERVICE_TEAM_ROLES, getActiveUserIdsByRoles, notifyServiceUsers, humanDate };
