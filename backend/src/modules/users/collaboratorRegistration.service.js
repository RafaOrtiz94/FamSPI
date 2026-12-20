// Registro como colaborador de un usuario que entró a SPI sin pasar por la
// contratación (primer login con Google). TI registra lo básico; TH completa
// la ficha. Cargo, área y departamento salen del organigrama (mig 381).
const db = require("../../config/db");
const logger = require("../../config/logger");
const notificationManager = require("../notifications/notificationManager");
const { upsertCollaboratorProfile } = require("../collaborators/collaborators.service");

const TI_ROLES = ["ti", "jefe_ti"];
const TH_ROLES = ["talento_humano", "jefe_talento_humano"];
const USERS_PATH = "/dashboard/talento-humano/usuarios?ficha=sin";

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function usersByRoles(roles) {
  const { rows } = await db.query(
    "SELECT id FROM users WHERE active = true AND (LOWER(role) = ANY($1::text[]) OR COALESCE(extra_roles, '{}'::text[]) && $1::text[])",
    [roles]
  );
  return rows.map((row) => row.id);
}

async function notify(roles, { title, message, path, source }) {
  const ids = await usersByRoles(roles);
  await Promise.all(
    ids.map((userId) =>
      notificationManager.sendNotificationSafe({
        userId,
        customTitle: title,
        customMessage: message,
        type: "task",
        priority: 2,
        email: true,
        chat: false,
        source,
        data: { target_path: path, cta_label: "Abrir" },
      })
    )
  );
}

// Primer login: avisa a TI. Nunca bloquea el login.
function notifyNewLoginToTi(user) {
  const label = user?.fullname || user?.email || "Un usuario";
  notify(TI_ROLES, {
    title: "Nuevo usuario por registrar",
    message: `${label} (${user?.email || "sin correo"}) inició sesión por primera vez en SPI. Regístralo como colaborador y asígnale su rol.`,
    path: USERS_PATH,
    source: "users_first_login",
  }).catch((err) => logger.warn({ err: err.message }, "[users] aviso de primer login falló"));
}

const clean = (v, max = 200) => String(v ?? "").trim().slice(0, max);

async function registerCollaborator({ userId, body = {}, actor = {} }) {
  const cedula = clean(body.cedula, 20).replace(/\s+/g, "");
  const nombres = clean(body.nombres).toUpperCase();
  const apellidos = clean(body.apellidos).toUpperCase();
  const positionId = Number(body.position_id);
  const fechaIngreso = clean(body.fecha_ingreso, 10);
  const tipoContrato = clean(body.tipo_contrato, 80).toUpperCase();
  const role = clean(body.role, 60);

  if (!/^[0-9A-Za-z]{6,15}$/.test(cedula)) throw httpError(400, "Cédula o documento de identidad inválido.");
  if (!nombres || !apellidos) throw httpError(400, "Nombres y apellidos son obligatorios.");
  if (!Number.isInteger(positionId) || positionId <= 0) throw httpError(400, "Selecciona el cargo del organigrama.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaIngreso)) throw httpError(400, "Fecha de ingreso inválida.");
  if (!tipoContrato) throw httpError(400, "Selecciona el tipo de contrato.");
  if (!role || role === "pendiente") throw httpError(400, "Asigna el rol del sistema.");

  const { rows: [user] } = await db.query(
    `SELECT u.id, u.email, u.fullname, EXISTS (SELECT 1 FROM collaborator_profiles cp WHERE cp.user_id = u.id) AS has_profile
       FROM users u WHERE u.id = $1`,
    [userId]
  );
  if (!user) throw httpError(404, "Usuario no encontrado.");
  if (user.has_profile) throw httpError(409, "Este usuario ya tiene ficha de colaborador. Talento Humano la gestiona.");

  const { rows: [position] } = await db.query("SELECT id, title FROM org_positions WHERE id = $1", [positionId]);
  if (!position) throw httpError(400, "El cargo no existe en el organigrama.");

  const { rows: dup } = await db.query(
    "SELECT user_id FROM collaborator_profiles WHERE REPLACE(profile->'personal'->>'cedula', ' ', '') = $1 AND user_id <> $2 LIMIT 1",
    [cedula, userId]
  );
  if (dup[0]) throw httpError(409, "Esa cédula ya pertenece a otro colaborador.");

  const fullname = `${nombres} ${apellidos}`;
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    await client.query(
      "UPDATE users SET role = $2, fullname = $3, active = true, updated_at = NOW() WHERE id = $1",
      [userId, role, fullname]
    );
    await client.query(
      `INSERT INTO org_position_holders (position_id, user_id, display_name, sort)
       SELECT $1, $2, $3, COALESCE(MAX(sort), -1) + 1 FROM org_position_holders WHERE position_id = $1
       AND NOT EXISTS (SELECT 1 FROM org_position_holders WHERE position_id = $1 AND user_id = $2)`,
      [positionId, userId, fullname]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  await upsertCollaboratorProfile(
    userId,
    {
      personal: { cedula, nombres, apellidos },
      laboral: {
        fecha_ingreso: fechaIngreso,
        tipo_contrato: tipoContrato,
        estatus_empleado: "ACTIVO",
        email_famproject: user.email,
      },
    },
    actor?.id || null
  );

  // Alinea departamento + laboral.area/cargo desde el organigrama.
  await db.query("SELECT public.sync_departments_from_org()").catch((err) =>
    logger.warn({ err: err.message }, "[users] sync_departments_from_org falló"));

  notify(TH_ROLES, {
    title: "Completa la ficha del nuevo colaborador",
    message: `TI registró a ${fullname} como ${position.title}. Completa sus datos personales y documentos.`,
    path: `/dashboard/talento-humano/colaboradores/${userId}`,
    source: "users_register_collaborator",
  }).catch((err) => logger.warn({ err: err.message }, "[users] aviso a TH falló"));

  return { id: userId, fullname, role, position: position.title };
}

module.exports = { notifyNewLoginToTi, registerCollaborator };
