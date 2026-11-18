// Indicadores del control de consumibles por rol (fase 3 v2). Cada rol recibe solo su bloque.
const db = require("../../config/db");

const has = (user, roles) => {
  const role = String(user?.role || "").toLowerCase();
  return ["admin", "administrador"].includes(role) || roles.includes(role);
};

const LOGISTICS = ["jefe_logistica", "logistica"];
const OPERATIONS = ["jefe_operaciones", "operaciones", "gerencia", "gerencia_general"];
const COMMERCIAL = ["comercial", "asesor_comercial", "analista_comercial", "acp_comercial", "backoffice", "backoffice_comercial", "jefe_comercial"];
const OWN_ONLY = ["comercial", "asesor_comercial"];

async function getKpis({ user }) {
  const result = {};
  if (has(user, LOGISTICS)) {
    const { rows } = await db.query(
      `SELECT
         (SELECT COUNT(*) FROM public.consumable_orders WHERE status IN ('approved', 'partially_dispatched'))::int AS orders_to_dispatch,
         (SELECT COALESCE(MAX(CURRENT_DATE - COALESCE(approved_at, submitted_at, created_at)::date), 0)
            FROM public.consumable_orders WHERE status IN ('approved', 'partially_dispatched'))::int AS oldest_waiting_days,
         (SELECT COUNT(DISTINCT dispatch_batch_id) FROM public.consumable_dispatch_lines
           WHERE sent_units > 0 AND date_trunc('month', COALESCE(dispatch_date, dispatched_at::date)) = date_trunc('month', CURRENT_DATE))::int AS dispatches_month,
         (SELECT COUNT(*) FROM public.consumable_dispatch_receipts WHERE status = 'pending')::int AS receipts_pending,
         (SELECT COUNT(*) FROM public.consumable_dispatch_receipts
           WHERE status = 'discrepancy' AND responded_at > NOW() - INTERVAL '30 days')::int AS receipts_discrepancy`,
    );
    result.logistics = rows[0];
  }
  if (has(user, OPERATIONS)) {
    const { rows } = await db.query(
      `SELECT
         (SELECT COUNT(*) FROM public.consumable_orders WHERE status = 'extra_pending')::int AS extras_pending,
         (SELECT COUNT(*) FROM public.consumable_swaps WHERE status = 'pending')::int AS swaps_pending,
         (SELECT COALESCE(SUM(sent_units * unit_price), 0) FROM public.consumable_dispatch_lines
           WHERE sent_units > 0 AND date_trunc('month', COALESCE(dispatch_date, dispatched_at::date)) = date_trunc('month', CURRENT_DATE))::float AS value_month,
         (SELECT COUNT(*) FROM public.consumable_file_lines l
            JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
            JOIN public.consumable_files f ON f.id = s.consumable_file_id AND f.status = 'registered'
           WHERE l.max_units > 0 AND l.unit_price IS NULL)::int AS lines_without_price,
         (SELECT COUNT(*) FROM public.consumable_dispatch_receipts
           WHERE status = 'discrepancy' AND responded_at > NOW() - INTERVAL '30 days')::int AS receipts_discrepancy`,
    );
    result.operations = rows[0];
  }
  if (has(user, COMMERCIAL)) {
    const ownOnly = OWN_ONLY.includes(String(user?.role || "").toLowerCase());
    const { rows } = await db.query(
      `WITH mine AS (
         SELECT f.id FROM public.consumable_files f
          WHERE f.status = 'registered'
            AND (NOT $2 OR f.created_by = $1 OR f.metadata->'standalone'->>'advisor_user_id' = $1::text)
       )
       SELECT
         (SELECT COUNT(*) FROM mine)::int AS files_registered,
         (SELECT COUNT(*) FROM mine m WHERE NOT EXISTS (
            SELECT 1 FROM public.consumable_orders o WHERE o.consumable_file_id = m.id AND o.status <> 'cancelled'
              AND o.period = to_char(NOW() AT TIME ZONE 'America/Guayaquil', 'YYYY-MM')))::int AS files_without_order_this_month,
         (SELECT COUNT(*) FROM public.consumable_files f
           WHERE f.status = 'draft' AND (NOT $2 OR f.created_by = $1))::int AS drafts,
         (SELECT COUNT(*) FROM public.consumable_orders o JOIN mine m ON m.id = o.consumable_file_id
           WHERE o.status = 'extra_pending')::int AS orders_waiting_review`,
      [user?.id || 0, ownOnly],
    );
    result.commercial = rows[0];
  }
  return result;
}

module.exports = { getKpis };
