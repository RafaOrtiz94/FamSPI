const db = require("../../../config/db");
const { DEFINITIONS } = require("./definitions");

/**
 * Registros comunes de Calidad: valida contra la definicion del procedimiento,
 * guarda en calidad_registros y deja historial de cada cambio de estado.
 */

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

const getKind = (moduleCode, kind) => {
  const def = DEFINITIONS[String(moduleCode || "").toUpperCase()];
  if (!def) throw httpError(404, "Ese procedimiento no existe.", "CALIDAD_MODULE_NOT_FOUND");
  const k = def.kinds[kind];
  if (!k) throw httpError(404, "Ese tipo de registro no existe en el procedimiento.", "CALIDAD_KIND_NOT_FOUND");
  return { def, k };
};

const getDefinition = (moduleCode) => {
  const def = DEFINITIONS[String(moduleCode || "").toUpperCase()];
  if (!def) throw httpError(404, "Ese procedimiento no existe.", "CALIDAD_MODULE_NOT_FOUND");
  return def;
};

const isBlank = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

// Devuelve { data, parentId } limpio o lanza 400 con el primer error en español.
const validate = (k, body = {}) => {
  const data = {};
  let parentId = null;
  for (const f of k.fields) {
    const raw = body[f.name];
    if (isBlank(raw) || (f.type === "checkbox" && raw === undefined)) {
      if (f.required) throw httpError(400, `Falta «${f.label}».`, "CALIDAD_FIELD_REQUIRED");
      continue;
    }
    let v = raw;
    switch (f.type) {
      case "parent":
        v = Number(raw);
        if (!Number.isInteger(v) || v <= 0) throw httpError(400, `«${f.label}» no es válido.`, "CALIDAD_FIELD_INVALID");
        parentId = v;
        continue;
      case "number":
        v = Number(raw);
        if (!Number.isFinite(v)) throw httpError(400, `«${f.label}» debe ser un número.`, "CALIDAD_FIELD_INVALID");
        if (v < (f.min ?? 0)) throw httpError(400, f.min === undefined ? `«${f.label}» debe ser un número positivo.` : `«${f.label}» no puede ser menor que ${f.min}.`, "CALIDAD_FIELD_INVALID");
        break;
      case "date":
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(raw)) || Number.isNaN(new Date(raw).getTime())) throw httpError(400, `«${f.label}» no es una fecha válida.`, "CALIDAD_FIELD_INVALID");
        v = String(raw);
        break;
      case "time":
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw))) throw httpError(400, `«${f.label}» no es una hora válida (HH:MM).`, "CALIDAD_FIELD_INVALID");
        v = String(raw);
        break;
      case "select":
        if (!f.options.some((o) => o.value === raw)) throw httpError(400, `«${f.label}» tiene un valor que no está permitido.`, "CALIDAD_FIELD_INVALID");
        break;
      case "url":
        if (!/^https?:\/\/\S+$/i.test(String(raw))) throw httpError(400, `«${f.label}» debe ser un enlace que empiece por https://`, "CALIDAD_FIELD_INVALID");
        v = String(raw).trim();
        break;
      case "checkbox":
        v = raw === true || raw === "true";
        break;
      default:
        v = String(raw).trim();
        if (v.length > (f.max || 4000)) throw httpError(400, `«${f.label}» es demasiado largo.`, "CALIDAD_FIELD_TOO_LONG");
    }
    data[f.name] = v;
  }
  return { data, parentId };
};

const list = async (moduleCode, kind, { parentId } = {}) => {
  const { def } = getKind(moduleCode, kind);
  const values = [def.code, kind];
  let extra = "";
  if (parentId) {
    values.push(Number(parentId));
    extra = ` AND r.parent_id = $${values.length}`;
  }
  const { rows } = await db.query(
    `SELECT r.id, r.kind, r.parent_id, r.status, r.data, r.created_by_email, r.created_at, r.updated_at,
            p.data AS parent_data, p.status AS parent_status
       FROM public.calidad_registros r
       LEFT JOIN public.calidad_registros p ON p.id = r.parent_id
      WHERE r.module_code = $1 AND r.kind = $2 AND r.deleted_at IS NULL${extra}
      ORDER BY r.created_at DESC
      LIMIT 500`,
    values,
  );
  return rows;
};

// Fecha local de Ecuador (el servidor corre en UTC).
const localToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });

// Codigo secuencial del procedimiento (p. ej. AC2026001, 20261201). Se bloquea por modulo+tipo para no repetir.
const nextCode = async (client, moduleCode, kind, sequence, data) => {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`calidad:${moduleCode}:${kind}`]);
  const prefix = sequence.prefix(data, localToday());
  const { rows } = await client.query(
    `SELECT COALESCE(MAX(NULLIF(SUBSTRING(data->>'codigo' FROM $4::int), '')::int), 0) AS n
       FROM public.calidad_registros
      WHERE module_code = $1 AND kind = $2 AND data->>'codigo' LIKE $3 AND data->>'codigo' ~ ('^' || $5 || '[0-9]+$')`,
    [moduleCode, kind, `${prefix}%`, prefix.length + 1, prefix],
  );
  return `${prefix}${String(Number(rows[0].n) + 1).padStart(sequence.digits || 3, "0")}`;
};

