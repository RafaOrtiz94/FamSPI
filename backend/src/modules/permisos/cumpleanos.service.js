// Día libre por cumpleaños (Permisos y Vacaciones).
// Flujo: el beneficio se habilita solo si la ficha del colaborador tiene fecha de nacimiento.
// El colaborador sube la evidencia de coordinación y elige el día; el canje crea un permiso
// aprobado (tipo_permiso='cumpleanos') en permisos_vacaciones, así Asistencia, reportes y
// calendario lo tratan como cualquier permiso aprobado (sin marcaciones inventadas).
// La tarjeta con QR sigue existiendo: lleva al colaborador a su pantalla de Permisos.
const crypto = require("crypto");
const db = require("../../config/db");
const logger = require("../../config/logger");
const { logAction } = require("../../utils/audit");
const { createTimeOffEvent, cancelTimeOffEvent } = require("../../utils/calendar");
const { ensureFolderPath, uploadFileToDrive } = require("../../utils/drive");
const { sendMail } = require("../../utils/mailer");
const { getHolidaysForYear } = require("../security/security.holidays.ec");

const TZ = "America/Guayaquil";
const T = "attendance_birthday_day_off_benefits";
const GENERAL_UNAVAILABILITY_EMAILS = String(process.env.TIMEOFF_GENERAL_NOTIFY_EMAILS || "general@fam-project.com")
  .split(",")
  .map((v) => String(v || "").trim().toLowerCase())
  .filter(Boolean);
const FOLDER_ROOT =
  String(
    process.env.ATTENDANCE_DRIVE_FOLDER_ID ||
      process.env.GOOGLE_DRIVE_ATTENDANCE_FOLDER_ID ||
      process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID ||
      process.env.DRIVE_ROOT_FOLDER_ID ||
      ""
  ).trim() || null;
const EVIDENCE_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"]);

// Mismos roles que pueden ver el panel de Talento Humano (gerencia incluida).
const ADMIN_ROLES = new Set([
  "talento_humano", "jefe_talento_humano", "jefe_de_talento_humano", "analista_talento_humano",
  "asistente_talento_humano", "auxiliar_talento_humano", "rh", "rrhh",
  "gerencia", "gerencia_general", "admin", "administrador",
]);

const STATUS = Object.freeze({
  QR: "qr_generated",
  EVIDENCE: "evidence_uploaded",
  REDEEMED: "redeemed",
  EXPIRED: "expired",
  CANCELLED: "cancelled",
});
const OPEN_STATUSES = [STATUS.QR, STATUS.EVIDENCE];

const norm = (v) => String(v || "").trim().toLowerCase().replace(/[\s-]+/g, "_");

function isBirthdayAdmin(user = {}) {
  return [user.role, user.scope, user.role_name, user.rol, ...(user.roles || []), ...(user.scopes || []), ...(user.extra_roles || [])]
    .map(norm)
    .some((r) => ADMIN_ROLES.has(r));
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });

