// Control gerencial: vistas de solo lectura para Gerencia General.
// - Activos de TI: dónde está cada equipo (bodega / colaborador / cliente), sus accesorios,
//   el número corporativo asignado y el código para el QR de su ficha pública.
// - Asignaciones a colaboradores: herramientas, ropa, EPP, etc. vigentes por persona.
// - Tiempos del Business Case: cuánto tarda cada sección desde que se crea el caso y la factibilidad.
// - Tiempos del control de consumibles: cuánto tarda cada paso del pedido y qué está detenido hoy.
const db = require("../../config/db");

const CATEGORY_LABELS = {
  ropa: "Ropa de trabajo",
  epp: "EPP",
  herramienta: "Herramientas",
  logistica: "Logística",
  suministros: "Suministros",
  poliza: "Pólizas",
  tarjeta_corporativa: "Tarjetas corporativas",
};

// ── Activos de TI ───────────────────────────────────────────────────────
async function getTiAssets() {
  const { rows } = await db.query(
    `SELECT a.id, a.asset_code, a.name, a.brand, a.model, a.serial_number, a.imei, a.status,
            a.custody_type, a.warehouse_code, a.location_label, a.assigned_at, a.usage_context,
            a.physical_condition_score, a.functional_condition_score,
            u.id AS user_id, COALESCE(u.fullname, u.name, u.email) AS user_name, u.email AS user_email,
            d.name AS department,
            c.commercial_name AS client_name,
            n.number AS corporate_number,
            COALESCE(acc.items, '[]'::json) AS accessories
       FROM public.ti_assets a
       LEFT JOIN public.users u ON u.id = a.assigned_to_user_id
       LEFT JOIN public.departments d ON d.id = u.department_id
       LEFT JOIN public.client_requests c ON c.id = a.client_id
       LEFT JOIN LATERAL (
         SELECT cn.number FROM public.ti_corporate_numbers cn
          WHERE cn.asset_id = a.id AND cn.status = 'assigned'
          ORDER BY cn.assigned_at DESC NULLS LAST LIMIT 1
       ) n ON TRUE
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object('name', x.name, 'brand', x.brand, 'model', x.model, 'serial', x.serial_number)
                ORDER BY x.name) AS items
           FROM public.ti_asset_accessories x
          WHERE x.asset_id = a.id AND x.active = TRUE
       ) acc ON TRUE
      WHERE a.active = TRUE
      ORDER BY a.custody_type, COALESCE(u.fullname, u.name, u.email), a.name`,
  );
  const count = (fn) => rows.filter(fn).length;
  return {
    totals: {
      total: rows.length,
      collaborator: count((r) => r.custody_type === "collaborator"),
      warehouse: count((r) => r.custody_type === "warehouse"),
      warehouse_available: count((r) => r.custody_type === "warehouse" && r.status === "unassigned"),
      client: count((r) => r.custody_type === "client"),
      damaged: count((r) => ["damaged", "maintenance"].includes(r.status)),
      with_number: count((r) => Boolean(r.corporate_number)),
    },
    assets: rows,
  };
}

