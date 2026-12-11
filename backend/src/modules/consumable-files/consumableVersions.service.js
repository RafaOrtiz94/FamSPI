// Versiones de producto: mismo producto, distinto codigo / DET-KIT (cambio de presentacion del fabricante).
// Familia = raiz (product_root_id NULL) + filas con product_root_id = raiz. Ver docs/plans/versionamiento_producto.md
const db = require("../../config/db");

// Permisos: las rutas POST/PATCH exigen requireRole(["jefe_operaciones"]) (consumableFiles.routes.js).

function fail(message, status = 400, code = "PRODUCT_VERSION_ERROR") {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

const FAMILY_SQL = `SELECT c.id, c.name, c.supplier_code, c.units_per_kit, c.version, c.status, c.valid_from, c.valid_to,
         c.replaced_by_id, c.product_root_id, COALESCE(c.product_root_id, c.id) AS root_id
    FROM public.catalog_consumables c
   WHERE COALESCE(c.product_root_id, c.id) = (SELECT COALESCE(product_root_id, id) FROM public.catalog_consumables WHERE id = $1)
   ORDER BY c.valid_from NULLS FIRST, c.id`;

async function listVersions(catalogId, client = db) {
  const { rows } = await client.query(FAMILY_SQL, [Number(catalogId)]);
  if (!rows.length) throw fail("Item de catalogo no encontrado", 404, "CATALOG_ITEM_NOT_FOUND");
  return rows.map((r) => ({ ...r, active: !r.valid_to || String(r.valid_to) > new Date().toISOString().slice(0, 10) }));
}

async function createVersion({ catalogId, supplierCode, unitsPerKit, version, validFrom, user }) {
  const upk = Number(unitsPerKit);
  const code = String(supplierCode || "").trim();
  if (!code) throw fail("Indica el codigo de la nueva version");
  if (!Number.isInteger(upk) || upk <= 0) throw fail("Las determinaciones por caja deben ser un entero mayor a 0");
  const from = validFrom ? String(validFrom).slice(0, 10) : new Date().toISOString().slice(0, 10);
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const family = await listVersions(catalogId, client);
    if (family.some((v) => String(v.supplier_code || "").trim().toUpperCase() === code.toUpperCase())) {
      throw fail("Ese codigo ya es una version de este producto", 409, "PRODUCT_VERSION_DUPLICATE");
    }
    const rootId = Number(family[0].root_id);
    const latest = family[family.length - 1];
    const { rows } = await client.query(
      `INSERT INTO public.catalog_consumables
         (name, type, units_per_kit, unit_price, version, status, valid_from, performance, metadata,
          yield_per_unit, reorder_point, lead_time_days, supplier, supplier_code, product_root_id)
       SELECT name, type, $2, unit_price, $3, 'active', $4, performance,
              COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('version_created_by', $6::int),
              yield_per_unit, reorder_point, lead_time_days, supplier, $5, $7
         FROM public.catalog_consumables WHERE id = $1
       RETURNING id`,
      [latest.id, upk, String(version || "").trim() || `v${family.length + 1}`, from, code, Number(user?.id) || null, rootId],
    );
    await client.query("UPDATE public.catalog_consumables SET replaced_by_id = $2, updated_at = NOW() WHERE id = $1", [latest.id, rows[0].id]);
    await client.query("COMMIT");
    return listVersions(rows[0].id);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function retireVersion({ catalogId, versionId, user }) {
  const family = await listVersions(catalogId);
  const target = family.find((v) => Number(v.id) === Number(versionId));
  if (!target) throw fail("La version no pertenece a este producto", 404, "PRODUCT_VERSION_NOT_FOUND");
  if (family.filter((v) => v.active).length <= 1 && target.active) throw fail("No puedes retirar la unica version vigente", 409, "PRODUCT_VERSION_LAST_ACTIVE");
  await db.query("UPDATE public.catalog_consumables SET valid_to = CURRENT_DATE, updated_at = NOW() WHERE id = $1", [target.id]);
  return listVersions(catalogId);
}

// Familias de varios items a la vez (modal de despacho): { [idPedido]: [versiones...] }.
async function listFamilies(ids) {
  const catalogIds = String(ids || "").split(",").map(Number).filter((id) => Number.isInteger(id) && id > 0).slice(0, 200);
  if (!catalogIds.length) return {};
  const { rows } = await db.query(
    `SELECT req.id AS requested_id, c.id, c.name, c.supplier_code, c.units_per_kit, c.version, c.valid_from, c.valid_to,
            (c.valid_to IS NULL OR c.valid_to > CURRENT_DATE) AS active
       FROM public.catalog_consumables req
       JOIN public.catalog_consumables c ON COALESCE(c.product_root_id, c.id) = COALESCE(req.product_root_id, req.id)
      WHERE req.id = ANY($1::int[])
      ORDER BY c.valid_from NULLS FIRST, c.id`,
    [catalogIds],
  );
  const result = {};
  for (const { requested_id: rid, ...version } of rows) (result[rid] ||= []).push(version);
  return result;
}

// Valida que la version elegida al despachar sea de la familia del item del expediente. Devuelve su DET/KIT.
async function resolveDispatchVersion(client, fileCatalogId, versionId) {
  const { rows } = await client.query(
    `SELECT v.id, v.units_per_kit, v.supplier_code, v.version
       FROM public.catalog_consumables v
       JOIN public.catalog_consumables f ON f.id = $1
      WHERE v.id = $2 AND COALESCE(v.product_root_id, v.id) = COALESCE(f.product_root_id, f.id)`,
    [Number(fileCatalogId), Number(versionId)],
  );
  if (!rows.length) throw fail("La version elegida no corresponde al producto de la linea", 409, "DISPATCH_VERSION_MISMATCH");
  return rows[0];
}

module.exports = { listFamilies, listVersions, createVersion, retireVersion, resolveDispatchVersion };
