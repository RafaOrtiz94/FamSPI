// Estructura de la compañía: lectura para todos; edición para Talento Humano y gerencia (guard en rutas).
const { Readable } = require("stream");
const db = require("../../config/db");
const { drive } = require("../../config/google");
const { ensureFolder } = require("../../utils/drive");

const COUNTRIES = new Set(["ec", "pe", "both"]);

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const clean = (v, max = 2000) => {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
};

// Misma regla que Mi Perfil: miniatura de Drive si hay id; si no, la URL guardada.
const avatarOf = (row) => {
  if (row.avatar_drive_id) return `https://drive.google.com/thumbnail?id=${row.avatar_drive_id}&sz=w300`;
  const m = String(row.avatar_url || "").match(/\/d\/([^/?]+)/);
  if (m) return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w300`;
  return row.avatar_url || null;
};

async function getStructure() {
  const [areas, positions, holders, links] = await Promise.all([
    db.query("SELECT id, code, name, name_es, color, sort FROM org_areas ORDER BY sort, id"),
    db.query(
      `SELECT id, area_id, parent_id, title, title_es, country, mission, functions, scope,
              profile_doc_url, profile_doc_name, profile_doc_uploaded_at, sort
         FROM org_positions ORDER BY sort, id`
    ),
    db.query(
      `SELECT h.id, h.position_id, h.user_id, h.display_name, h.sort,
              u.fullname, u.email, p.avatar_url, p.avatar_drive_id
         FROM org_position_holders h
         LEFT JOIN users u ON u.id = h.user_id
         LEFT JOIN user_profile p ON p.user_id = h.user_id
        ORDER BY h.position_id, h.sort, h.id`
    ),
    db.query("SELECT id, from_position_id, to_position_id, description FROM org_comm_links ORDER BY id"),
  ]);
  const byPosition = new Map();
  holders.rows.forEach((h) => {
    const list = byPosition.get(h.position_id) || [];
    list.push({ id: h.id, user_id: h.user_id, name: h.display_name, email: h.email || null, avatar_url: avatarOf(h) });
    byPosition.set(h.position_id, list);
  });
  return {
    areas: areas.rows,
    positions: positions.rows.map((p) => ({ ...p, holders: byPosition.get(p.id) || [] })),
    links: links.rows,
  };
}

async function listUsers() {
  const { rows } = await db.query(
    `SELECT id, fullname, email, role FROM users
      WHERE fullname IS NOT NULL AND email NOT LIKE 'prueba.%'
      ORDER BY fullname`
  );
  return rows;
}

// Evita ciclos: el nuevo jefe no puede ser el propio cargo ni alguien que le reporta.
async function assertParentValid(positionId, parentId) {
  if (!parentId) return;
  if (positionId && Number(parentId) === Number(positionId)) throw httpError(400, "Un cargo no puede reportarse a sí mismo.");
  const { rows } = await db.query("SELECT id FROM org_positions WHERE id = $1", [parentId]);
  if (!rows[0]) throw httpError(400, "El cargo al que reporta no existe.");
  if (!positionId) return;
  const { rows: cyc } = await db.query(
    `WITH RECURSIVE down AS (
       SELECT id FROM org_positions WHERE parent_id = $1
       UNION SELECT p.id FROM org_positions p JOIN down d ON p.parent_id = d.id)
     SELECT 1 FROM down WHERE id = $2 LIMIT 1`,
    [positionId, parentId]
  );
  if (cyc[0]) throw httpError(400, "No puede reportar a alguien de su propio equipo.");
}

function normalizePosition(body) {
  const title = clean(body.title, 200);
  if (!title) throw httpError(400, "El nombre oficial del cargo es obligatorio.");
  const country = String(body.country || "ec");
  if (!COUNTRIES.has(country)) throw httpError(400, "País inválido.");
  const functions = (Array.isArray(body.functions) ? body.functions : String(body.functions || "").split("\n"))
    .map((f) => String(f).trim()).filter(Boolean).slice(0, 40).map((f) => f.slice(0, 400));
  return {
    title,
    title_es: clean(body.title_es, 200),
    area_id: body.area_id ? Number(body.area_id) : null,
    parent_id: body.parent_id ? Number(body.parent_id) : null,
    country,
    mission: clean(body.mission, 2000),
    scope: clean(body.scope, 2000),
    functions,
  };
}

async function saveHolders(client, positionId, holders) {
  if (!Array.isArray(holders)) return;
  await client.query("DELETE FROM org_position_holders WHERE position_id = $1", [positionId]);
  const seen = new Set();
  let sort = 0;
  for (const h of holders.slice(0, 20)) {
    const userId = h?.user_id ? Number(h.user_id) : null;
    let name = clean(h?.name, 200);
    if (userId) {
      if (seen.has(userId)) continue;
      seen.add(userId);
      if (!name) {
        const { rows } = await client.query("SELECT fullname FROM users WHERE id = $1", [userId]);
        name = rows[0]?.fullname || null;
      }
    }
    if (!name) continue;
    await client.query(
      "INSERT INTO org_position_holders (position_id, user_id, display_name, sort) VALUES ($1,$2,$3,$4)",
      [positionId, userId, name, sort++]
    );
  }
}

async function withTx(fn) {
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function createPosition(body) {
  const p = normalizePosition(body);
  if (!p.parent_id) throw httpError(400, "Indica a qué cargo reporta.");
  await assertParentValid(null, p.parent_id);
  const id = await withTx(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO org_positions (title, title_es, area_id, parent_id, country, mission, scope, functions, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,
               (SELECT COALESCE(MAX(sort),0)+1 FROM org_positions WHERE parent_id = $4)) RETURNING id`,
      [p.title, p.title_es, p.area_id, p.parent_id, p.country, p.mission, p.scope, p.functions]
    );
    await saveHolders(client, rows[0].id, body.holders);
    return rows[0].id;
  });
  return { id };
}

