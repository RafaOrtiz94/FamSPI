// API interna para FAM ERP (solo lectura). El ERP refleja las ofertas del SPI como cotizaciones y usa el saldo de los
// expedientes de consumibles para pronosticar su reabastecimiento. Nada de aquí escribe en el SPI.
const db = require("../../config/db");

const OFFER_PAGE = 100;
// Precio o cantidad: número tal cual; texto "95,50" o "1.234,56" (coma decimal) también se acepta.
const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let t = String(v).trim().replace(/[^0-9.,-]/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return t && Number.isFinite(n) ? n : null;
};
const toObject = (v) => (v && typeof v === "object" ? v : {});

/** Filas de la oferta (todas las secciones: reactivo, electrolito, controles/calibradores, consumible) con su precio. */
function offerLines(row) {
  const pricing = toObject(row.pricing_payload).sections;
  const sections = pricing && Object.keys(pricing).length ? pricing : toObject(toObject(row.template_payload).sections);
  const out = [];
  for (const [key, rows] of Object.entries(sections || {})) {
    if (!Array.isArray(rows)) continue;
    for (const r of rows) {
      out.push({
        code: r.code ? String(r.code).trim() : null,
        name: String(r.product || r.name || "").trim() || "Sin nombre",
        item_type: String(r.itemType || r.item_type || key),
        annual_qty: num(r.annualQty ?? r.annual_qty),
        kit_price: num(r.kitPrice),
        det_price: num(r.determinationPrice),
      });
    }
  }
  return out;
}

/** Ofertas enviadas, aceptadas o rechazadas, en orden de actualización (cursor = "fecha|id"). */
async function getOffers({ updatedSince = null, cursor = null } = {}) {
  let curTs = null, curId = null;
  if (cursor) [curTs, curId] = String(cursor).split("|");
  const { rows } = await db.query(
    `SELECT o.id, o.version_number, o.status, o.business_case_id, o.private_purchase_id, o.sent_at, o.decided_at, o.rejection_reason, o.pdf_url, o.updated_at,
            o.pricing_payload, o.template_payload,
            COALESCE(o.template_payload->>'offerKey', o.template_payload->'trace'->>'offer_key') AS offer_key,
            cr.ruc_cedula AS tax_id,
            COALESCE(NULLIF(cr.legal_person_business_name, ''), cr.commercial_name, pp.client_snapshot->>'commercial_name', pp.client_snapshot->>'name', vc.client_name) AS client_name,
            COALESCE(vc.bc_purchase_type, pp.offer_kind) AS purchase_type
       FROM public.bc_offer_versions o
       LEFT JOIN public.v_business_cases_complete vc ON vc.business_case_id = o.business_case_id
       LEFT JOIN public.private_purchase_requests pp ON pp.id = o.private_purchase_id
       LEFT JOIN public.client_requests cr ON cr.id = COALESCE(vc.client_id,
            CASE WHEN pp.client_snapshot->>'id' ~ '^[0-9]{1,10}$' THEN (pp.client_snapshot->>'id')::int END)
      WHERE o.status IN ('sent', 'accepted', 'rejected')
        AND ($1::timestamptz IS NULL OR o.updated_at > $1::timestamptz)
        AND ($2::timestamptz IS NULL OR (o.updated_at, o.id) > ($2::timestamptz, $3::bigint))
      ORDER BY o.updated_at, o.id
      LIMIT ${OFFER_PAGE + 1}`,
    [updatedSince, curTs, curId],
  );
  const page = rows.slice(0, OFFER_PAGE);
  const items = page.map((r) => ({
    id: Number(r.id),
    version_number: Number(r.version_number),
    source_type: r.business_case_id ? "business_case" : "private_purchase",
    source_id: String(r.business_case_id || r.private_purchase_id),
    offer_key: r.offer_key || null,
    status: r.status,
    tax_id: r.tax_id || null,
    client_name: r.client_name || "Cliente",
    purchase_type: r.purchase_type || null,
    sent_at: r.sent_at, decided_at: r.decided_at, rejection_reason: r.rejection_reason, pdf_url: r.pdf_url,
    updated_at: new Date(r.updated_at).toISOString(),
    lines: offerLines(r),
  }));
  const last = page[page.length - 1];
  return { items, next_cursor: rows.length > OFFER_PAGE ? `${new Date(last.updated_at).toISOString()}|${last.id}` : null };
}

