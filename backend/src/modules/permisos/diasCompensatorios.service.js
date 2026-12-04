const db = require("../../config/db");
const { logAction } = require("../../utils/audit");
const { getHolidaysForYear } = require("../security/security.holidays.ec");

const T = "public.permisos_dias_compensatorios";

// estado_efectivo: un crédito verificado se deriva de la solicitud que lo consume.
const EFECTIVO_SQL = `
  CASE
    WHEN c.estado <> 'verificado' THEN c.estado
    WHEN c.solicitud_id IS NULL OR p.status IN ('rejected','cancelled') THEN 'disponible'
    WHEN p.status = 'approved' THEN 'usado'
    ELSE 'reservado'
  END`;

const SELECT_SQL = `
  SELECT c.*, ${EFECTIVO_SQL} AS estado_efectivo,
         p.status AS solicitud_status, p.fecha_inicio AS fecha_canje
    FROM ${T} c
    LEFT JOIN permisos_vacaciones p ON p.id = c.solicitud_id`;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function todayIso() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });
}

// Jornada estándar: la misma que usa asistencia para calcular horas extra.
const JORNADA_HORAS = Number(process.env.ATTENDANCE_STANDARD_WORK_HOURS) > 0 ? Number(process.env.ATTENDANCE_STANDARD_WORK_HOURS) : 8;

// Cruza el feriado declarado con la asistencia de ese día.
async function evaluarAsistencia({ userId, fecha }) {
  if (!userId) return { ok: false, resumen: "No se pudo identificar tu usuario para cruzar la asistencia." };
  const { rows } = await db.query(
    "SELECT entry_time, exit_time, total_hours FROM user_attendance_records WHERE user_id = $1 AND date = $2::date",
    [userId, fecha]
  );
  const r = rows[0];
  if (!r || !r.entry_time) return { ok: false, resumen: "Sin marcación de asistencia ese día." };
  if (!r.exit_time) return { ok: false, resumen: "Hay entrada pero no salida registrada ese día." };
  const horas = Number(r.total_hours || 0);
  if (horas < JORNADA_HORAS) return { ok: false, resumen: `Jornada incompleta: ${horas.toFixed(2)} h de ${JORNADA_HORAS} h.` };
  return { ok: true, resumen: `Jornada completa: ${horas.toFixed(2)} h de ${JORNADA_HORAS} h.` };
}

function isFeriado(dateIso) {
  const year = Number(String(dateIso).slice(0, 4));
  const list = getHolidaysForYear(year);
  return Array.isArray(list) && list.includes(dateIso);
}

async function registrar({ user, fecha_feriado, observacion }) {
  const fecha = String(fecha_feriado || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw httpError(400, "Fecha de feriado inválida.");
  if (!isFeriado(fecha)) throw httpError(400, "La fecha indicada no es un feriado oficial.");
  if (fecha > todayIso()) throw httpError(400, "Solo puedes registrar feriados que ya ocurrieron.");
  const asistencia = await evaluarAsistencia({ userId: user.id, fecha });
  try {
    // Jornada 100 % comprobada en asistencia: se verifica sola, sin gestión de Talento Humano.
    const { rows } = await db.query(
      `INSERT INTO ${T} (user_id, user_email, user_fullname, fecha_feriado, nombre_feriado, observacion,
                         estado, verificacion_origen, asistencia_resumen, verificado_por, verificado_at)
       VALUES ($1,$2,$3,$4,'Feriado',$5,
               $6, $7, $8, $9, ${asistencia.ok ? "now()" : "NULL"}) RETURNING id`,
      [
        user.id || null, user.email, user.fullname || user.name || null, fecha, observacion || null,
        asistencia.ok ? "verificado" : "registrado",
        asistencia.ok ? "asistencia" : null,
        asistencia.resumen,
        asistencia.ok ? "Sistema (asistencia)" : null,
      ]
    );
    await logAction({ usuario_email: user.email, modulo: "permisos", accion: asistencia.ok ? "feriado_trabajado_autoverificado" : "registrar_feriado_trabajado" });
    return getById(rows[0].id);
  } catch (e) {
    if (e.code === "23505") throw httpError(409, "Ya registraste ese feriado.");
    throw e;
  }
}

async function getById(id) {
  const { rows } = await db.query(`${SELECT_SQL} WHERE c.id = $1`, [id]);
  return rows[0] || null;
}

async function listarMios({ user }) {
  const { rows } = await db.query(`${SELECT_SQL} WHERE c.user_email = $1 ORDER BY c.fecha_feriado DESC`, [user.email]);
  return {
    data: rows,
    saldo: rows.filter((r) => r.estado_efectivo === "disponible").length,
  };
}

async function listarPendientes() {
  const { rows } = await db.query(`${SELECT_SQL} WHERE c.estado = 'registrado' ORDER BY c.created_at ASC`);
  return rows;
}

async function historial({ estado, email }) {
  const params = [];
  const where = [];
  if (email) { params.push(email); where.push(`c.user_email = $${params.length}`); }
  const { rows } = await db.query(
    `SELECT * FROM (${SELECT_SQL} ${where.length ? "WHERE " + where.join(" AND ") : ""}) x
      ${estado ? `WHERE x.estado_efectivo = $${params.push(estado)}` : ""}
      ORDER BY x.fecha_feriado DESC LIMIT 500`,
    params
  );
  return rows;
}

async function verificar({ id, user, aprobar, motivo }) {
  if (!aprobar && !String(motivo || "").trim()) throw httpError(400, "Indica el motivo del rechazo.");
  const { rows } = await db.query(
    `UPDATE ${T}
        SET estado = $2, verificado_por = $3, verificado_at = now(), updated_at = now(), verificacion_origen = 'talento_humano',
            motivo_rechazo = $4
      WHERE id = $1 AND estado = 'registrado' RETURNING id`,
    [id, aprobar ? "verificado" : "rechazado", user.email, aprobar ? null : String(motivo).trim()]
  );
  if (!rows[0]) throw httpError(404, "Registro no encontrado o ya revisado.");
  await logAction({ usuario_email: user.email, modulo: "permisos", accion: aprobar ? "verificar_feriado_trabajado" : "rechazar_feriado_trabajado" });
  return getById(id);
}

// ── Enlaces con permisos.service ─────────────────────────────────────────────
async function assertDisponible({ compensatorioId, userEmail }) {
  const { rows } = await db.query(`${SELECT_SQL} WHERE c.id = $1 AND c.user_email = $2`, [Number(compensatorioId) || 0, userEmail]);
  if (!rows[0] || rows[0].estado_efectivo !== "disponible") {
    throw httpError(400, "El día compensatorio no está disponible (debe estar verificado por Talento Humano y sin usar).");
  }
}

// Reserva atómica: solo toma el crédito si sigue disponible.
async function reservar({ compensatorioId, solicitudId, userEmail }) {
  const { rowCount } = await db.query(
    `UPDATE ${T} c SET solicitud_id = $2, updated_at = now()
      WHERE c.id = $1 AND c.user_email = $3 AND c.estado = 'verificado'
        AND (c.solicitud_id IS NULL
             OR EXISTS (SELECT 1 FROM permisos_vacaciones p WHERE p.id = c.solicitud_id AND p.status IN ('rejected','cancelled')))`,
    [compensatorioId, solicitudId, userEmail]
  );
  return rowCount === 1;
}

module.exports = { registrar, listarMios, listarPendientes, historial, verificar, assertDisponible, reservar };