async function updatePosition(id, body) {
  const { rows: cur } = await db.query("SELECT id, parent_id FROM org_positions WHERE id = $1", [id]);
  if (!cur[0]) throw httpError(404, "Cargo no encontrado.");
  const p = normalizePosition(body);
  // El cargo raíz (CEO) se queda sin jefe; el resto debe reportar a alguien.
  if (cur[0].parent_id && !p.parent_id) throw httpError(400, "Indica a qué cargo reporta.");
  if (!cur[0].parent_id) p.parent_id = null;
  await assertParentValid(id, p.parent_id);
  await withTx(async (client) => {
    await client.query(
      `UPDATE org_positions SET title=$2, title_es=$3, area_id=$4, parent_id=$5, country=$6,
              mission=$7, scope=$8, functions=$9, updated_at=now() WHERE id=$1`,
      [id, p.title, p.title_es, p.area_id, p.parent_id, p.country, p.mission, p.scope, p.functions]
    );
    await saveHolders(client, id, body.holders);
  });
  return { id };
}

async function deletePosition(id) {
  const { rows } = await db.query("SELECT parent_id, (SELECT count(*) FROM org_positions c WHERE c.parent_id = $1)::int AS kids FROM org_positions WHERE id = $1", [id]);
  if (!rows[0]) throw httpError(404, "Cargo no encontrado.");
  if (!rows[0].parent_id) throw httpError(400, "El cargo principal no se puede eliminar.");
  if (rows[0].kids) throw httpError(409, "Este cargo tiene personas a cargo. Reasígnalas a otro cargo antes de eliminarlo.");
  await db.query("DELETE FROM org_positions WHERE id = $1", [id]);
  return { id };
}