const create = async (moduleCode, kind, body, user) => {
  const { def, k } = getKind(moduleCode, kind);
  const { data, parentId } = validate(k, body);
  if (k.parentKind) {
    if (!parentId) throw httpError(400, "Falta el registro al que pertenece.", "CALIDAD_PARENT_REQUIRED");
    const { rows } = await db.query(
      "SELECT id FROM public.calidad_registros WHERE id = $1 AND module_code = $2 AND kind = $3 AND deleted_at IS NULL",
      [parentId, def.code, k.parentKind],
    );
    if (!rows.length) throw httpError(400, "El registro al que pertenece no existe.", "CALIDAD_PARENT_NOT_FOUND");
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    if (k.sequence) data.codigo = await nextCode(client, def.code, kind, k.sequence, data);
    const initialStatus = (k.initialFrom && k.initialFrom(data)) || k.initial;
    const { rows } = await client.query(
      `INSERT INTO public.calidad_registros (module_code, kind, parent_id, status, data, created_by, created_by_email, updated_by_email)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $7) RETURNING *`,
      [def.code, kind, parentId, initialStatus, JSON.stringify(data), user?.id || null, user?.email || null],
    );
    await client.query(
      "INSERT INTO public.calidad_registros_historial (registro_id, from_status, to_status, note, actor_id, actor_email) VALUES ($1, NULL, $2, 'Registro creado', $3, $4)",
      [rows[0].id, initialStatus, user?.id || null, user?.email || null],
    );
    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
};

const transition = async (moduleCode, kind, id, { toStatus, note } = {}, user) => {
  const { def, k } = getKind(moduleCode, kind);
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      "SELECT * FROM public.calidad_registros WHERE id = $1 AND module_code = $2 AND kind = $3 AND deleted_at IS NULL FOR UPDATE",
      [Number(id), def.code, kind],
    );
    const current = rows[0];
    if (!current) throw httpError(404, "El registro no existe.", "CALIDAD_RECORD_NOT_FOUND");
    const action = (k.actions[current.status] || []).find((a) => a.to === toStatus);
    if (!action) throw httpError(409, "Ese cambio de estado no está permitido desde el estado actual.", "CALIDAD_TRANSITION_NOT_ALLOWED");
    const cleanNote = isBlank(note) ? null : String(note).trim().slice(0, 4000);
    if (action.noteRequired && !cleanNote) throw httpError(400, `Falta «${action.noteLabel || "el motivo"}».`, "CALIDAD_NOTE_REQUIRED");
    const { rows: updated } = await client.query(
      "UPDATE public.calidad_registros SET status = $2, updated_at = NOW(), updated_by_email = $3 WHERE id = $1 RETURNING *",
      [current.id, toStatus, user?.email || null],
    );
    await client.query(
      "INSERT INTO public.calidad_registros_historial (registro_id, from_status, to_status, note, actor_id, actor_email) VALUES ($1, $2, $3, $4, $5, $6)",
      [current.id, current.status, toStatus, cleanNote, user?.id || null, user?.email || null],
    );
    await client.query("COMMIT");
    return updated[0];
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
};

// Completa o corrige los datos mientras el registro siga abierto (estado con acciones).
const update = async (moduleCode, kind, id, body, user) => {
  const { def, k } = getKind(moduleCode, kind);
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      "SELECT * FROM public.calidad_registros WHERE id = $1 AND module_code = $2 AND kind = $3 AND deleted_at IS NULL FOR UPDATE",
      [Number(id), def.code, kind],
    );
    const current = rows[0];
    if (!current) throw httpError(404, "El registro no existe.", "CALIDAD_RECORD_NOT_FOUND");
    if (!(k.actions[current.status] || []).length) throw httpError(409, "El registro ya está cerrado y no se puede modificar.", "CALIDAD_RECORD_CLOSED");
    const merged = { ...current.data, ...(current.parent_id ? { parent_id: current.parent_id } : {}), ...body };
    const { data, parentId } = validate(k, merged);
    if (current.data.codigo) data.codigo = current.data.codigo;
    const changed = Object.keys(data).filter((key) => JSON.stringify(data[key]) !== JSON.stringify(current.data[key]));
    const { rows: updated } = await client.query(
      "UPDATE public.calidad_registros SET data = $2::jsonb, parent_id = $3, updated_at = NOW(), updated_by_email = $4 WHERE id = $1 RETURNING *",
      [current.id, JSON.stringify(data), parentId || current.parent_id, user?.email || null],
    );
    if (changed.length) {
      const labels = changed.map((key) => k.fields.find((f) => f.name === key)?.label || key).join(", ");
      await client.query(
        "INSERT INTO public.calidad_registros_historial (registro_id, from_status, to_status, note, actor_id, actor_email) VALUES ($1, $2, $2, $3, $4, $5)",
        [current.id, current.status, `Datos actualizados: ${labels}`.slice(0, 4000), user?.id || null, user?.email || null],
      );
    }
    await client.query("COMMIT");
    return updated[0];
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
};

const history = async (moduleCode, kind, id) => {
  const { def } = getKind(moduleCode, kind);
  const { rows } = await db.query(
    `SELECT h.from_status, h.to_status, h.note, h.actor_email, h.created_at
       FROM public.calidad_registros_historial h
       JOIN public.calidad_registros r ON r.id = h.registro_id
      WHERE r.id = $1 AND r.module_code = $2 AND r.kind = $3
      ORDER BY h.created_at`,
    [Number(id), def.code, kind],
  );
  return rows;
};

module.exports = { getDefinition, list, create, transition, update, history, validate };
