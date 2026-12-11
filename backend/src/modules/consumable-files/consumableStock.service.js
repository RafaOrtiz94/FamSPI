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
function allocateStock(lines, stock) {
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

async function refreshOrderStockStatus({ notify = true } = {}) {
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
  if (!lines.length) return { orders: 0, ready: 0 };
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
  const statuses = allocateStock(lines, stock);
  const ids = [...statuses.keys()].map(Number); // mismo orden que statuses.values()
  // Solo avisa en la transicion sin stock/parcial -> completo (el primer calculo no avisa).
  const { rows: changed } = await db.query(
    `WITH next AS (SELECT * FROM unnest($1::bigint[], $2::text[]) AS t(id, status)),
          prev AS (SELECT o.id, o.stock_status FROM public.consumable_orders o JOIN next ON next.id = o.id)
     UPDATE public.consumable_orders o
        SET stock_status = next.status, stock_checked_at = now(),
            stock_ready_notified_at = CASE WHEN next.status = 'complete' AND prev.stock_status IN ('none', 'partial') THEN now()
                                           ELSE o.stock_ready_notified_at END
       FROM next JOIN prev ON prev.id = next.id
      WHERE o.id = next.id AND o.stock_status IS DISTINCT FROM next.status
     RETURNING o.id, next.status, prev.stock_status AS previous`,
    [ids, [...statuses.values()].map((st) => st ?? null)],
  );
  const ready = changed.filter((r) => r.status === "complete" && ["none", "partial"].includes(r.previous)).map((r) => Number(r.id));
  if (notify && ready.length) await notifyReady(ready).catch((error) => logger.warn({ error: error.message }, "[consumables] aviso de stock listo"));
  return { orders: ids.length, changed: changed.length, ready: ready.length };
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

module.exports = { refreshOrderStockStatus, allocateStock };