// ── Asignaciones a colaboradores ───────────────────────────────────────
async function getAssignments() {
  const { rows } = await db.query(
    `SELECT cd.id, cd.user_id, COALESCE(u.fullname, u.name, u.email) AS user_name, u.email AS user_email,
            dep.name AS department, c.category, c.name AS item_name, cd.serial_number, cd.physical_condition,
            cd.delivery_date, cd.renewal_date, cd.attributes
       FROM public.collab_deliveries cd
       JOIN public.collab_item_catalog c ON c.id = cd.catalog_item_id
       LEFT JOIN public.users u ON u.id = cd.user_id
       LEFT JOIN public.departments dep ON dep.id = u.department_id
      WHERE cd.active = TRUE AND cd.status = 'entregado'
      ORDER BY COALESCE(u.fullname, u.name, u.email), c.category, c.name`,
  );
  const people = new Map();
  rows.forEach((r) => {
    const key = r.user_id || r.user_email;
    if (!people.has(key)) people.set(key, { user_id: r.user_id, user_name: r.user_name, user_email: r.user_email, department: r.department, items: [] });
    people.get(key).items.push({
      id: r.id,
      category: r.category,
      category_label: CATEGORY_LABELS[r.category] || r.category,
      name: r.item_name,
      serial_number: r.serial_number,
      condition: r.physical_condition,
      delivery_date: r.delivery_date,
      renewal_date: r.renewal_date,
      size: r.attributes?.talla || r.attributes?.size || null,
    });
  });
  const byCategory = {};
  rows.forEach((r) => { byCategory[r.category] = (byCategory[r.category] || 0) + 1; });
  const today = new Date();
  return {
    totals: {
      items: rows.length,
      people: people.size,
      renewals_due: rows.filter((r) => r.renewal_date && new Date(r.renewal_date) <= today).length,
    },
    by_category: Object.entries(byCategory).map(([category, total]) => ({ category, label: CATEGORY_LABELS[category] || category, total }))
      .sort((a, b) => b.total - a.total),
    people: [...people.values()],
  };
}

// ── Tiempos del Business Case ──────────────────────────────────────────
const days = (sql) => `ROUND((EXTRACT(EPOCH FROM (${sql})) / 86400)::numeric, 1)`;

async function getBusinessCaseTimes({ months = 6 } = {}) {
  const safeMonths = Math.min(24, Math.max(1, parseInt(months, 10) || 6));
  const since = `NOW() - INTERVAL '${safeMonths} months'`;
  const [sections, feasibility, open] = await Promise.all([
    // Días desde la creación del caso hasta que cada sección se completó por primera vez.
    db.query(
      `SELECT s.section_name AS section,
              COUNT(*)::int AS cases,
              ${days("AVG(s.first_completed_at - b.bc_created_at)")} AS avg_days,
              ${days("PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY s.first_completed_at - b.bc_created_at)")} AS median_days,
              ${days("MAX(s.first_completed_at - b.bc_created_at)")} AS max_days,
              MODE() WITHIN GROUP (ORDER BY s.completed_by_role) AS usual_role
         FROM public.business_case_section_ownership s
         JOIN public.v_business_cases b ON b.business_case_id = s.business_case_id
        WHERE s.first_completed_at IS NOT NULL AND b.bc_created_at >= ${since}
        GROUP BY s.section_name
        ORDER BY avg_days ASC NULLS LAST`,
    ),
    // Creación → decisión de factibilidad.
    db.query(
      `SELECT COUNT(*)::int AS decided,
              ${days("AVG((b.modern_bc_metadata->'feasibility'->'decision'->>'decided_at')::timestamptz - b.bc_created_at)")} AS avg_days,
              ${days("PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY (b.modern_bc_metadata->'feasibility'->'decision'->>'decided_at')::timestamptz - b.bc_created_at)")} AS median_days,
              COUNT(*) FILTER (WHERE (b.modern_bc_metadata->'feasibility'->'decision'->>'is_feasible')::boolean)::int AS feasible
         FROM public.v_business_cases b
        WHERE b.modern_bc_metadata->'feasibility'->'decision'->>'decided_at' IS NOT NULL
          AND b.bc_created_at >= ${since}`,
    ),
    // Casos sin factibilidad: cuánto llevan y cuántas secciones completaron.
    db.query(
      `SELECT b.business_case_id AS id, COALESCE(b.client_name, 'Business Case') AS label, b.bc_stage, b.bc_created_at,
              ${days("NOW() - b.bc_created_at")} AS open_days,
              (SELECT COUNT(*)::int FROM public.business_case_section_ownership s
                WHERE s.business_case_id = b.business_case_id AND s.first_completed_at IS NOT NULL) AS sections_done,
              (SELECT MAX(s.completed_at) FROM public.business_case_section_ownership s
                WHERE s.business_case_id = b.business_case_id) AS last_activity
         FROM public.v_business_cases b
        WHERE b.modern_bc_metadata->'feasibility'->'decision' IS NULL
          AND COALESCE(b.status::text, '') NOT IN ('cancelled', 'rejected', 'completed')
        ORDER BY b.bc_created_at ASC
        LIMIT 15`,
    ),
  ]);
  return { months: safeMonths, sections: sections.rows, feasibility: feasibility.rows[0], open: open.rows };
}

