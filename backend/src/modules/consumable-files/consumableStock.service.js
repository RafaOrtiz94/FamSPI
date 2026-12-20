// Estado de stock de los pedidos abiertos frente al inventario vigente de Silver.
// Reparte la existencia de la bodega entre los pedidos aprobados del mas antiguo al mas nuevo (no promete el mismo
// stock a dos pedidos). Cuando un pedido pasa de "sin stock"/"parcial" a "completo" avisa al comercial que lo pidio
// (push) y a backoffice comercial (push + correo), agrupado por persona. Se llama en cada sincronizacion de Silver.
const db = require("../../config/db");
const logger = require("../../config/logger");

const OPEN = ["approved", "partially_dispatched"];
const LOOSE = /-FAM\d*$/i;
const round3 = (v) => Math.round(Number(v || 0) * 1000) / 1000;

// Pura (para pruebas). lines: [{ order_id, root, per_box, remaining }] en orden de aprobacion.
// stock: [{ root, stock, upp, code }]. Devuelve Map(order_id -> status).
// short (opcional): se llena con lo que no alcanza, [{ order_id, root, missing }].
function allocateStock(lines, stock, short = null) {
  const pool = new Map();
  const perBoxOf = new Map(lines.filter((l) => l.root).map((l) => [Number(l.root), Number(l.per_box) || 1]));
  for (const s of stock) {
    const root = Number(s.root);
    // Sin presentacion revisada: el codigo es un kit del expediente; una suelta (-FAM) sin equivalencia no se cuenta.
    const factor = Number(s.upp) > 0 ? Number(s.upp) : LOOSE.test(s.code || "") ? 0 : perBoxOf.get(root) || 1;
    pool.set(root, round3((pool.get(root) || 0) + Math.max(0, Number(s.stock || 0)) * factor));
  }
  const acc = new Map();
  for (const l of lines) {
    const a = acc.get(l.order_id) || { need: 0, got: 0, linked: 0, unlinked: 0 };
    const remaining = Number(l.remaining || 0);
    if (remaining > 0.0005) {
      if (!l.root) a.unlinked += 1;
      else {
        const take = Math.min(remaining, pool.get(Number(l.root)) || 0);
        pool.set(Number(l.root), round3((pool.get(Number(l.root)) || 0) - take));
        if (short && remaining - take > 0.0005) short.push({ order_id: l.order_id, root: Number(l.root), missing: round3(remaining - take) });
        a.need = round3(a.need + remaining);
        a.got = round3(a.got + take);
        a.linked += 1;
      }
    }
    acc.set(l.order_id, a);
  }
  const out = new Map();
  for (const [orderId, a] of acc) {
    // Nada pendiente de egreso: sin estado (no espera stock ni debe avisar "ya hay stock").
    if (!a.linked) out.set(orderId, a.unlinked ? "unknown" : null);
    else if (a.got >= a.need - 0.0005) out.set(orderId, a.unlinked ? "partial" : "complete");
    else out.set(orderId, a.got > 0.0005 ? "partial" : "none");
  }
  return out;
}

// Pedidos abiertos con lo pendiente de egreso, stock vigente de Silver y reparto. Sin escribir nada.
async function computeStock() {
  const { rows: lines } = await db.query(
    `SELECT o.id AS order_id, COALESCE(c.product_root_id, c.id) AS root, COALESCE(NULLIF(fl.units_per_box, 0), 1)::float AS per_box,
            GREATEST(0, ol.carryover_units + ol.base_requested_units
              + CASE WHEN ol.extra_status = 'approved' THEN COALESCE(ol.approved_extra_units, 0) ELSE 0 END
              - COALESCE(d.sent, 0) - COALESCE(d.carried, 0))::float AS remaining
       FROM public.consumable_orders o
       JOIN public.consumable_order_lines ol ON ol.consumable_order_id = o.id
       JOIN public.consumable_file_lines fl ON fl.id = ol.consumable_file_line_id
       LEFT JOIN public.catalog_consumables c ON c.id = fl.catalog_consumable_id
       LEFT JOIN LATERAL (
         SELECT SUM(dl.sent_units) AS sent, SUM(dl.pending_units) FILTER (WHERE dl.carried_forward_order_id IS NOT NULL) AS carried
           FROM public.consumable_dispatch_lines dl WHERE dl.consumable_order_line_id = ol.id
       ) d ON TRUE
      WHERE o.status = ANY($1::text[])
      ORDER BY o.approved_at NULLS LAST, o.id, ol.id`,
    [OPEN],
  );
  if (!lines.length) return { lines, stock: [], statuses: new Map(), short: [] };
  const roots = [...new Set(lines.map((l) => Number(l.root)).filter(Boolean))];
  const { rows: stock } = roots.length ? await db.query(
    `SELECT COALESCE(c.product_root_id, c.id) AS root, l.product_code AS code, MAX(l.product_stock)::float AS stock,
            MAX(p.base_units_per_erp_unit)::float AS upp
       FROM public.product_inventory_lots l
       JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
       JOIN public.catalog_consumables c ON c.id = l.catalog_consumable_id
       LEFT JOIN public.product_inventory_presentations p ON p.product_code = l.product_code
      WHERE COALESCE(c.product_root_id, c.id) = ANY($1::int[])
      GROUP BY 1, 2`,
    [roots],
  ) : { rows: [] };
  const short = [];
  const statuses = allocateStock(lines, stock, short);
  return { lines, stock, statuses, short };
}