async function saveArea(id, body) {
  const name = clean(body.name, 120);
  if (!name) throw httpError(400, "El nombre del área es obligatorio.");
  const color = /^#[0-9a-f]{6}$/i.test(String(body.color || "")) ? body.color : "#2563eb";
  if (id) {
    const { rowCount } = await db.query("UPDATE org_areas SET name=$2, name_es=$3, color=$4, updated_at=now() WHERE id=$1", [id, name, clean(body.name_es, 120), color]);
    if (!rowCount) throw httpError(404, "Área no encontrada.");
    return { id };
  }
  const { rows } = await db.query(
    "INSERT INTO org_areas (name, name_es, color, sort) VALUES ($1,$2,$3,(SELECT COALESCE(MAX(sort),0)+1 FROM org_areas)) RETURNING id",
    [name, clean(body.name_es, 120), color]
  );
  return { id: rows[0].id };
}

async function createLink(body, user) {
  const a = Number(body.from_position_id), b = Number(body.to_position_id);
  if (!a || !b || a === b) throw httpError(400, "Elige dos cargos distintos.");
  try {
    const { rows } = await db.query(
      "INSERT INTO org_comm_links (from_position_id, to_position_id, description, created_by) VALUES ($1,$2,$3,$4) RETURNING id",
      [a, b, clean(body.description, 300), user?.email || null]
    );
    return { id: rows[0].id };
  } catch (e) {
    if (e.code === "23505") throw httpError(409, "Esa línea de comunicación ya existe.");
    if (e.code === "23503") throw httpError(400, "Uno de los cargos no existe.");
    throw e;
  }
}

async function deleteLink(id) {
  await db.query("DELETE FROM org_comm_links WHERE id = $1", [id]);
  return { id };
}

async function uploadProfileDocument(id, file, user) {
  if (!file) throw httpError(400, "Adjunta el documento del perfil de cargo.");
  const { rows } = await db.query("SELECT title FROM org_positions WHERE id = $1", [id]);
  if (!rows[0]) throw httpError(404, "Cargo no encontrado.");
  const root = await ensureFolder("Talento Humano", process.env.DRIVE_ROOT_FOLDER_ID);
  const folder = await ensureFolder("Perfiles de cargo", root.id);
  const stream = new Readable();
  stream.push(file.buffer);
  stream.push(null);
  const { data } = await drive.files.create({
    supportsAllDrives: true,
    requestBody: { name: `${rows[0].title} - ${file.originalname}`.slice(0, 200), parents: [folder.id] },
    media: { mimeType: file.mimetype || "application/octet-stream", body: stream },
    fields: "id, webViewLink",
  });
  // Lectura para cualquiera con el enlace: es un documento de consulta interna.
  try {
    await drive.permissions.create({ fileId: data.id, supportsAllDrives: true, requestBody: { role: "reader", type: "domain", domain: "fam-project.com" } });
  } catch (_) { /* el enlace queda con los permisos de la carpeta */ }
  await db.query(
    `UPDATE org_positions SET profile_doc_drive_id=$2, profile_doc_url=$3, profile_doc_name=$4,
            profile_doc_uploaded_at=now(), profile_doc_uploaded_by=$5, updated_at=now() WHERE id=$1`,
    [id, data.id, data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`, file.originalname.slice(0, 200), user?.email || null]
  );
  return { id, profile_doc_url: data.webViewLink, profile_doc_name: file.originalname };
}

// El organigrama es la fuente de verdad: tras cada cambio se alinean departamentos, y el
// departamento, área y cargo de cada persona (mig 381). Un fallo aquí no deshace la edición.
const thenSync = (fn) => async (...args) => {
  const out = await fn(...args);
  await db.query("SELECT public.sync_departments_from_org()").catch((err) =>
    console.warn("[org-structure] sync_departments_from_org falló:", err.message));
  return out;
};

module.exports = {
  getStructure, listUsers,
  createPosition: thenSync(createPosition),
  updatePosition: thenSync(updatePosition),
  deletePosition: thenSync(deletePosition),
  saveArea: thenSync(saveArea),
  createLink, deleteLink, uploadProfileDocument,
};