// ── Tiempos del control de consumibles ─────────────────────────────────
// Por pedido: creado → enviado → aprobado → egreso (primer envío) → despachado → recepción confirmada.
// Fecha real del despacho: envío registrado o, en pedidos anteriores al flujo de egreso, la primera línea despachada.
const DISPATCHED = "COALESCE(sh.shipped_at, sh.ship_date::timestamptz, dl.first_dispatched_at)";
const CONSUMABLE_STAGES = [
  { key: "submit", label: "Pedido enviado", actor: "Comercial", from: "o.created_at", to: "o.submitted_at" },
  { key: "approve", label: "Aprobación", actor: "Operaciones", from: "o.submitted_at", to: "o.approved_at" },
  // Pedidos despachados sin egreso (flujo anterior) no cuentan como "esperando egreso".
  { key: "egreso", label: "Egreso y factura", actor: "Backoffice comercial", from: "o.approved_at", to: "sh.egreso_at", pendingExtra: `AND ${DISPATCHED} IS NULL` },
  { key: "dispatch", label: "Despacho", actor: "Logística", from: "COALESCE(sh.egreso_at, o.approved_at)", to: DISPATCHED },
  { key: "receipt", label: "Recepción confirmada", actor: "Cliente / comercial", from: DISPATCHED, to: "rc.responded_at" },
];

