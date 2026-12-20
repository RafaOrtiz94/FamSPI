// Toma física de inventario (Finance & Business Operations).
// Acceso por rol (decisión 2026-12-14): cuentan COUNTER_ROLES; revisan diferencias, abren/cierran y descargan REVIEWER_ROLES.
// El stock de sistema es la foto vigente (product_inventory_lots con is_current), sin grupos excluidos (servicios/alquileres).
const XLSX = require("xlsx");
const db = require("../../config/db");
const logger = require("../../config/logger");
const notificationManager = require("../notifications/notificationManager");

const REVIEWER_ROLES = ["jefe_financiero", "jefe_operaciones", "jefe_logistica"];
const COUNTER_ROLES = [...REVIEWER_ROLES, "operaciones"];
const LOCATIONS = { ambiente: "Ambiente", cuarto_frio: "Cuarto frío" };
const SUPER_ROLES = new Set(["admin", "administrador"]);

function buildError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function getAccess(user) {
  const roles = String(user?.role || "").split(",").map((r) => r.trim().toLowerCase()).filter(Boolean);
  if (roles.some((r) => SUPER_ROLES.has(r))) return { can_count: true, can_review: true };
  return { can_count: roles.some((r) => COUNTER_ROLES.includes(r)), can_review: roles.some((r) => REVIEWER_ROLES.includes(r)) };
}

async function assertAccess(user, need) {
  const access = getAccess(user);
  if (!access[need]) {
    throw buildError(need === "can_review" ? "Tu rol no puede revisar las diferencias de la toma física" : "Tu rol no participa en la toma física de inventario", 403);
  }
  return access;
}

async function getOpenCount() {
  const { rows } = await db.query(
    `SELECT c.*, u.fullname AS opened_by_name FROM public.product_inventory_counts c
       LEFT JOIN public.users u ON u.id = c.opened_by WHERE c.status = 'open' LIMIT 1`
  );
  return rows[0] || null;
}

async function getCount(id) {
  const { rows } = await db.query("SELECT * FROM public.product_inventory_counts WHERE id = $1", [id]);
  if (!rows[0]) throw buildError("Toma no encontrada", 404);
  return rows[0];
}

const SYSTEM_LOTS_SQL = `
  SELECT l.product_code, MAX(l.product_name) AS product_name, UPPER(TRIM(COALESCE(l.lot, ''))) AS lot, SUM(l.lot_stock) AS qty
    FROM public.product_inventory_lots l
    JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
   WHERE COALESCE(l.group_name, '') NOT IN (SELECT group_name FROM public.product_inventory_excluded_groups)
   GROUP BY 1, 3`;

// Pantalla de conteo: productos (código + nombre) y lo ya contado. Sin stock de sistema (conteo a ciegas).
async function getWorkspace(user) {
  const access = await assertAccess(user, "can_count");
  const count = await getOpenCount();
  const { rows: products } = await db.query(
    `SELECT product_code AS code, MAX(product_name) AS name FROM (${SYSTEM_LOTS_SQL}) s GROUP BY 1 ORDER BY 2`
  );
  let lines = [];
  if (count) {
    ({ rows: lines } = await db.query(
      `SELECT l.id, l.product_code, l.product_name, l.quantity, l.counted_by, l.updated_by, l.lot, l.coordinate, l.location, l.counted_at, l.updated_at,
              u.fullname AS counted_by_name, uu.fullname AS updated_by_name
         FROM public.product_inventory_count_lines l
         LEFT JOIN public.users u ON u.id = l.counted_by
         LEFT JOIN public.users uu ON uu.id = l.updated_by
        WHERE l.count_id = $1 ORDER BY l.id`,
      [count.id]
    ));
  }
  // Sin toma abierta, quien revisa sigue pudiendo descargar el reporte de la última cerrada.
  let lastClosed = null;
  if (!count && access.can_review) {
    ({ rows: [lastClosed = null] } = await db.query(
      "SELECT id, title, closed_at FROM public.product_inventory_counts WHERE status = 'closed' ORDER BY closed_at DESC LIMIT 1"
    ));
  }
  return { access, count, last_closed: lastClosed, products, lines };
}

