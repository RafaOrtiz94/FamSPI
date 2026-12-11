// Trazabilidad del control de consumibles (fase 1 v2): lote -> despachos, historial del
// expediente, plazo del contrato y proyeccion de consumo por item.
const db = require("../../config/db");

const DAY_MS = 86400000;
const MONTH_DAYS = 30.4375;

function buildError(message, { status = 400, code = "CONSUMABLE_TRACE_ERROR" } = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

const isIsoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) && !Number.isNaN(Date.parse(value));
const dayMs = (iso) => Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);
const isoFromMs = (ms) => new Date(ms).toISOString().slice(0, 10);

// Ritmo = despachado / meses transcurridos desde el inicio. Sin inicio, sin despachos o con menos
// de 15 dias de contrato no hay base para proyectar (se devuelve null).
function projectConsumption({ maxUnits, dispatchedUnits, start, end, today }) {
  const max = Number(maxUnits || 0);
  const used = Number(dispatchedUnits || 0);
  if (!start || !today || max <= 0 || used <= 0) return null;
  const elapsedDays = (dayMs(today) - dayMs(start)) / DAY_MS;
  if (elapsedDays < 15) return null;
  const pace = used / (elapsedDays / MONTH_DAYS);
  const remaining = Math.max(0, max - used);
  const monthsToDepletion = remaining / pace;
  const depletionDate = isoFromMs(dayMs(today) + monthsToDepletion * MONTH_DAYS * DAY_MS);
  const result = {
    monthly_pace: Math.round(pace * 100) / 100,
    projected_depletion_date: remaining > 0 ? depletionDate : today,
    projection: "en_ritmo",
    projected_gap_units: 0,
  };
  if (end) {
    const monthsLeft = Math.max(0, (dayMs(end) - dayMs(today)) / DAY_MS / MONTH_DAYS);
    const gap = Math.round((remaining - pace * monthsLeft) * 1000) / 1000;
    result.projected_gap_units = gap;
    // Holgura de 10 % del maximo para no alertar por diferencias pequenas.
    if (gap < -max * 0.1) result.projection = "quiebre";
    else if (gap > max * 0.1) result.projection = "sobrante";
  }
  return result;
}

// Pedido sugerido: consumo de un mes = promedio de los ultimos 3 meses con pedidos (historico) o, sin al
// menos 2 meses, maximo / meses del contrato (12 si no hay plazo: equivale a BC/12). Un mes puede tener
// varios pedidos: `history` llega sumado por mes y `pendingUnits` incluye lo ya pedido este mes y lo
// pendiente de meses anteriores. Se limita al saldo libre. Unidades enteras.
function suggestOrder({ history = [], maxUnits, availableUnits, pendingUnits = 0, start = null, end = null }) {
  const max = Number(maxUnits || 0);
  if (max <= 0) return null;
  const termMonths = start && end ? Math.max(1, Math.round((dayMs(end) - dayMs(start)) / DAY_MS / MONTH_DAYS)) : 12;
  const recent = history.filter((value) => Number(value) > 0).slice(-3);
  const basis = recent.length >= 2 ? "historico" : "plan";
  const monthly = basis === "historico" ? recent.reduce((sum, value) => sum + Number(value), 0) / recent.length : max / termMonths;
  const units = Math.min(Math.max(0, Number(availableUnits || 0)), Math.max(0, Math.ceil(monthly - Number(pendingUnits || 0))));
  return { suggested_units: units, basis, monthly_reference: Math.round(monthly * 100) / 100 };
}

// Anomalia: lo pedido en un pedido supera 2x el promedio de los pedidos anteriores del mismo item.
const ANOMALY_RATIO = 2;
function flagOrderAnomalies(orders = []) {
  const prior = new Map();
  [...orders].filter((order) => order.status !== "cancelled")
    .sort((a, b) => String(a.period).localeCompare(String(b.period)) || Number(a.id) - Number(b.id))
    .forEach((order) => {
      for (const line of order.lines || []) {
        const key = Number(line.consumable_file_line_id);
        const past = prior.get(key) || [];
        const requested = Number(line.requested_new_units || 0);
        const avg = past.length ? past.reduce((sum, value) => sum + value, 0) / past.length : 0;
        line.anomaly = past.length && avg > 0 && requested > avg * ANOMALY_RATIO
          ? { average_units: Math.round(avg * 100) / 100, ratio: Math.round((requested / avg) * 10) / 10 }
          : null;
        if (requested > 0) prior.set(key, [...past, requested]);
      }
    });
  return orders;
}