async function getConsumableTimes({ months = 6 } = {}) {
  const safeMonths = Math.min(24, Math.max(1, parseInt(months, 10) || 6));
  const base = `
    FROM public.consumable_orders o
    JOIN public.consumable_files f ON f.id = o.consumable_file_id
    LEFT JOIN LATERAL (
      SELECT s.egreso_at, s.shipped_at, s.ship_date, s.dispatch_batch_id, s.status
        FROM public.consumable_dispatch_shipments s
       WHERE s.consumable_order_id = o.id
       ORDER BY s.egreso_at ASC NULLS LAST LIMIT 1
    ) sh ON TRUE
    LEFT JOIN LATERAL (
      SELECT MIN(COALESCE(l.dispatch_date::timestamptz, l.dispatched_at)) AS first_dispatched_at
        FROM public.consumable_dispatch_lines l
       WHERE l.consumable_order_id = o.id AND l.sent_units > 0
    ) dl ON TRUE
    LEFT JOIN LATERAL (
      SELECT r.responded_at, r.status FROM public.consumable_dispatch_receipts r
       WHERE r.consumable_order_id = o.id
       ORDER BY r.responded_at ASC NULLS LAST LIMIT 1
    ) rc ON TRUE
   WHERE o.status <> 'cancelled' AND o.created_at >= NOW() - INTERVAL '${safeMonths} months'`;

  // Fechas sin hora (dispatch_date) pueden caer antes que un timestamp del mismo día: se recorta a 0.
  const gap = (st) => `GREATEST(${st.to} - ${st.from}, INTERVAL '0')`;
  const stageSql = CONSUMABLE_STAGES.map((st) => `
    ${days(`AVG(${gap(st)}) FILTER (WHERE ${st.to} IS NOT NULL AND ${st.from} IS NOT NULL)`)} AS ${st.key}_avg,
    ${days(`PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ${gap(st)}) FILTER (WHERE ${st.to} IS NOT NULL AND ${st.from} IS NOT NULL)`)} AS ${st.key}_median,
    COUNT(*) FILTER (WHERE ${st.to} IS NOT NULL AND ${st.from} IS NOT NULL)::int AS ${st.key}_count,
    COUNT(*) FILTER (WHERE ${st.from} IS NOT NULL AND ${st.to} IS NULL ${st.pendingExtra || ""})::int AS ${st.key}_waiting`).join(",");

  const [stats, stuck] = await Promise.all([
    db.query(`SELECT COUNT(*)::int AS orders,
                     ${days("AVG(rc.responded_at - o.created_at) FILTER (WHERE rc.responded_at IS NOT NULL)")} AS total_avg,
                     ${stageSql}
                ${base}`),
    // Pedidos detenidos hoy: el paso donde están y desde cuándo.
    db.query(`SELECT o.id, f.process_name AS label, o.status,
                     CASE
                       WHEN o.submitted_at IS NULL THEN 'submit'
                       WHEN o.approved_at IS NULL THEN 'approve'
                       WHEN sh.egreso_at IS NULL AND ${DISPATCHED} IS NULL THEN 'egreso'
                       WHEN ${DISPATCHED} IS NULL THEN 'dispatch'
                       WHEN rc.responded_at IS NULL THEN 'receipt'
                     END AS stage,
                     COALESCE(
                       CASE
                         WHEN o.submitted_at IS NULL THEN o.created_at
                         WHEN o.approved_at IS NULL THEN o.submitted_at
                         WHEN sh.egreso_at IS NULL AND ${DISPATCHED} IS NULL THEN o.approved_at
                         WHEN ${DISPATCHED} IS NULL THEN sh.egreso_at
                         ELSE ${DISPATCHED}
                       END, o.created_at) AS since
                ${base}
                 AND rc.responded_at IS NULL
               ORDER BY since ASC
               LIMIT 15`),
  ]);
  const s = stats.rows[0] || {};
  return {
    months: safeMonths,
    orders: s.orders || 0,
    total_avg_days: s.total_avg,
    stages: CONSUMABLE_STAGES.map((st) => ({
      key: st.key,
      label: st.label,
      actor: st.actor,
      avg_days: s[`${st.key}_avg`],
      median_days: s[`${st.key}_median`],
      completed: s[`${st.key}_count`] || 0,
      waiting: s[`${st.key}_waiting`] || 0,
    })),
    stuck: stuck.rows
      .filter((r) => r.stage)
      .map((r) => ({ ...r, stage_label: CONSUMABLE_STAGES.find((st) => st.key === r.stage)?.label || r.stage })),
  };
}


// ── Informe de tiempos a medida (jefe_operaciones y gerencia) ─────────
// El usuario elige el hito de inicio y el de fin (p. ej. pedido → entrega, egreso → despacho) y como agrupar.
// Egreso: fecha real de Silver si el egreso vino de Silver; si no, cuando se registro en SPI.
const LEAD_MILESTONES = [
  { key: "created", label: "Pedido creado", sql: "o.created_at" },
  { key: "submitted", label: "Pedido enviado", sql: "o.submitted_at" },
  { key: "approved", label: "Pedido aprobado", sql: "o.approved_at" },
  { key: "egreso", label: "Egreso", sql: "COALESCE(ed.doc_date, sh.egreso_at)" },
  { key: "dispatched", label: "Despachado por logistica", sql: DISPATCHED },
  { key: "received", label: "Entregado al cliente", sql: "rc.responded_at" },
];
const LEAD_GROUPS = {
  client: "client_name",
  file: "process_name",
  requester: "requester_name",
  month: "start_month",
};
const LEAD_ROLES = new Set(["jefe_operaciones", "gerencia", "gerencia_general", "gerente_general", "admin", "administrador"]);

const stat = (values) => {
  if (!values.length) return { avg_days: null, median_days: null, p90_days: null, max_days: null };
  const v = [...values].sort((a, b) => a - b);
  const q = (p) => v[Math.min(v.length - 1, Math.ceil(p * v.length) - 1)];
  const r = (x) => Math.round(x * 10) / 10;
  return { avg_days: r(v.reduce((a, b) => a + b, 0) / v.length), median_days: r(q(0.5)), p90_days: r(q(0.9)), max_days: r(v[v.length - 1]) };
};