/** Contratos vigentes (expedientes registrados, sin fin o con fin futuro): tope, lo pedido, lo despachado y lo despachado en 90 días por línea. */
async function getDemand() {
  const { rows } = await db.query(
    `SELECT f.id AS file_id, f.business_case_id, f.purchase_type, f.contract_start, f.contract_end, cr.ruc_cedula AS tax_id,
            COALESCE(NULLIF(cr.legal_person_business_name, ''), cr.commercial_name, f.process_name, f.process_code) AS client_name,
            json_agg(json_build_object(
              'line_id', l.id, 'catalog_consumable_id', l.catalog_consumable_id, 'supplier_code', cc.supplier_code, 'item_name', l.item_name,
              'units_per_box', l.units_per_box, 'max_units', COALESCE(l.max_units, 0),
              'ordered_units', COALESCE(ord.u, 0), 'dispatched_units', COALESCE(dis.u, 0), 'dispatched_90d_units', COALESCE(dis.u90, 0)
            ) ORDER BY l.id) AS lines
       FROM public.consumable_files f
       -- En producción (2026-11-24) los expedientes aún no tienen client_id: se entregan igual, identificados por el proceso.
       LEFT JOIN public.client_requests cr ON cr.id = f.client_id
       JOIN public.consumable_file_sections s ON s.consumable_file_id = f.id
       JOIN public.consumable_file_lines l ON l.consumable_file_section_id = s.id
       LEFT JOIN public.catalog_consumables cc ON cc.id = l.catalog_consumable_id
       LEFT JOIN LATERAL (
         SELECT sum(ol.base_requested_units) AS u FROM public.consumable_order_lines ol
           JOIN public.consumable_orders o ON o.id = ol.consumable_order_id
          WHERE ol.consumable_file_line_id = l.id AND o.status <> 'cancelled') ord ON true
       LEFT JOIN LATERAL (
         SELECT sum(dl.sent_units) AS u, sum(dl.sent_units) FILTER (WHERE dl.dispatch_date >= current_date - 90) AS u90
           FROM public.consumable_dispatch_lines dl
           JOIN public.consumable_order_lines ol ON ol.id = dl.consumable_order_line_id
          WHERE ol.consumable_file_line_id = l.id AND dl.dispatch_batch_id IS NOT NULL) dis ON true
      WHERE f.status = 'registered' AND (f.contract_end IS NULL OR f.contract_end >= current_date)
      GROUP BY f.id, cr.id
      ORDER BY f.id`,
  );
  return {
    contracts: rows.map((f) => ({
      file_id: String(f.file_id), business_case_id: f.business_case_id ? String(f.business_case_id) : null, tax_id: f.tax_id || null,
      client_name: f.client_name || "Cliente", purchase_type: f.purchase_type || null, contract_start: f.contract_start, contract_end: f.contract_end,
      lines: f.lines.map((l) => {
        const ordered = Number(l.ordered_units || 0), dispatched = Number(l.dispatched_units || 0);
        return {
          catalog_consumable_id: l.catalog_consumable_id === null ? null : Number(l.catalog_consumable_id),
          supplier_code: l.supplier_code || null, item_name: l.item_name,
          units_per_box: l.units_per_box === null ? null : Number(l.units_per_box),
          max_units: Number(l.max_units || 0), ordered_units: ordered,
          pending_dispatch_units: Math.max(0, Number((ordered - dispatched).toFixed(3))),
          dispatched_90d_units: Number(l.dispatched_90d_units || 0),
        };
      }),
    })),
  };
}

module.exports = { getOffers, getDemand, offerLines };