async function refreshOrderStockStatus({ notify = true } = {}) {
  const { lines, statuses, short } = await computeStock();
  // Llego el producto (o ya ningun pedido lo espera): la fecha estimada deja de aplicar.
  await db.query("DELETE FROM public.consumable_supply_eta WHERE root_id <> ALL($1::int[])", [[...new Set(short.map((x) => x.root))]]);
  if (!lines.length) return { orders: 0, ready: 0 };
  const ids = [...statuses.keys()].map(Number); // mismo orden que statuses.values()
  // Solo avisa en la transicion sin stock/parcial -> completo (el primer calculo no avisa).
  const { rows: changed } = await db.query(
    `WITH next AS (SELECT * FROM unnest($1::bigint[], $2::text[]) AS t(id, status)),
          prev AS (SELECT o.id, o.stock_status FROM public.consumable_orders o JOIN next ON next.id = o.id)
     UPDATE public.consumable_orders o
        SET stock_status = next.status, stock_checked_at = now(),
            stock_ready_notified_at = CASE WHEN next.status = 'complete' AND prev.stock_status IN ('none', 'partial') THEN now()
                                           ELSE o.stock_ready_notified_at END,
            stock_short_notified_at = CASE WHEN next.status IN ('none', 'partial') THEN o.stock_short_notified_at ELSE NULL END
       FROM next JOIN prev ON prev.id = next.id
      WHERE o.id = next.id AND o.stock_status IS DISTINCT FROM next.status
     RETURNING o.id, next.status, prev.stock_status AS previous`,
    [ids, [...statuses.values()].map((st) => st ?? null)],
  );
  const ready = changed.filter((r) => r.status === "complete" && ["none", "partial"].includes(r.previous)).map((r) => Number(r.id));
  if (notify && ready.length) await notifyReady(ready).catch((error) => logger.warn({ error: error.message }, "[consumables] aviso de stock listo"));
  // Pedidos que esperan stock y aun no se avisaron a jefe_operaciones: un aviso agrupado por sincronizacion.
  const { rows: shortOrders } = await db.query(
    `UPDATE public.consumable_orders SET stock_short_notified_at = now()
      WHERE id = ANY($1::bigint[]) AND stock_status IN ('none', 'partial') AND stock_short_notified_at IS NULL
      RETURNING id`,
    [ids],
  );
  if (notify && shortOrders.length) {
    await notifyShortage(shortOrders.map((r) => Number(r.id)), short).catch((error) => logger.warn({ error: error.message }, "[consumables] aviso de falta de stock"));
  }
  return { orders: ids.length, changed: changed.length, ready: ready.length, short: shortOrders.length };
}

// Nombre y codigo de los productos (raiz del catalogo).
async function productInfo(roots) {
  if (!roots.length) return new Map();
  const { rows } = await db.query("SELECT id, name, supplier_code FROM public.catalog_consumables WHERE id = ANY($1::int[])", [roots]);
  return new Map(rows.map((r) => [Number(r.id), { name: r.name, code: r.supplier_code || null }]));
}