async function getConsumableLeadTimes({ from = "created", to = "received", dateFrom = null, dateTo = null, groupBy = "client", fileId = null, user } = {}) {
  const roles = [user?.role, ...(user?.roles || []), ...(user?.extra_roles || [])].filter(Boolean).map((r) => String(r).toLowerCase());
  if (!roles.some((r) => LEAD_ROLES.has(r))) {
    throw Object.assign(new Error("Sin acceso al informe de tiempos"), { status: 403, code: "FORBIDDEN_LEAD_TIMES" });
  }
  const iFrom = LEAD_MILESTONES.findIndex((m) => m.key === from);
  const iTo = LEAD_MILESTONES.findIndex((m) => m.key === to);
  if (iFrom < 0 || iTo < 0 || iFrom >= iTo) {
    throw Object.assign(new Error("El hito de inicio debe ser anterior al de fin"), { status: 400, code: "LEAD_TIMES_INVALID_RANGE" });
  }
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
  const today = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
  const end = isDay(dateTo) ? dateTo : today;
  const start = isDay(dateFrom) ? dateFrom : new Date(new Date(`${end}T00:00:00Z`).getTime() - 90 * 86400000).toISOString().slice(0, 10);
  const A = LEAD_MILESTONES[iFrom].sql;
  const B = LEAD_MILESTONES[iTo].sql;
  const { rows } = await db.query(
    `SELECT o.id, o.order_number, f.id AS file_id, f.process_name,
            COALESCE(cr.legal_person_business_name, cr.commercial_name, 'Sin cliente') AS client_name,
            COALESCE(u.fullname, 'Sin solicitante') AS requester_name,
            ${A} AS start_at, ${B} AS end_at,
            to_char(${A} AT TIME ZONE 'America/Guayaquil', 'YYYY-MM') AS start_month,
            EXTRACT(EPOCH FROM GREATEST(COALESCE(${B}, NOW()) - ${A}, INTERVAL '0')) / 86400 AS days
       FROM public.consumable_orders o
       JOIN public.consumable_files f ON f.id = o.consumable_file_id
       LEFT JOIN public.client_requests cr ON cr.id = f.client_id
       LEFT JOIN public.users u ON u.id = o.requested_by
       LEFT JOIN LATERAL (
         SELECT s.egreso_at, s.shipped_at, s.ship_date, s.dispatch_batch_id
           FROM public.consumable_dispatch_shipments s
          WHERE s.consumable_order_id = o.id
          ORDER BY s.egreso_at ASC NULLS LAST LIMIT 1
       ) sh ON TRUE
       LEFT JOIN LATERAL (
         SELECT MIN(d.doc_date) AS doc_date FROM public.erp_dispatch_docs d
          WHERE sh.dispatch_batch_id IS NOT NULL AND sh.dispatch_batch_id = ANY(d.dispatch_batch_ids || d.dispatch_batch_id)
       ) ed ON TRUE
       LEFT JOIN LATERAL (
         SELECT MIN(COALESCE(l.dispatch_date::timestamptz, l.dispatched_at)) AS first_dispatched_at
           FROM public.consumable_dispatch_lines l
          WHERE l.consumable_order_id = o.id AND l.sent_units > 0
       ) dl ON TRUE
       LEFT JOIN LATERAL (
         SELECT r.responded_at FROM public.consumable_dispatch_receipts r
          WHERE r.consumable_order_id = o.id
          ORDER BY r.responded_at ASC NULLS LAST LIMIT 1
       ) rc ON TRUE
      WHERE o.status <> 'cancelled' AND ${A} IS NOT NULL
        AND (${A} AT TIME ZONE 'America/Guayaquil')::date BETWEEN $1::date AND $2::date
        AND ($3::uuid IS NULL OR f.id = $3::uuid)
      ORDER BY ${A} DESC
      LIMIT 2000`,
    [start, end, fileId || null],
  );
  const items = rows.map((r) => ({
    order_id: Number(r.id), order_number: r.order_number, file_id: r.file_id, process_name: r.process_name,
    client_name: r.client_name, requester_name: r.requester_name, start_month: r.start_month,
    start_at: r.start_at, end_at: r.end_at, done: Boolean(r.end_at), days: Math.round(Number(r.days) * 10) / 10,
  }));
  const done = items.filter((i) => i.done);
  const open = items.filter((i) => !i.done);
  const key = LEAD_GROUPS[groupBy] || null;
  const groups = key
    ? [...items.reduce((m, i) => m.set(i[key], [...(m.get(i[key]) || []), i]), new Map())].map(([label, list]) => {
      const fin = list.filter((i) => i.done);
      return { label, orders: list.length, completed: fin.length, open: list.length - fin.length, ...stat(fin.map((i) => i.days)),
        oldest_open_days: list.filter((i) => !i.done).reduce((m, i) => Math.max(m, i.days), 0) || null };
    }).sort((a, b) => (b.avg_days ?? -1) - (a.avg_days ?? -1))
    : [];
  return {
    from: LEAD_MILESTONES[iFrom], to: LEAD_MILESTONES[iTo], date_from: start, date_to: end, group_by: key ? groupBy : "none",
    milestones: LEAD_MILESTONES.map(({ key: k, label }) => ({ key: k, label })),
    summary: { orders: items.length, completed: done.length, open: open.length, ...stat(done.map((i) => i.days)),
      oldest_open_days: open.reduce((m, i) => Math.max(m, i.days), 0) || null },
    groups,
    items,
  };
}

