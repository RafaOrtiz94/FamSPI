// ============================================================
// 🧾 auditoria.service.js
// ------------------------------------------------------------
// Servicio de Auditoría del sistema SPI Fam Project.
// Consulta, filtra, y exporta los registros del esquema auditoria.logs
// ============================================================

const db = require("../../config/db");
const { stringify } = require("csv-stringify/sync");
const logger = require("../../config/logger");

// Acciones de solo lectura que el middleware también registra; para gerencia no son "actividad".
const READ_ACTION_SQL = "LOWER(a.accion) ~ '^(list|listar|meta|get|ver|view|read|consultar|buscar|search|export|descargar|download)'";
const SENSITIVE_ACTION_SQL = "LOWER(a.accion) ~ '(eliminar|delete|remove|cancel|rechaz|reject|desactiv|deactivate|emergency|anular|revert|reopen|reabrir)'";

/**
 * ============================================================
 * 📋 Listar registros de auditoría con paginación y filtros
 * ------------------------------------------------------------
 * Filtros disponibles:
 * - user_id / email
 * - module / action
 * - date_from / date_to
 * ============================================================
 */
async function listAudits(options = {}) {
  const {
    page = 1,
    limit = 50,
    user_id,
    email,
    module,
    action,
    date_from,
    date_to,
    only_changes,
    request_id,
    mantenimiento_id,
    inventario_id,
    auto,
  } = options;

  const offset = (page - 1) * limit;
  const conditions = [];
  const params = [];

  const pushCondition = (statement, value) => {
    params.push(value);
    conditions.push(statement.replace("?", `$${params.length}`));
  };

  const toInt = (value) => {
    if (value === undefined || value === null || value === "") return null;
    const parsed = parseInt(value, 10);
    return Number.isNaN(parsed) ? null : parsed;
  };

  const normalizedUser = toInt(user_id);
  if (normalizedUser !== null) pushCondition("a.usuario_id = ?", normalizedUser);
  if (email) pushCondition("LOWER(a.usuario_email) = LOWER(?)", email);
  // Los módulos se registran con guion o guion bajo según quién escribió el log (equipment-purchases / equipment_purchases).
  if (module) pushCondition("REPLACE(LOWER(a.modulo), '-', '_') = REPLACE(LOWER(?), '-', '_')", module);
  // Solo cambios: sin lecturas (list, meta, get_*...) que llenan el registro y esconden lo importante.
  if (String(only_changes) === "true") conditions.push(`NOT (${READ_ACTION_SQL})`);
  if (action) pushCondition("LOWER(a.accion) = LOWER(?)", action);
  const normalizedRequest = toInt(request_id);
  if (normalizedRequest !== null) pushCondition("a.request_id = ?", normalizedRequest);
  const normalizedMaint = toInt(mantenimiento_id);
  if (normalizedMaint !== null) pushCondition("a.mantenimiento_id = ?", normalizedMaint);
  const normalizedInventory = toInt(inventario_id);
  if (normalizedInventory !== null)
    pushCondition("a.inventario_id = ?", normalizedInventory);

  const normalizeDate = (value) => {
    if (!value) return null;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };

  const fromDate = normalizeDate(date_from);
  const toDate = normalizeDate(date_to);
  if (fromDate) pushCondition("a.creado_en >= ?", fromDate);
  if (toDate) pushCondition("a.creado_en <= ?", toDate);

  if (auto !== undefined) {
    const boolValue =
      typeof auto === "string" ? auto.toLowerCase() === "true" : Boolean(auto);
    pushCondition("a.auto = ?", boolValue);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const sql = `
    SELECT a.id,
           a.usuario_id,
           a.usuario_email,
           a.rol,
           a.modulo,
           a.accion,
           a.descripcion,
           a.datos_anteriores,
           a.datos_nuevos,
           a.ip,
           a.user_agent,
           a.duracion_ms,
           a.request_id,
           a.mantenimiento_id,
           a.inventario_id,
           a.auto,
           a.creado_en
      FROM auditoria.logs a
      ${where}
     ORDER BY a.creado_en DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2};
  `;

  const countSql = `SELECT COUNT(*) FROM auditoria.logs a ${where};`;

  const queryParams = [...params, limit, offset];
  const [{ rows }, { rows: totalRows }] = await Promise.all([
    db.query(sql, queryParams),
    db.query(countSql, params),
  ]);

  const total = parseInt(totalRows[0]?.count || 0, 10);

  logger.audit(`[AUDIT] Consulta de ${rows.length} registros`, {
    page,
    limit,
    filters: { user_id, email, module, action },
  });

  return {
    total,
    page: Number(page),
    limit: Number(limit),
    rows,
  };
}

/**
 * ============================================================
 * 🔍 Obtener detalle individual
 * ============================================================
 */
async function getDetail(id) {
  const { rows } = await db.query(
    `SELECT *
       FROM auditoria.logs
      WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
}

/**
 * ============================================================
 * 📤 Exportar registros filtrados a CSV
 * ============================================================
 */
async function exportCsv(filters = {}) {
  const result = await listAudits({ ...filters, page: 1, limit: 10000 });
  const data = result.rows.map((r) => ({
    ID: r.id,
    Usuario: r.usuario_email || "",
    Rol: r.rol || "",
    Modulo: r.modulo || "",
    Accion: r.accion || "",
    Descripcion: r.descripcion || "",
    RequestID: r.request_id || "",
    MantenimientoID: r.mantenimiento_id || "",
    InventarioID: r.inventario_id || "",
    Auto: r.auto ? "sí" : "no",
    DuracionMs: r.duracion_ms || "",
    IP: r.ip || "",
    Fecha: r.creado_en ? new Date(r.creado_en).toISOString() : "",
    UserAgent: r.user_agent?.substring(0, 140) || "",
  }));

  const csv = stringify(data, { header: true, delimiter: ";" });
  logger.audit(`[AUDIT] Exportación CSV completada (${data.length} filas)`);
  return csv;
}

// Resumen para gerencia: cambios reales, fallos y acciones sensibles del período, por módulo y por persona.
async function getSummary({ days = 7 } = {}) {
  const safeDays = Math.min(90, Math.max(1, parseInt(days, 10) || 7));
  const since = `NOW() - INTERVAL '${safeDays} days'`;
  const base = `FROM auditoria.logs a WHERE a.creado_en >= ${since}`;
  const changes = `${base} AND NOT (${READ_ACTION_SQL}) AND LOWER(a.accion) NOT LIKE '%failed'`;
  const [totals, byModule, byUser, failures, sensitive, modules] = await Promise.all([
    db.query(`SELECT
        COUNT(*) FILTER (WHERE NOT (${READ_ACTION_SQL}) AND LOWER(a.accion) NOT LIKE '%failed')::int AS changes,
        COUNT(*) FILTER (WHERE LOWER(a.accion) LIKE '%failed')::int AS failures,
        COUNT(*) FILTER (WHERE ${SENSITIVE_ACTION_SQL})::int AS sensitive,
        COUNT(DISTINCT a.usuario_email) FILTER (WHERE NOT (${READ_ACTION_SQL}))::int AS active_users
      ${base}`),
    db.query(`SELECT REPLACE(LOWER(a.modulo), '-', '_') AS module, COUNT(*)::int AS total ${changes}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 8`),
    db.query(`SELECT a.usuario_email AS email, MAX(a.rol) AS role, COUNT(*)::int AS total ${changes} AND a.usuario_email IS NOT NULL AND LOWER(a.usuario_email) NOT IN ('', 'anon', 'anonymous')
      GROUP BY 1 ORDER BY 3 DESC LIMIT 8`),
    db.query(`SELECT a.id, a.usuario_email, a.modulo, a.accion, a.descripcion, a.creado_en ${base}
      AND LOWER(a.accion) LIKE '%failed' ORDER BY a.creado_en DESC LIMIT 8`),
    db.query(`SELECT a.id, a.usuario_email, a.modulo, a.accion, a.descripcion, a.creado_en ${base}
      AND ${SENSITIVE_ACTION_SQL} ORDER BY a.creado_en DESC LIMIT 8`),
    db.query(`SELECT DISTINCT REPLACE(LOWER(a.modulo), '-', '_') AS module FROM auditoria.logs a
      WHERE a.creado_en >= NOW() - INTERVAL '180 days' AND a.modulo IS NOT NULL ORDER BY 1`),
  ]);
  return {
    days: safeDays,
    totals: totals.rows[0] || { changes: 0, failures: 0, sensitive: 0, active_users: 0 },
    by_module: byModule.rows,
    by_user: byUser.rows,
    failures: failures.rows,
    sensitive: sensitive.rows,
    modules: modules.rows.map((r) => r.module).filter(Boolean),
  };
}

module.exports = {
  getSummary,
  listAudits,
  getDetail,
  exportCsv,
};