async function notifyShortage(orderIds, short) {
  const notificationManager = require("../notifications/notificationManager");
  const { listUsersByRoles } = require("./consumableFiles.service");
  const wanted = new Set(orderIds);
  const mine = short.filter((x) => wanted.has(Number(x.order_id)));
  const roots = [...new Set(mine.map((x) => x.root))];
  const [info, { rows: orders }, { rows: etas }] = await Promise.all([
    productInfo(roots),
    db.query(`SELECT o.id, o.order_number, f.process_name FROM public.consumable_orders o
                JOIN public.consumable_files f ON f.id = o.consumable_file_id WHERE o.id = ANY($1::bigint[])`, [orderIds]),
    db.query("SELECT root_id, eta FROM public.consumable_supply_eta WHERE root_id = ANY($1::int[])", [roots]),
  ]);
  const orderLabel = new Map(orders.map((o) => [Number(o.id), `${o.process_name} #${o.order_number ?? o.id}`]));
  const etaOf = new Map(etas.map((e) => [Number(e.root_id), String(e.eta).slice(0, 10)]));
  const products = roots.map((root) => {
    const p = info.get(root) || { name: `Producto ${root}` };
    const where = [...new Set(mine.filter((x) => x.root === root).map((x) => orderLabel.get(Number(x.order_id))))].join(", ");
    return `${p.name}${p.code ? ` (${p.code})` : ""} para ${where}${etaOf.has(root) ? ` · llegada informada ${etaOf.get(root)}` : ""}`;
  });
  const users = await listUsersByRoles(["jefe_operaciones"]);
  await Promise.all(users.map((u) => notificationManager.sendNotification({
    userId: u.id,
    customTitle: roots.length > 1 ? `${roots.length} productos sin stock para pedidos de consumibles` : "Producto sin stock para un pedido de consumibles",
    customMessage: `${products.join("; ")}. Gestiona la compra e informa en SPI cuando llegara.`,
    type: "warning", source: "consumable_files_shortage", priority: 2,
    data: { workspace_path: "/dashboard/purchases/workspace/consumibles?tab=shortage" },
    email: true, chat: false,
  })));
}

// Productos que faltan para los pedidos abiertos, con los pedidos que los esperan y la llegada informada.
async function listShortages() {
  const { stock, short } = await computeStock();
  if (!short.length) return [];
  const roots = [...new Set(short.map((x) => x.root))];
  const orderIds = [...new Set(short.map((x) => Number(x.order_id)))];
  const [info, { rows: orders }, { rows: etas }, { rows: per }] = await Promise.all([
    productInfo(roots),
    db.query(`SELECT o.id, o.order_number, o.approved_at, f.id AS file_id, f.process_name, u.fullname AS requester
                FROM public.consumable_orders o JOIN public.consumable_files f ON f.id = o.consumable_file_id
                LEFT JOIN public.users u ON u.id = o.requested_by WHERE o.id = ANY($1::bigint[])`, [orderIds]),
    db.query(`SELECT e.root_id, e.eta::text AS eta, e.note, e.updated_at, u.fullname AS updated_by_name
                FROM public.consumable_supply_eta e LEFT JOIN public.users u ON u.id = e.updated_by
               WHERE e.root_id = ANY($1::int[])`, [roots]),
    db.query(`SELECT COALESCE(c.product_root_id, c.id) AS root, MAX(NULLIF(fl.units_per_box, 0))::float AS per_box,
                     BOOL_OR(lower(COALESCE(fl.item_type, '')) LIKE 'reactiv%') AS reagent
                FROM public.consumable_file_lines fl JOIN public.catalog_consumables c ON c.id = fl.catalog_consumable_id
               WHERE COALESCE(c.product_root_id, c.id) = ANY($1::int[]) GROUP BY 1`, [roots]),
  ]);
  const orderOf = new Map(orders.map((o) => [Number(o.id), o]));
  const etaOf = new Map(etas.map((e) => [Number(e.root_id), e]));
  const perOf = new Map(per.map((r) => [Number(r.root), r]));
  return roots.map((root) => {
    const rows = short.filter((x) => x.root === root);
    const p = info.get(root) || { name: `Producto ${root}`, code: null };
    const e = etaOf.get(root);
    return {
      root_id: root, name: p.name, code: p.code,
      units_per_box: perOf.get(root)?.per_box || 1, base_unit_label: perOf.get(root)?.reagent ? "det" : "unidades",
      missing_units: round3(rows.reduce((sum, x) => sum + x.missing, 0)),
      stock_codes: stock.filter((s) => Number(s.root) === root).map((s) => ({ code: s.code, stock: Number(s.stock || 0) })),
      orders: rows.map((x) => {
        const o = orderOf.get(Number(x.order_id)) || {};
        return { order_id: Number(x.order_id), order_number: o.order_number ?? null, file_id: o.file_id, file_name: o.process_name,
          requester: o.requester || null, approved_at: o.approved_at, missing_units: x.missing };
      }),
      eta: e ? { date: e.eta, note: e.note || null, updated_by_name: e.updated_by_name || null, updated_at: e.updated_at } : null,
    };
  }).sort((a, b) => (a.eta ? 1 : 0) - (b.eta ? 1 : 0) || a.name.localeCompare(b.name));
}