function parseLine(body) {
  const quantity = Number(body?.quantity);
  if (!Number.isInteger(quantity) || quantity < 0) throw buildError("La cantidad contada debe ser un número entero de 0 o más");
  const location = String(body?.location || "");
  if (!LOCATIONS[location]) throw buildError("Elige la ubicación: Ambiente o Cuarto frío");
  const clean = (v) => (String(v ?? "").trim() || null);
  return { quantity, location, lot: clean(body?.lot)?.toUpperCase() || null, coordinate: clean(body?.coordinate) };
}

async function addLine(user, body) {
  await assertAccess(user, "can_count");
  const count = await getOpenCount();
  if (!count) throw buildError("No hay una toma abierta", 409);
  const line = parseLine(body);
  let code = String(body?.product_code || "").trim();
  if (!code) throw buildError("Escribe el código del producto");
  const { rows: product } = await db.query(
    `SELECT MAX(product_name) AS name FROM (${SYSTEM_LOTS_SQL}) s WHERE product_code = $1`, [code]
  );
  // Producto en bodega que el sistema no tiene (sobrante o agotado en sistema): se cuenta con el nombre que da quien cuenta.
  let name = product[0]?.name;
  if (!name) {
    code = code.toUpperCase();
    name = String(body?.product_name || "").trim().toUpperCase();
    if (!name) throw buildError("Producto no encontrado en el inventario vigente. Si está en bodega, agrégalo como producto fuera de la lista con su nombre.", 404);
  }
  const { rows } = await db.query(
    `INSERT INTO public.product_inventory_count_lines (count_id, product_code, product_name, quantity, lot, coordinate, location, counted_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [count.id, code, name, line.quantity, line.lot, line.coordinate, line.location, user.id]
  );
  return rows[0];
}

async function updateLine(user, id, body) {
  await assertAccess(user, "can_count");
  const line = parseLine(body);
  const version = body?.version ? String(body.version) : null;
  const { rows } = await db.query(
    `UPDATE public.product_inventory_count_lines l
        SET quantity = $2, lot = $3, coordinate = $4, location = $5, updated_by = $6, updated_at = NOW()
       FROM public.product_inventory_counts c
      WHERE l.id = $1 AND c.id = l.count_id AND c.status = 'open'
        AND ($7::timestamptz IS NULL
             OR date_trunc('milliseconds', COALESCE(l.updated_at, l.counted_at)) = date_trunc('milliseconds', $7::timestamptz))
      RETURNING l.*`,
    [id, line.quantity, line.lot, line.coordinate, line.location, user.id, version]
  );
  if (!rows[0]) {
    if (version) {
      const { rows: still } = await db.query(
        `SELECT 1 FROM public.product_inventory_count_lines l JOIN public.product_inventory_counts c ON c.id = l.count_id
          WHERE l.id = $1 AND c.status = 'open'`, [id]
      );
      if (still[0]) throw buildError("Otra persona cambió esta línea mientras la editabas. Revisa el valor nuevo y vuelve a guardar.", 409);
    }
    throw buildError("La línea no existe o la toma ya está cerrada", 404);
  }
  return rows[0];
}

async function deleteLine(user, id) {
  await assertAccess(user, "can_count");
  const { rowCount } = await db.query(
    `DELETE FROM public.product_inventory_count_lines l USING public.product_inventory_counts c
      WHERE l.id = $1 AND c.id = l.count_id AND c.status = 'open'`,
    [id]
  );
  if (!rowCount) throw buildError("La línea no existe o la toma ya está cerrada", 404);
  return { id: Number(id) };
}

// Push + campana a quienes cuentan (por rol, como getAccess), menos quien abrió/cerró. Nunca lanza.
async function notifyCounters(user, count, opened) {
  try {
    const { rows } = await db.query(
      `SELECT DISTINCT u.id FROM public.users u, unnest(string_to_array(lower(u.role), ',')) r
        WHERE u.active = true AND trim(r) = ANY($1::text[]) AND u.id <> $2`,
      [COUNTER_ROLES, user.id]
    );
    await Promise.allSettled(rows.map(({ id }) => notificationManager.sendNotification({
      userId: id,
      customTitle: opened ? `Toma física abierta: ${count.title}` : `Toma física cerrada: ${count.title}`,
      customMessage: opened
        ? "Ya puedes registrar tu conteo: cantidad, lote, coordenada y ubicación de cada producto."
        : "La toma se cerró; ya no se pueden agregar ni corregir conteos.",
      type: "info",
      priority: 1,
      source: "product-inventory",
      email: false,
      push: true,
      data: { target_path: "/dashboard/inventario-producto/conteo", cta_label: "Abrir toma física" },
      meta: { count_id: count.id, process_key: `inventory-count:${count.id}` },
    })));
  } catch (error) {
    logger.error({ err: error, countId: count.id }, "Error avisando la toma física");
  }
}

async function openCount(user, title) {
  await assertAccess(user, "can_review");
  if (await getOpenCount()) throw buildError("Ya hay una toma abierta", 409);
  const name = String(title || "").trim() || `Toma física ${new Date().toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" })}`;
  const { rows } = await db.query(
    "INSERT INTO public.product_inventory_counts (title, opened_by) VALUES ($1, $2) RETURNING *", [name, user.id]
  );
  await notifyCounters(user, rows[0], true);
  return rows[0];
}

async function closeCount(user, id) {
  await assertAccess(user, "can_review");
  const { rows } = await db.query(
    `UPDATE public.product_inventory_counts SET status = 'closed', closed_by = $2, closed_at = NOW()
      WHERE id = $1 AND status = 'open' RETURNING *`,
    [id, user.id]
  );
  if (!rows[0]) throw buildError("La toma no está abierta", 409);
  await notifyCounters(user, rows[0], false);
  return rows[0];
}

async function listCounts(user) {
  await assertAccess(user, "can_review");
  const { rows } = await db.query(
    `SELECT c.id, c.title, c.status, c.opened_at, c.closed_at, COUNT(l.id)::int AS lines
       FROM public.product_inventory_counts c
       LEFT JOIN public.product_inventory_count_lines l ON l.count_id = c.id
      GROUP BY c.id ORDER BY c.id DESC LIMIT 20`
  );
  return rows;
}

// Distancia de edición (lotes cortos): sirve para sugerir un posible error de tipeo.
function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

// Lote contado que no está en sistema y se parece a uno del sistema que no se encontró.
function typoHint(lot, missingLots) {
  if (!lot) return "";
  const match = missingLots.find((m) => m && (editDistance(lot, m) <= 2 || lot.includes(m) || m.includes(lot)));
  return match ? `¿Error de tipeo? Parecido a ${match}` : "";
}

// Compara lo contado contra el stock vigente. Un producto contado está "cuadrado" si coincide el total y cada lote.
async function computeDifferences(countId) {
  const { rows: sys } = await db.query(SYSTEM_LOTS_SQL);
  const { rows: counted } = await db.query(
    `SELECT product_code, MAX(product_name) AS product_name, UPPER(TRIM(COALESCE(lot, ''))) AS lot, SUM(quantity) AS qty,
            STRING_AGG(DISTINCT NULLIF(coordinate, ''), ', ') AS coordinates, STRING_AGG(DISTINCT location, ',') AS locations
       FROM public.product_inventory_count_lines WHERE count_id = $1 GROUP BY 1, 3`,
    [countId]
  );

  const products = new Map();
  const get = (code, name) => {
    if (!products.has(code)) products.set(code, { code, name, system: 0, counted: 0, lots: new Map(), coordinates: new Set(), locations: new Set(), wasCounted: false });
    return products.get(code);
  };
  const sysCodes = new Set(sys.map((r) => r.product_code));
  for (const r of sys) {
    const p = get(r.product_code, r.product_name);
    p.system += Number(r.qty);
    p.lots.set(r.lot, { lot: r.lot, system: Number(r.qty), counted: 0 });
  }
  for (const r of counted) {
    const p = get(r.product_code, r.product_name);
    p.wasCounted = true;
    p.counted += Number(r.qty);
    const lot = p.lots.get(r.lot) || { lot: r.lot, system: 0, counted: 0 };
    lot.counted += Number(r.qty);
    p.lots.set(r.lot, lot);
    String(r.coordinates || "").split(", ").filter(Boolean).forEach((c) => p.coordinates.add(c));
    String(r.locations || "").split(",").filter(Boolean).forEach((l) => p.locations.add(LOCATIONS[l] || l));
  }

  const quantity = [];
  const lots = [];
  const squared = [];
  let uncounted = 0;
  const uncountedList = [];
  for (const p of products.values()) {
    if (!p.wasCounted) {
      if (p.system > 0) { uncounted += 1; uncountedList.push({ code: p.code, name: p.name, system: p.system }); }
      continue;
    }
    const base = { code: p.code, name: p.name, coordinates: [...p.coordinates].join(", "), locations: [...p.locations].join(", ") };
    const notInSystem = !sysCodes.has(p.code);
    const missingLots = [...p.lots.values()].filter((l) => l.system > 0 && l.counted === 0).map((l) => l.lot);
    const lotDiffs = [...p.lots.values()]
      .filter((l) => Math.abs(l.counted - l.system) > 0.001)
      .map((l) => ({ ...base, lot: l.lot || "(sin lote)", system: l.system, counted: l.counted, difference: l.counted - l.system,
        kind: l.system === 0 ? "Lote no está en sistema" : l.counted === 0 ? "Lote no encontrado" : "Cantidad del lote",
        note: notInSystem ? "Producto no está en sistema" : l.system === 0 ? typoHint(l.lot, missingLots) : "" }));
    const qtyDiff = p.counted - p.system;
    if (Math.abs(qtyDiff) > 0.001) {
      quantity.push({ ...base, system: p.system, counted: p.counted, difference: qtyDiff, note: notInSystem ? "Producto no está en sistema" : "" });
    }
    lots.push(...lotDiffs);
    if (Math.abs(qtyDiff) <= 0.001 && !lotDiffs.length) squared.push({ ...base, system: p.system, counted: p.counted });
  }
  const byCode = (a, b) => a.code.localeCompare(b.code);
  quantity.sort(byCode);
  lots.sort((a, b) => byCode(a, b) || a.lot.localeCompare(b.lot));
  squared.sort(byCode);
  uncountedList.sort(byCode);
  const withDiff = new Set([...quantity, ...lots].map((r) => r.code)).size;
  return {
    summary: { counted: squared.length + withDiff, squared: squared.length, with_differences: withDiff, uncounted },
    quantity, lots, squared, uncounted: uncountedList,
  };
}

async function getDifferences(user, countId) {
  await assertAccess(user, "can_review");
  const count = await getCount(countId);
  return { count, ...(await computeDifferences(count.id)) };
}

async function exportDifferences(user, countId) {
  await assertAccess(user, "can_review");
  const count = await getCount(countId);
  const d = await computeDifferences(count.id);
  const wb = XLSX.utils.book_new();
  const sheet = (name, rows, empty) => {
    const data = rows.length ? rows : [{ Nota: empty }];
    const ws = XLSX.utils.json_to_sheet(data);
    // Ancho de columna según el texto más largo (tope 60) para que el material no quede cortado.
    ws["!cols"] = Object.keys(data[0]).map((key) => ({
      wch: Math.min(60, Math.max(key.length, ...data.map((r) => String(r[key] ?? "").length)) + 2),
    }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  sheet("Diferencias cantidad", d.quantity.map((r) => ({
    Código: r.code, Material: r.name, "Stock sistema": r.system, "Cantidad contada": r.counted, Diferencia: r.difference,
    Coordenada: r.coordinates, Ubicación: r.locations, Observación: r.note || "",
  })), "Sin diferencias de cantidad");
  sheet("Diferencias lote", d.lots.map((r) => ({
    Código: r.code, Material: r.name, Lote: r.lot, Tipo: r.kind, "Stock sistema (lote)": r.system, "Contado (lote)": r.counted,
    Diferencia: r.difference, Coordenada: r.coordinates, Ubicación: r.locations, Observación: r.note || "",
  })), "Sin diferencias de lote");
  sheet("Sin contar", d.uncounted.map((r) => ({ Código: r.code, Material: r.name, "Stock sistema": r.system })), "Todo el stock fue contado");
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  const date = new Date().toISOString().slice(0, 10);
  return { buffer, filename: `descuadres_toma_${count.id}_${date}.xlsx` };
}

module.exports = {
  getAccess, getWorkspace, addLine, updateLine, deleteLine, openCount, closeCount, listCounts, getDifferences, exportDifferences,
  computeDifferences, COUNTER_ROLES, REVIEWER_ROLES,
};