const FILE_TERM_ROLES = new Set([
  "comercial", "asesor_comercial", "analista_comercial", "backoffice",
  "acp_comercial", "jefe_operaciones", "admin", "administrador",
]);

async function setContractTerm({ fileId, contractStart, contractEnd, user }) {
  const role = String(user?.role || "").toLowerCase();
  if (!FILE_TERM_ROLES.has(role)) throw buildError("Tu rol no puede editar el plazo del contrato", { status: 403, code: "FORBIDDEN_CONTRACT_TERM" });
  const start = contractStart ? String(contractStart).slice(0, 10) : null;
  const end = contractEnd ? String(contractEnd).slice(0, 10) : null;
  if ((start && !isIsoDate(start)) || (end && !isIsoDate(end))) throw buildError("Fecha de contrato invalida", { code: "INVALID_CONTRACT_DATE" });
  if (start && end && end < start) throw buildError("El fin del contrato no puede ser anterior al inicio", { code: "CONTRACT_END_BEFORE_START" });
  const { rows } = await db.query(
    `UPDATE public.consumable_files
        SET contract_start = $2, contract_end = $3, updated_at = NOW()
      WHERE id = $1 AND status <> 'cancelled'
      RETURNING id, contract_start::text, contract_end::text`,
    [fileId, start, end],
  );
  if (!rows.length) throw buildError("Expediente no encontrado o cancelado", { status: 404, code: "CONSUMABLE_FILE_NOT_FOUND" });
  return rows[0];
}

// Busqueda inversa: a que clientes/expedientes salio un lote (retiro de mercado, reclamos).
async function searchDispatchesByLot({ lot }) {
  const term = String(lot || "").trim();
  if (term.length < 3) throw buildError("Ingresa al menos 3 caracteres del lote", { code: "LOT_QUERY_TOO_SHORT" });
  const { rows } = await db.query(
    `SELECT dl.lot, dl.lot_expires_at::text AS lot_expires_at, dl.sent_units::float AS sent_units,
            dl.dispatch_date::text AS dispatch_date, dl.egreso_number,
            o.id AS order_id, o.order_number, o.period, f.id AS file_id, f.process_name,
            COALESCE(cr.commercial_name, f.metadata->'standalone'->>'client_name', f.metadata->'standalone'->>'contracting_entity') AS client_name,
            l.item_name, u.fullname AS dispatched_by_name
       FROM public.consumable_dispatch_lines dl
       JOIN public.consumable_orders o ON o.id = dl.consumable_order_id
       JOIN public.consumable_files f ON f.id = o.consumable_file_id
       JOIN public.consumable_order_lines ol ON ol.id = dl.consumable_order_line_id
       JOIN public.consumable_file_lines l ON l.id = ol.consumable_file_line_id
       LEFT JOIN public.client_requests cr ON cr.id = f.client_id
       LEFT JOIN public.users u ON u.id = dl.dispatched_by
      WHERE dl.lot IS NOT NULL AND UPPER(dl.lot) LIKE '%' || UPPER($1) || '%' AND dl.sent_units > 0
      ORDER BY dl.dispatch_date DESC NULLS LAST, dl.id DESC
      LIMIT 300`,
    [term],
  );
  return rows;
}