// ── CRM ────────────────────────────────────────────────────────────────
// Reutiliza el tablero ejecutivo del CRM (pipeline, vendido vs meta, vendedores, pérdidas) y suma
// leads, actividades, cuentas/contactos, planes de cuenta y Blue Sheets. Cada parte va protegida:
// en entornos sin alguna migración (p. ej. planes de cuenta) esa parte llega vacía con `error`.
const safePart = async (fn, fallback) => {
  try { return await fn(); } catch (error) { return { ...fallback, error: true }; }
};

const LEAD_STATUS_LABELS = { new: "Nuevos", contacted: "Contactados", qualified: "Calificados", unqualified: "Descartados", converted: "Convertidos", disqualified: "Descartados" };
const ACTIVITY_STATUS_LABELS = { scheduled: "Programadas", completed: "Completadas", cancelled: "Canceladas", visited_pending_followup: "Visitadas sin seguimiento", in_progress: "En curso" };
const BS_STATUS_LABELS = { draft: "Borrador", in_progress: "En elaboración", ready_for_review: "Por revisar", approved: "Aprobados", observed: "Observados", needs_update: "Por actualizar" };

async function getCrm(user) {
  const insights = require("../crm-fam/crmInsights.service");
  const [executive, leads, activities, accounts, plans, blueSheets] = await Promise.all([
    safePart(() => insights.getExecutiveBoard({}, user), {}),
    safePart(async () => {
      const [byStatus, totals, sources, stale] = await Promise.all([
        db.query(`SELECT status, COUNT(*)::int AS total FROM crm.crm_leads WHERE deleted_at IS NULL GROUP BY status ORDER BY 2 DESC`),
        db.query(`SELECT COUNT(*)::int AS total,
                         COUNT(*) FILTER (WHERE created_at >= date_trunc('month', NOW()))::int AS new_month,
                         COUNT(*) FILTER (WHERE converted_at >= date_trunc('month', NOW()))::int AS converted_month,
                         COUNT(*) FILTER (WHERE converted_at IS NOT NULL)::int AS converted,
                         COALESCE(SUM(estimated_value) FILTER (WHERE status NOT IN ('unqualified', 'disqualified') AND converted_at IS NULL), 0)::numeric AS open_value
                    FROM crm.crm_leads WHERE deleted_at IS NULL`),
        db.query(`SELECT COALESCE(NULLIF(source, ''), 'Sin origen') AS source, COUNT(*)::int AS total
                    FROM crm.crm_leads WHERE deleted_at IS NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 6`),
        db.query(`SELECT l.id, COALESCE(l.company_name, l.full_name) AS label, l.status, l.created_at,
                         COALESCE(u.fullname, u.email) AS owner
                    FROM crm.crm_leads l LEFT JOIN public.users u ON u.id = l.owner_user_id
                   WHERE l.deleted_at IS NULL AND l.status = 'new' AND l.created_at < NOW() - INTERVAL '14 days'
                   ORDER BY l.created_at ASC LIMIT 8`),
      ]);
      const t = totals.rows[0] || {};
      return {
        total: t.total || 0, new_month: t.new_month || 0, converted_month: t.converted_month || 0,
        conversion_pct: t.total ? Math.round(((t.converted || 0) / t.total) * 100) : 0,
        open_value: Number(t.open_value || 0),
        by_status: byStatus.rows.map((r) => ({ ...r, label: LEAD_STATUS_LABELS[r.status] || r.status })),
        sources: sources.rows,
        stale_count: (await db.query(`SELECT COUNT(*)::int AS n FROM crm.crm_leads WHERE deleted_at IS NULL AND status = 'new' AND created_at < NOW() - INTERVAL '14 days'`)).rows[0].n,
        stale: stale.rows,
      };
    }, {}),
    safePart(async () => {
      const [month, byStatus, byOwner] = await Promise.all([
        db.query(`SELECT COUNT(*) FILTER (WHERE scheduled_at >= date_trunc('month', NOW()) AND scheduled_at < date_trunc('month', NOW()) + INTERVAL '1 month')::int AS planned_month,
                         COUNT(*) FILTER (WHERE completed_at >= date_trunc('month', NOW()) OR (status IN ('completed', 'visited_pending_followup') AND updated_at >= date_trunc('month', NOW())))::int AS done_month,
                         COUNT(*) FILTER (WHERE status = 'scheduled' AND scheduled_at < NOW())::int AS overdue,
                         COUNT(*) FILTER (WHERE status = 'visited_pending_followup')::int AS pending_followup
                    FROM crm.crm_activities WHERE deleted_at IS NULL`),
        db.query(`SELECT status, COUNT(*)::int AS total FROM crm.crm_activities WHERE deleted_at IS NULL GROUP BY 1 ORDER BY 2 DESC`),
        db.query(`SELECT COALESCE(u.fullname, u.email) AS owner,
                         COUNT(*) FILTER (WHERE a.status IN ('completed', 'visited_pending_followup') AND COALESCE(a.completed_at, a.updated_at) >= date_trunc('month', NOW()))::int AS done,
                         COUNT(*) FILTER (WHERE a.status = 'scheduled' AND a.scheduled_at < NOW())::int AS overdue,
                         COUNT(*) FILTER (WHERE a.status = 'visited_pending_followup')::int AS pending_followup
                    FROM crm.crm_activities a JOIN public.users u ON u.id = a.owner_user_id
                   WHERE a.deleted_at IS NULL GROUP BY 1
                  HAVING COUNT(*) FILTER (WHERE a.status IN ('scheduled', 'visited_pending_followup', 'completed')) > 0
                   ORDER BY 4 DESC, 3 DESC LIMIT 10`),
      ]);
      return { ...month.rows[0], by_status: byStatus.rows.map((r) => ({ ...r, label: ACTIVITY_STATUS_LABELS[r.status] || r.status })), by_owner: byOwner.rows };
    }, {}),
    safePart(async () => {
      const { rows } = await db.query(
        `SELECT (SELECT COUNT(*)::int FROM crm.crm_accounts WHERE deleted_at IS NULL) AS accounts,
                (SELECT COUNT(*)::int FROM crm.crm_contacts WHERE deleted_at IS NULL) AS contacts,
                (SELECT COUNT(*)::int FROM crm.crm_accounts a WHERE a.deleted_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM crm.crm_contacts c WHERE c.account_id = a.id AND c.deleted_at IS NULL)) AS without_contacts,
                (SELECT COUNT(*)::int FROM crm.crm_accounts a WHERE a.deleted_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM crm.crm_opportunities o WHERE o.account_id = a.id AND o.deleted_at IS NULL AND o.status = 'open')) AS without_open_opportunity`,
      );
      const byClass = await db.query(`SELECT COALESCE(classification, 'normal') AS classification, COUNT(*)::int AS total
                                        FROM crm.crm_accounts WHERE deleted_at IS NULL GROUP BY 1 ORDER BY 2 DESC`);
      return { ...rows[0], by_classification: byClass.rows };
    }, {}),
    safePart(async () => {
      const { rows } = await db.query(
        `SELECT p.id, p.account_id, p.name, p.target_amount, p.period_start, p.period_end, a.account_name,
                COALESCE(u.fullname, u.email) AS seller,
                COALESCE((SELECT SUM(COALESCE(o.actual_amount, o.estimated_amount, 0)) FROM crm.crm_opportunities o
                           WHERE o.account_id = p.account_id AND o.deleted_at IS NULL AND o.status = 'won'
                             AND (p.period_start IS NULL OR o.actual_close_date >= p.period_start)
                             AND (p.period_end IS NULL OR o.actual_close_date <= p.period_end)), 0)::numeric AS sold_amount
           FROM crm.crm_account_plans p
           JOIN crm.crm_accounts a ON a.id = p.account_id
           LEFT JOIN public.users u ON u.id = p.seller_user_id
          WHERE p.deleted_at IS NULL AND p.status = 'active'
          ORDER BY p.target_amount DESC LIMIT 12`,
      );
      const plans = rows.map((r) => ({ ...r, target_amount: Number(r.target_amount || 0), sold_amount: Number(r.sold_amount || 0),
        progress_pct: Number(r.target_amount) > 0 ? Math.round((Number(r.sold_amount) / Number(r.target_amount)) * 100) : null }));
      return { active: plans.length, target_total: plans.reduce((s, p) => s + p.target_amount, 0), sold_total: plans.reduce((s, p) => s + p.sold_amount, 0), plans };
    }, { active: 0, plans: [] }),
    safePart(async () => {
      const [byStatus, flags, review] = await Promise.all([
        db.query(`SELECT status, COUNT(*)::int AS total, ROUND(AVG(health_score)::numeric, 0) AS avg_health
                    FROM crm.crm_blue_sheets WHERE deleted_at IS NULL GROUP BY 1 ORDER BY 2 DESC`),
        db.query(`SELECT COUNT(*)::int AS open_critical FROM crm.crm_red_flags
                   WHERE deleted_at IS NULL AND status = 'open' AND severity IN ('critical', 'high')`).catch(() => ({ rows: [{ open_critical: null }] })),
        // account_id llega con la migración 354; antes el Blue Sheet colgaba de la oportunidad.
        db.query(`SELECT bs.id, a.id AS account_id, a.account_name, bs.updated_at FROM crm.crm_blue_sheets bs
                    LEFT JOIN crm.crm_opportunities o ON o.id = bs.opportunity_id
                    JOIN crm.crm_accounts a ON a.id = COALESCE((to_jsonb(bs)->>'account_id')::uuid, o.account_id)
                   WHERE bs.deleted_at IS NULL AND bs.status = 'ready_for_review' ORDER BY bs.updated_at ASC LIMIT 8`),
      ]);
      return {
        by_status: byStatus.rows.map((r) => ({ ...r, label: BS_STATUS_LABELS[r.status] || r.status })),
        total: byStatus.rows.reduce((s, r) => s + r.total, 0),
        open_critical_flags: flags.rows[0]?.open_critical,
        to_review: review.rows,
      };
    }, {}),
  ]);
  return { executive, leads, activities, accounts, plans, blue_sheets: blueSheets };
}

module.exports = { getTiAssets, getAssignments, getBusinessCaseTimes, getConsumableTimes, getConsumableLeadTimes, getCrm, CATEGORY_LABELS, LEAD_MILESTONES };