// pg devuelve DATE como Date a medianoche en la zona del proceso: se lee con getters locales
// para no correr el día (en Cloud Run el proceso está en UTC).
function toIso(value) {
  if (!value) return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// La ficha guarda la fecha como AAAA-MM-DD; se acepta también DD/MM/AAAA.
function parseBirthDate(raw) {
  const s = String(raw || "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return { iso: `${m[1]}-${m[2]}-${m[3]}`, month: Number(m[2]), day: Number(m[3]) };
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    const [dd, mm, yyyy] = [m[1].padStart(2, "0"), m[2].padStart(2, "0"), m[3]];
    return { iso: `${yyyy}-${mm}-${dd}`, month: Number(mm), day: Number(dd) };
  }
  return null;
}

// 29 de febrero en año no bisiesto => 28 de febrero.
function birthdayIn(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1) d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Vigencia: desde el cumpleaños hasta la víspera del siguiente.
function resolveCycle(birth, today = todayIso()) {
  const year = Number(today.slice(0, 4));
  const thisYear = birthdayIn(year, birth.month, birth.day);
  const startYear = today < thisYear ? year - 1 : year;
  const cycleStart = birthdayIn(startYear, birth.month, birth.day);
  const nextBirthday = birthdayIn(startYear + 1, birth.month, birth.day);
  return { cycleStart, cycleEnd: addDays(nextBirthday, -1), nextBirthday };
}

const isWeekend = (iso) => [0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay());
const isHoliday = (iso) => {
  const list = getHolidaysForYear(Number(iso.slice(0, 4)));
  return Array.isArray(list) && list.includes(iso);
};

function qrUrl(token) {
  const base = String(process.env.APP_FRONTEND_URL || process.env.FRONTEND_URL || "").replace(/\/$/, "");
  return token ? `${base}/cumpleanos/canje/${token}` : null;
}

function summarize(row, extra = {}) {
  const status = String(row?.status || STATUS.QR).toLowerCase();
  const open = OPEN_STATUSES.includes(status);
  const evidence = Array.isArray(row?.coordination_evidence_drive_urls) ? row.coordination_evidence_drive_urls.filter(Boolean) : [];
  const redeemDate = toIso(row?.redeem_date);
  return {
    id: row?.id || null,
    user_id: row?.user_id || null,
    user_email: row?.user_email || null,
    user_fullname: row?.user_fullname || null,
    birth_date: toIso(row?.birth_date),
    cycle_start: toIso(row?.cycle_start),
    cycle_end: toIso(row?.cycle_end),
    status,
    qr_token: row?.qr_token || null,
    qr_url: qrUrl(row?.qr_token),
    qr_generated_at: row?.qr_generated_at || null,
    coordination_evidence_urls: evidence,
    coordination_uploaded_at: row?.coordination_uploaded_at || null,
    redeem_date: redeemDate,
    redeemed_at: row?.redeemed_at || null,
    solicitud_id: row?.solicitud_id || null,
    can_upload_evidence: open,
    can_redeem: open && evidence.length > 0,
    can_cancel: status === STATUS.REDEEMED && !!redeemDate && redeemDate > todayIso(),
    ...extra,
  };
}

async function getProfile(userId) {
  const { rows } = await db.query(
    `SELECT u.id AS user_id, LOWER(COALESCE(u.email, '')) AS user_email,
            COALESCE(NULLIF(u.fullname, ''), NULLIF(u.name, ''), u.email) AS user_fullname,
            cp.profile->'personal'->>'fecha_nacimiento' AS birth_date
       FROM users u
       LEFT JOIN collaborator_profiles cp ON cp.user_id = u.id
      WHERE u.id = $1`,
    [Number(userId)]
  );
  if (!rows[0]) throw httpError(404, "Colaborador no encontrado.");
  return rows[0];
}

async function expireIfNeeded(row) {
  if (!row || !OPEN_STATUSES.includes(row.status) || todayIso() <= toIso(row.cycle_end)) return row;
  const { rows } = await db.query(`UPDATE ${T} SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *`, [row.id, STATUS.EXPIRED]);
  return rows[0] || row;
}

// Beneficio del ciclo vigente; se crea solo (con su QR) en cuanto la ficha tiene fecha de nacimiento.
async function loadCurrent(userId) {
  const profile = await getProfile(userId);
  const birth = parseBirthDate(profile.birth_date);
  if (!birth) return { profile, row: null };
  const cycle = resolveCycle(birth);
  await db.query(
    `INSERT INTO ${T} (user_id, user_email, user_fullname, birth_date, cycle_start, cycle_end, qr_token, status)
     VALUES ($1, $2, $3, $4::date, $5::date, $6::date, $7, $8)
     ON CONFLICT (user_id, cycle_start) DO NOTHING`,
    [profile.user_id, profile.user_email, profile.user_fullname, birth.iso, cycle.cycleStart, cycle.cycleEnd,
      crypto.randomBytes(24).toString("hex"), STATUS.QR]
  );
  const { rows } = await db.query(`SELECT * FROM ${T} WHERE user_id = $1 AND cycle_start = $2::date`, [profile.user_id, cycle.cycleStart]);
  return { profile, row: await expireIfNeeded(rows[0]), nextBirthday: cycle.nextBirthday };
}

async function getSummary(userId) {
  const { profile, row, nextBirthday } = await loadCurrent(userId);
  if (!row) {
    return {
      user_id: profile.user_id,
      user_email: profile.user_email,
      user_fullname: profile.user_fullname,
      status: "sin_fecha_nacimiento",
      coordination_evidence_urls: [],
      can_upload_evidence: false,
      can_redeem: false,
      can_cancel: false,
    };
  }
  return summarize(row, { next_birthday: nextBirthday });
}

async function uploadEvidence({ userId, actor, files = [] }) {
  if (!files.length) throw httpError(400, "Adjunta al menos un archivo de la coordinación.");
  if (files.some((f) => !EVIDENCE_MIME.has(String(f?.mimetype || "").toLowerCase()))) {
    throw httpError(400, "Solo se aceptan imágenes o PDF como evidencia.");
  }
  if (!FOLDER_ROOT) throw httpError(503, "No hay carpeta de Drive configurada para guardar la evidencia. Avisa a TI.");
  const { row } = await loadCurrent(userId);
  if (!row) throw httpError(400, "Tu ficha no tiene fecha de nacimiento. Pide a Talento Humano que la registre.");
  if (!OPEN_STATUSES.includes(row.status)) throw httpError(400, "Este beneficio ya no admite evidencias.");

  const folder = await ensureFolderPath(["Permisos", "Día libre por cumpleaños", toIso(row.cycle_start), row.user_email], FOLDER_ROOT);
  const uploaded = [];
  for (const file of files) {
    const name = `${Date.now()}-${String(file.originalname || "evidencia").replace(/[^\w.-]+/g, "_")}`;
    const f = await uploadFileToDrive(file, name, folder?.id || undefined, { makeAnyoneReader: true });
    uploaded.push({ id: f?.id || null, url: f?.webViewLink || f?.webContentLink || null });
  }
  const { rows } = await db.query(
    `UPDATE ${T}
        SET coordination_evidence_drive_urls = coordination_evidence_drive_urls || $2::text[],
            coordination_evidence_drive_ids = coordination_evidence_drive_ids || $3::text[],
            coordination_uploaded_at = NOW(), status = $4, updated_at = NOW()
      WHERE id = $1 RETURNING *`,
    [row.id, uploaded.map((u) => u.url).filter(Boolean), uploaded.map((u) => u.id).filter(Boolean), STATUS.EVIDENCE]
  );
  await logAction({ usuario_email: actor?.email, modulo: "permisos", accion: "cumpleanos_evidencia" });
  return summarize(rows[0]);
}

async function sendGeneralNotice({ name, date }) {
  if (!GENERAL_UNAVAILABILITY_EMAILS.length) return;
  await sendMail({
    to: GENERAL_UNAVAILABILITY_EMAILS,
    subject: `[SPI] Aviso general de no disponibilidad: ${name}`,
    text: `${name} tomará su día libre por cumpleaños el ${date}.`,
    html: `<p><strong>${name}</strong> tomará su <strong>día libre por cumpleaños</strong> el <strong>${date}</strong>.</p><p>Aviso para la planificación de cada área.</p>`,
    source: "permisos.cumpleanos",
  });
}

async function redeem({ userId, actor, redeemDate }) {
  const date = String(redeemDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, "Elige una fecha válida.");
  const { row } = await loadCurrent(userId);
  if (!row) throw httpError(400, "Tu ficha no tiene fecha de nacimiento. Pide a Talento Humano que la registre.");
  if (row.status === STATUS.REDEEMED) throw httpError(409, "Ya tomaste tu día libre de este año.");
  if (!OPEN_STATUSES.includes(row.status)) throw httpError(400, "Este beneficio ya venció.");
  if (!(row.coordination_evidence_drive_urls || []).length) throw httpError(400, "Primero sube la evidencia de coordinación.");
  if (date < todayIso()) throw httpError(400, "La fecha no puede ser anterior a hoy.");
  if (date < toIso(row.cycle_start) || date > toIso(row.cycle_end)) throw httpError(400, "La fecha está fuera de la vigencia del beneficio.");
  if (isWeekend(date) || isHoliday(date)) throw httpError(400, "Elige un día laborable (no fin de semana ni feriado).");

  const clash = await db.query(
    `SELECT 1 FROM permisos_vacaciones
      WHERE LOWER(user_email) = LOWER($1) AND COALESCE(status, '') NOT IN ('rejected', 'cancelled')
        AND COALESCE(fecha_inicio, fecha_inicio_hora::date) <= $2::date
        AND COALESCE(fecha_fin, fecha_fin_hora::date, fecha_inicio) >= $2::date
      LIMIT 1`,
    [row.user_email, date]
  );
  if (clash.rows[0]) throw httpError(409, "Ese día ya tienes un permiso o vacaciones registrados. Elige otra fecha.");

  // Toma atómica: evita dos canjes simultáneos del mismo beneficio.
  const claim = await db.query(
    `UPDATE ${T} SET status = $2, redeem_date = $3::date, redeemed_at = NOW(), redeemed_by_user_id = $4, updated_at = NOW()
      WHERE id = $1 AND status = ANY($5::text[]) RETURNING *`,
    [row.id, STATUS.REDEEMED, date, Number(actor?.id) || null, OPEN_STATUSES]
  );
  if (!claim.rows[0]) throw httpError(409, "El beneficio cambió mientras lo canjeabas. Actualiza la pantalla.");

  let solicitudId = null;
  try {
    const ins = await db.query(
      `INSERT INTO permisos_vacaciones (user_id, user_email, user_fullname, tipo_solicitud, tipo_permiso,
              duracion_dias, duracion_horas, fecha_inicio, fecha_fin, es_recuperable, status,
              aprobacion_final_at, aprobacion_final_por, observaciones)
       VALUES ($1, $2, $3, 'permiso', 'cumpleanos', 1, 8, $4::date, $4::date, false, 'approved',
               NOW(), 'Sistema (día libre por cumpleaños)', ARRAY[$5]::text[])
       RETURNING id`,
      [row.user_id, row.user_email, row.user_fullname, date, "Día libre por cumpleaños con evidencia de coordinación."]
    );
    solicitudId = ins.rows[0].id;
  } catch (e) {
    await db.query(`UPDATE ${T} SET status = $2, redeem_date = NULL, redeemed_at = NULL, updated_at = NOW() WHERE id = $1`, [row.id, STATUS.EVIDENCE]);
    throw e;
  }

  let calendarEvent = null;
  try {
    calendarEvent = await createTimeOffEvent({
      userEmail: row.user_email,
      summary: `Día libre por cumpleaños - ${row.user_fullname || row.user_email}`,
      description: "Día libre por cumpleaños registrado en FamSPI (Permisos y vacaciones).",
      startDate: date,
      endDate: date,
      startDateTime: new Date(`${date}T09:00:00-05:00`).toISOString(),
      endDateTime: new Date(`${date}T18:00:00-05:00`).toISOString(),
      timezone: TZ,
      reminderMinutesBefore: 1440,
    });
  } catch (e) {
    logger.warn({ err: e?.message, benefitId: row.id }, "[PERMISOS] No se pudo crear el evento de calendario del cumpleaños");
  }
  let noticeAt = null;
  try {
    await sendGeneralNotice({ name: row.user_fullname || row.user_email, date });
    noticeAt = new Date().toISOString();
  } catch (e) {
    logger.warn({ err: e?.message, benefitId: row.id }, "[PERMISOS] No se pudo enviar el aviso general del cumpleaños");
  }

  const { rows } = await db.query(
    `UPDATE ${T} SET solicitud_id = $2, calendar_event_id = $3, calendar_event_calendar_id = $4,
            general_notification_sent_at = $5, updated_at = NOW()
      WHERE id = $1 RETURNING *`,
    [row.id, solicitudId, calendarEvent?.id || null, calendarEvent?.calendarId || null, noticeAt]
  );
  await logAction({ usuario_email: actor?.email, modulo: "permisos", accion: "cumpleanos_canje" });
  return summarize(rows[0]);
}

// Solo antes del día elegido: libera el día y anula el permiso ligado.
async function cancelRedeem({ userId, actor }) {
  const { row } = await loadCurrent(userId);
  if (!row || row.status !== STATUS.REDEEMED) throw httpError(400, "No hay un día libre por cumpleaños para cancelar.");
  if (!(toIso(row.redeem_date) > todayIso())) throw httpError(400, "Solo se puede cancelar antes del día elegido.");
  if (row.solicitud_id) {
    await db.query("UPDATE permisos_vacaciones SET status = 'cancelled', updated_at = NOW() WHERE id = $1", [row.solicitud_id]);
  }
  if (row.calendar_event_id) {
    await cancelTimeOffEvent({ eventId: row.calendar_event_id, calendarId: row.calendar_event_calendar_id, userEmail: row.user_email })
      .catch((e) => logger.warn({ err: e?.message, benefitId: row.id }, "[PERMISOS] No se pudo borrar el evento de cumpleaños"));
  }
  const { rows } = await db.query(
    `UPDATE ${T} SET status = $2, redeem_date = NULL, redeemed_at = NULL, redeemed_by_user_id = NULL, solicitud_id = NULL,
            calendar_event_id = NULL, calendar_event_calendar_id = NULL, general_notification_sent_at = NULL, updated_at = NOW()
      WHERE id = $1 RETURNING *`,
    [row.id, STATUS.EVIDENCE]
  );
  await logAction({ usuario_email: actor?.email, modulo: "permisos", accion: "cumpleanos_cancelar" });
  return summarize(rows[0]);
}

// Talento Humano: nuevo QR (el impreso deja de servir).
async function regenerateQr({ userId, actor }) {
  const { row } = await loadCurrent(userId);
  if (!row) throw httpError(400, "La ficha del colaborador no tiene fecha de nacimiento.");
  const { rows } = await db.query(
    `UPDATE ${T} SET qr_token = $2, qr_generated_at = NOW(), qr_generated_by_user_id = $3, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [row.id, crypto.randomBytes(24).toString("hex"), Number(actor?.id) || null]
  );
  await logAction({ usuario_email: actor?.email, modulo: "permisos", accion: "cumpleanos_regenerar_qr" });
  return summarize(rows[0]);
}

// Talento Humano: estado de todos los colaboradores activos en su ciclo vigente.
async function listForTalento() {
  const { rows } = await db.query(
    `SELECT u.id AS user_id, LOWER(COALESCE(u.email, '')) AS user_email,
            COALESCE(NULLIF(u.fullname, ''), NULLIF(u.name, ''), u.email) AS user_fullname,
            cp.profile->'personal'->>'fecha_nacimiento' AS birth_date
       FROM users u
       LEFT JOIN collaborator_profiles cp ON cp.user_id = u.id
      WHERE u.active = true
      ORDER BY 3`
  );
  const ids = rows.map((r) => r.user_id);
  const { rows: benefits } = ids.length
    ? await db.query(`SELECT * FROM ${T} WHERE user_id = ANY($1::int[]) ORDER BY cycle_start DESC`, [ids])
    : { rows: [] };
  const today = todayIso();
  return rows.map((u) => {
    const birth = parseBirthDate(u.birth_date);
    if (!birth) return { user_id: u.user_id, user_email: u.user_email, user_fullname: u.user_fullname, status: "sin_fecha_nacimiento" };
    const cycle = resolveCycle(birth, today);
    const b = benefits.find((x) => x.user_id === u.user_id && toIso(x.cycle_start) === cycle.cycleStart);
    if (!b) {
      return {
        user_id: u.user_id, user_email: u.user_email, user_fullname: u.user_fullname,
        birth_date: birth.iso, cycle_start: cycle.cycleStart, cycle_end: cycle.cycleEnd, status: STATUS.QR, pendiente_crear: true,
      };
    }
    const s = summarize(b);
    if (OPEN_STATUSES.includes(s.status) && today > s.cycle_end) s.status = STATUS.EXPIRED;
    return s;
  });
}

// Enlace del QR: solo el dueño (o Talento Humano) puede abrirlo.
async function resolveQrToken({ token, actor }) {
  const { rows } = await db.query(`SELECT user_id FROM ${T} WHERE qr_token = $1`, [String(token || "").trim()]);
  if (!rows[0]) throw httpError(404, "Esta tarjeta ya no es válida. Pide una nueva a Talento Humano.");
  if (Number(rows[0].user_id) !== Number(actor?.id) && !isBirthdayAdmin(actor)) {
    throw httpError(403, "Esta tarjeta pertenece a otro colaborador.");
  }
  return { user_id: rows[0].user_id, own: Number(rows[0].user_id) === Number(actor?.id) };
}

module.exports = {
  STATUS,
  isBirthdayAdmin,
  resolveCycle,
  parseBirthDate,
  getSummary,
  uploadEvidence,
  redeem,
  cancelRedeem,
  regenerateQr,
  listForTalento,
  resolveQrToken,
};