async function getFileTimeline(fileId, { showMoney = false } = {}) {
  const { rows } = await db.query(
    `SELECT * FROM (
       SELECT 'file_created' AS type, f.created_at AS at, u.fullname AS actor, f.process_name AS detail, NULL::float AS units
         FROM public.consumable_files f LEFT JOIN public.users u ON u.id = f.created_by WHERE f.id = $1
       UNION ALL
       SELECT 'file_registered', f.registered_at, u.fullname, NULL, NULL
         FROM public.consumable_files f LEFT JOIN public.users u ON u.id = f.registered_by WHERE f.id = $1
       UNION ALL
       SELECT 'file_cancelled', f.updated_at, NULL, NULL, NULL FROM public.consumable_files f WHERE f.id = $1 AND f.status = 'cancelled'
       UNION ALL
       SELECT 'order_submitted', COALESCE(o.submitted_at, o.created_at), u.fullname, 'Pedido #' || COALESCE(o.order_number, o.id) || ' · ' || o.period, NULL
         FROM public.consumable_orders o LEFT JOIN public.users u ON u.id = o.requested_by WHERE o.consumable_file_id = $1
       UNION ALL
       SELECT 'order_approved', o.approved_at,
              CASE WHEN o.approved_by = o.requested_by THEN 'Automatico (sin excedente)' ELSE u.fullname END,
              'Pedido #' || COALESCE(o.order_number, o.id) || ' · ' || o.period || COALESCE(' · "' || o.extra_review_notes || '"', ''), NULL
         FROM public.consumable_orders o LEFT JOIN public.users u ON u.id = o.approved_by WHERE o.consumable_file_id = $1
       UNION ALL
       SELECT 'order_cancel_requested', o.cancellation_requested_at, u.fullname,
              'Pedido #' || COALESCE(o.order_number, o.id) || COALESCE(' · "' || o.cancellation_reason || '"', ''), NULL
         FROM public.consumable_orders o LEFT JOIN public.users u ON u.id = o.cancellation_requested_by
        WHERE o.consumable_file_id = $1 AND o.cancellation_requested_at IS NOT NULL
          AND o.cancellation_requested_by IS DISTINCT FROM o.cancellation_reviewed_by
       UNION ALL
       SELECT CASE WHEN o.status = 'cancelled' THEN 'order_cancelled' ELSE 'order_cancel_rejected' END,
              COALESCE(o.cancellation_reviewed_at, o.updated_at), u.fullname,
              'Pedido #' || COALESCE(o.order_number, o.id) || ' · ' || o.period || COALESCE(' · "' || CASE WHEN o.cancellation_requested_by = o.cancellation_reviewed_by
                THEN o.cancellation_reason ELSE o.cancellation_review_notes END || '"', ''), NULL
         FROM public.consumable_orders o LEFT JOIN public.users u ON u.id = o.cancellation_reviewed_by
        WHERE o.consumable_file_id = $1 AND (o.status = 'cancelled' OR o.cancellation_status = 'rejected')
       UNION ALL
       -- Egreso devuelto: sus lineas se anulan, pero el registro del egreso queda en el historial.
       SELECT 'egreso', sh.egreso_at, u.fullname,
              'Pedido #' || COALESCE(o.order_number, o.id) || ' · egreso ' || COALESCE(sh.egreso_number, '-') || ' (devuelto)', NULL
         FROM public.consumable_dispatch_shipments sh
         JOIN public.consumable_orders o ON o.id = sh.consumable_order_id
         LEFT JOIN public.users u ON u.id = sh.egreso_by
        WHERE o.consumable_file_id = $1 AND sh.status = 'returned'
       UNION ALL
       -- Con fila de despacho es un egreso de backoffice (flujo 2026-11-25); sin ella, un despacho anterior.
       SELECT CASE WHEN bool_or(sh.dispatch_batch_id IS NOT NULL) THEN 'egreso' ELSE 'dispatch' END, MIN(dl.dispatched_at), MAX(u.fullname),
              'Pedido #' || MAX(COALESCE(o.order_number, o.id)) || ' · egreso ' || COALESCE(MAX(dl.egreso_number), '-'), SUM(dl.sent_units)::float
         FROM public.consumable_dispatch_lines dl
         JOIN public.consumable_orders o ON o.id = dl.consumable_order_id
         LEFT JOIN public.users u ON u.id = dl.dispatched_by
         LEFT JOIN public.consumable_dispatch_shipments sh ON sh.dispatch_batch_id = dl.dispatch_batch_id
        WHERE o.consumable_file_id = $1 AND dl.sent_units > 0
        GROUP BY COALESCE(dl.dispatch_batch_id::text, dl.id::text)
       UNION ALL
       SELECT 'shipped', sh.shipped_at, u.fullname,
              'Pedido #' || COALESCE(o.order_number, o.id) || ' · egreso ' || COALESCE(sh.egreso_number, '-') || ' · envio ' || to_char(sh.ship_date, 'YYYY-MM-DD'), NULL
         FROM public.consumable_dispatch_shipments sh
         JOIN public.consumable_orders o ON o.id = sh.consumable_order_id
         LEFT JOIN public.users u ON u.id = sh.shipped_by
        WHERE o.consumable_file_id = $1 AND sh.status = 'shipped'
       UNION ALL
       SELECT 'egreso_returned', sh.returned_at, u.fullname,
              'Pedido #' || COALESCE(o.order_number, o.id) || ' · egreso ' || COALESCE(sh.egreso_number, '-') || ' · "' || sh.return_reason || '"', NULL
         FROM public.consumable_dispatch_shipments sh
         JOIN public.consumable_orders o ON o.id = sh.consumable_order_id
         LEFT JOIN public.users u ON u.id = sh.returned_by
        WHERE o.consumable_file_id = $1 AND sh.status = 'returned'
       UNION ALL
       SELECT 'swap_requested', s.requested_at, u.fullname, 'Canje #' || s.id || ' · ' || l.item_name, s.target_units::float
         FROM public.consumable_swaps s
         JOIN public.consumable_file_lines l ON l.id = s.target_line_id
         LEFT JOIN public.users u ON u.id = s.requested_by WHERE s.consumable_file_id = $1
       UNION ALL
       SELECT 'swap_' || s.status, s.reviewed_at, u.fullname, 'Canje #' || s.id || ' · ' || l.item_name, s.target_units::float
         FROM public.consumable_swaps s
         JOIN public.consumable_file_lines l ON l.id = s.target_line_id
         LEFT JOIN public.users u ON u.id = s.reviewed_by WHERE s.consumable_file_id = $1 AND s.reviewed_at IS NOT NULL
       UNION ALL
       SELECT 'dispatch_invoiced', inv.invoiced_at, u.fullname,
              'Factura ' || inv.invoice_number || ' · egreso ' || COALESCE((SELECT MAX(dl.egreso_number) FROM public.consumable_dispatch_lines dl WHERE dl.dispatch_batch_id = inv.dispatch_batch_id), '-'), NULL
         FROM public.consumable_dispatch_invoices inv
         JOIN public.consumable_orders o ON o.id = inv.consumable_order_id
         LEFT JOIN public.users u ON u.id = inv.invoiced_by WHERE o.consumable_file_id = $1
       UNION ALL
       SELECT 'receipt_' || r.status, r.responded_at, r.receiver_name || ' (cliente)',
              'Pedido #' || COALESCE(o.order_number, o.id) || COALESCE(' · ' || r.notes, ''), NULL
         FROM public.consumable_dispatch_receipts r
         JOIN public.consumable_orders o ON o.id = r.consumable_order_id
        WHERE o.consumable_file_id = $1 AND r.responded_at IS NOT NULL
       UNION ALL
       SELECT 'receipt_' || r.resolution, r.resolved_at, u.fullname, 'Pedido #' || COALESCE(o.order_number, o.id) || ' · ' || r.resolution_notes, NULL
         FROM public.consumable_dispatch_receipts r
         JOIN public.consumable_orders o ON o.id = r.consumable_order_id
         LEFT JOIN public.users u ON u.id = r.resolved_by
        WHERE o.consumable_file_id = $1 AND r.resolved_at IS NOT NULL
       UNION ALL
       SELECT 'catalog_linked', (l.snapshot->'catalog_link'->>'at')::timestamptz, lu.fullname,
              l.item_name || ' → ' || (l.snapshot->'catalog_link'->>'name')
                || COALESCE(' (' || (l.snapshot->'catalog_link'->>'code') || ')', ''), NULL
         FROM public.consumable_file_lines l
         JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
         LEFT JOIN public.users lu ON lu.id::text = l.snapshot->'catalog_link'->>'by'
        WHERE s.consumable_file_id = $1 AND l.snapshot ? 'catalog_link'
       UNION ALL
       SELECT 'price_changed', pc.changed_at, u.fullname,
              l.item_name || ': ' || COALESCE(pc.old_price::numeric(14,2)::text, 'sin precio') || ' → ' || COALESCE(pc.new_price::numeric(14,2)::text, 'sin precio'), NULL
         FROM public.consumable_line_price_changes pc
         JOIN public.consumable_file_lines l ON l.id = pc.consumable_file_line_id
         JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
         LEFT JOIN public.users u ON u.id = pc.changed_by
        WHERE s.consumable_file_id = $1 AND $2::boolean
     ) t
     WHERE at IS NOT NULL
     ORDER BY at DESC
     LIMIT 300`,
    [fileId, Boolean(showMoney)],
  );
  return rows;
}

module.exports = { suggestOrder, flagOrderAnomalies, projectConsumption, setContractTerm, searchDispatchesByLot, getFileTimeline };