// jefe_operaciones informa cuando llegara un producto. Avisa al comercial de cada pedido que lo espera y a backoffice.
async function setSupplyEta({ rootId, eta, note = null, user }) {
  const date = String(eta || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Object.assign(new Error("Indica la fecha estimada de llegada"), { status: 400, code: "SUPPLY_ETA_REQUIRED" });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });
  if (date < today) throw Object.assign(new Error("La fecha de llegada no puede ser pasada"), { status: 400, code: "SUPPLY_ETA_PAST" });
  const items = await listShortages();
  const item = items.find((x) => x.root_id === Number(rootId));
  if (!item) throw Object.assign(new Error("Ese producto ya no falta para ningun pedido abierto"), { status: 409, code: "SUPPLY_NOT_SHORT" });
  const text = String(note || "").trim().slice(0, 500) || null;
  await db.query(
    `INSERT INTO public.consumable_supply_eta (root_id, eta, note, updated_by, updated_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (root_id) DO UPDATE SET eta = EXCLUDED.eta, note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [item.root_id, date, text, user?.id || null],
  );
  await notifyEta(item, date, text).catch((error) => logger.warn({ error: error.message }, "[consumables] aviso de fecha de llegada"));
  return { ...item, eta: { date, note: text, updated_by_name: user?.fullname || user?.name || null, updated_at: new Date().toISOString() } };
}

async function notifyEta(item, date, note) {
  const notificationManager = require("../notifications/notificationManager");
  const { listUsersByRoles } = require("./consumableFiles.service");
  const day = new Date(`${date}T12:00:00`).toLocaleDateString("es-EC", { day: "numeric", month: "long" });
  const product = `${item.name}${item.code ? ` (${item.code})` : ""}`;
  const { rows: requesters } = await db.query(
    "SELECT DISTINCT requested_by FROM public.consumable_orders WHERE id = ANY($1::bigint[]) AND requested_by IS NOT NULL",
    [item.orders.map((o) => o.order_id)],
  );
  const where = item.orders.map((o) => `${o.file_name} #${o.order_number ?? o.order_id}`).join(", ");
  const message = `Operaciones informa que ${product} llegaria aprox. el ${day}${note ? ` (${note})` : ""}. Pedidos: ${where}. Te avisaremos cuando este en bodega.`;
  const backoffice = await listUsersByRoles(["backoffice_comercial"]);
  const targets = [...new Set([...requesters.map((r) => String(r.requested_by)), ...backoffice.map((u) => String(u.id))])];
  await Promise.all(targets.map((userId) => notificationManager.sendNotification({
    userId, customTitle: `Fecha de llegada: ${item.name}`, customMessage: message,
    type: "info", source: "consumable_files_supply_eta", priority: 1,
    data: { workspace_path: `/dashboard/purchases/workspace/consumibles?file=${item.orders[0]?.file_id || ""}` },
    email: false, chat: false,
  })));
}

async function notifyReady(orderIds) {
  const notificationManager = require("../notifications/notificationManager");
  const { buildWorkspacePath, listUsersByRoles } = require("./consumableFiles.service");
  const { rows } = await db.query(
    `SELECT o.id, o.order_number, o.requested_by, f.id AS file_id, f.process_name, f.status
       FROM public.consumable_orders o JOIN public.consumable_files f ON f.id = o.consumable_file_id
      WHERE o.id = ANY($1::bigint[]) ORDER BY f.process_name, o.order_number`,
    [orderIds],
  );
  const label = (o) => `${o.process_name} · pedido #${o.order_number ?? o.id}`;
  const pathOf = (o) => buildWorkspacePath({ id: o.file_id, status: o.status });
  const byRequester = new Map();
  rows.filter((o) => o.requested_by).forEach((o) => byRequester.set(String(o.requested_by), [...(byRequester.get(String(o.requested_by)) || []), o]));
  const sends = [...byRequester].map(([userId, list]) => notificationManager.sendNotification({
    userId,
    customTitle: list.length > 1 ? `Ya hay stock para ${list.length} de tus pedidos` : "Ya hay stock para tu pedido",
    customMessage: `${list.map(label).join("; ")}. Backoffice registrara el egreso y logistica lo despachara.`,
    type: "success", source: "consumable_files_stock", priority: 1,
    data: { workspace_path: pathOf(list[0]), consumable_order_ids: list.map((o) => Number(o.id)) },
    email: false, chat: false,
  }));
  const backoffice = await listUsersByRoles(["backoffice_comercial"]);
  sends.push(...backoffice.map((u) => notificationManager.sendNotification({
    userId: u.id,
    customTitle: rows.length > 1 ? `${rows.length} pedidos de consumibles ya pueden egresarse` : "Un pedido de consumibles ya puede egresarse",
    customMessage: `Llego stock en Silver para: ${rows.map(label).join("; ")}. Registra el egreso en Silver; SPI lo vincula solo.`,
    type: "success", source: "consumable_files_stock", priority: 2,
    data: { workspace_path: "/dashboard/purchases/workspace/consumibles?tab=egress", consumable_order_ids: rows.map((o) => Number(o.id)) },
    email: true, chat: false,
  })));
  await Promise.all(sends);
}

module.exports = { refreshOrderStockStatus, allocateStock, listShortages, setSupplyEta };
