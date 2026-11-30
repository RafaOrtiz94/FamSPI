// Inicio de Gerencia General: lo que solo gerencia decide ("Te toca") y el panorama del negocio.
// Cada fuente se consulta por separado y protegida: si una falla, el resto del inicio se muestra
// y la sección afectada llega con `error`.
const db = require("../../config/db");
const logger = require("../../config/logger");
const { getCommercialHome } = require("./commercialHome.service");

const DEFAULT_ITEMS = 5;
const MAX_ITEMS = 50;
const STALE_DAYS = 7;

const PRIVATE_TERMINAL = ["rejected", "delivered_signed", "cancelled", "completed"];
const PUBLIC_TERMINAL = ["rejected", "delivered_signed", "cancelled", "completed", "no_stock"];
const NOT_BC = "COALESCE(request_type, 'purchase') <> 'business_case'";

const privatePath = (id) => `/dashboard/purchases/workspace?tab=private&requestId=${id}&requestType=private`;
const publicPath = (id) => `/dashboard/purchases/workspace?tab=public&requestId=${id}&requestType=public`;
const bcPath = (id) => `/dashboard/business-case/workspace/${id}`;

async function safe(label, fn, fallback) {
  try {
    return await fn();
  } catch (error) {
    logger.warn({ err: error?.message, section: label }, "[GERENCIA_HOME] fuente no disponible");
    return { ...fallback, error: true };
  }
}

// ── Te toca ─────────────────────────────────────────────────────────────

// Contratos de compra privada con firma del cliente, esperando la decisión de gerencia.
async function contractsToApprove(limit = DEFAULT_ITEMS) {
  const { rows } = await db.query(
    `SELECT id, COALESCE(client_snapshot->>'commercial_name', client_snapshot->>'name', 'Cliente') AS label,
            offer_kind, updated_at, COUNT(*) OVER() AS total
       FROM private_purchase_requests
      WHERE status = 'pending_contract_approval'
        AND manager_contract_decision IS NULL
      ORDER BY updated_at ASC
      LIMIT $1`,
    [limit],
  );
  return {
    count: Number(rows[0]?.total || 0),
    items: rows.map((r) => ({ id: r.id, label: r.label, hint: `Compra privada · ${r.offer_kind || "venta"}`, since: r.updated_at, path: privatePath(r.id) })),
  };
}

// Proformas del proveedor subidas y sin la versión firmada por gerencia (privadas y públicas).
async function proformasToSign(limit = DEFAULT_ITEMS) {
  const { rows } = await db.query(
    `SELECT * FROM (
       SELECT id::text AS id, COALESCE(client_snapshot->>'commercial_name', client_snapshot->>'name', 'Cliente') AS label,
              'private' AS kind, updated_at
         FROM private_purchase_requests
        WHERE extra->>'proforma_file_id' IS NOT NULL
          AND extra->>'proforma_signed_file_id' IS NULL
          AND status::text <> ALL($1::text[])
       UNION ALL
       SELECT id::text AS id, COALESCE(client_name, 'Cliente') AS label, 'public' AS kind, updated_at
         FROM equipment_purchase_requests
        WHERE ${NOT_BC} AND status::text = 'waiting_signed_proforma'
     ) p
     ORDER BY updated_at ASC`,
    [PRIVATE_TERMINAL],
  );
  return {
    count: rows.length,
    items: rows.slice(0, limit).map((r) => ({
      id: r.id,
      label: r.label,
      hint: r.kind === "private" ? "Compra privada" : "Compra pública",
      since: r.updated_at,
      path: r.kind === "private" ? privatePath(r.id) : publicPath(r.id),
    })),
  };
}

// Requisiciones de personal: el primer paso ("pendiente") lo revisa Gerencia General.
async function personnelToReview(limit = DEFAULT_ITEMS) {
  const { rows } = await db.query(
    `SELECT pr.id, pr.request_number, pr.position_title, pr.quantity, pr.urgency_level, pr.created_at,
            d.name AS department, COUNT(*) OVER() AS total
       FROM personnel_requests pr
       LEFT JOIN departments d ON d.id = pr.department_id
      WHERE pr.status = 'pendiente'
      ORDER BY pr.created_at ASC
      LIMIT $1`,
    [limit],
  );
  return {
    count: Number(rows[0]?.total || 0),
    items: rows.map((r) => ({
      id: r.id,
      label: `${r.position_title || "Cargo"}${Number(r.quantity) > 1 ? ` ×${r.quantity}` : ""}`,
      hint: [r.department, r.urgency_level ? `urgencia ${String(r.urgency_level).toLowerCase()}` : null].filter(Boolean).join(" · ") || "Requisición de personal",
      since: r.created_at,
      path: `/dashboard/talento-humano/workspace-personal/${r.id}`,
    })),
  };
}

// Permisos y vacaciones que esperan la aprobación de este usuario (jefes y Talento Humano).
async function leaveToApprove(user, limit = DEFAULT_ITEMS) {
  const permisosService = require("../permisos/permisos.service");
  const rows = (await permisosService.listarPendientes({ stage: "pending", approver: user })) || [];
  return {
    count: rows.length,
    items: rows.slice(0, limit).map((r) => ({
      id: r.id,
      label: r.user_fullname || r.user_email || r.fullname || "Colaborador",
      hint: `${r.tipo_solicitud === "vacaciones" ? "Vacaciones" : "Permiso"}${r.fecha_inicio ? ` · desde ${String(r.fecha_inicio).slice(0, 10)}` : ""}`,
      since: r.created_at || r.fecha_solicitud || null,
      path: "/dashboard/talento-humano/permisos",
    })),
  };
}

// Apelaciones de factibilidad rechazada que resuelve jefe comercial o gerencia.
async function appealsToResolve(limit = DEFAULT_ITEMS) {
  const { rows } = await db.query(
    `SELECT business_case_id, COALESCE(client_name, 'Business Case') AS label, updated_at, COUNT(*) OVER() AS total
       FROM v_business_cases
      WHERE modern_bc_metadata->'feasibility_appeal'->>'status' = 'pending'
      ORDER BY updated_at ASC
      LIMIT $1`,
    [limit],
  );
  return {
    count: Number(rows[0]?.total || 0),
    items: rows.map((r) => ({ id: r.business_case_id, label: r.label, hint: "Apelación de factibilidad", since: r.updated_at, path: bcPath(r.business_case_id) })),
  };
}

// ── Panorama ───────────────────────────────────────────────────────────

async function purchasesOverview() {
  const { rows } = await db.query(
    `WITH all_purchases AS (
       SELECT 'private' AS kind, id::text AS id,
              COALESCE(client_snapshot->>'commercial_name', client_snapshot->>'name', 'Cliente') AS label,
              status::text AS status, updated_at, created_at,
              (status::text <> ALL($1::text[])) AS active,
              status::text = 'delivered_signed' AS delivered
         FROM private_purchase_requests
       UNION ALL
       SELECT 'public', id::text, COALESCE(client_name, 'Cliente'), status::text, updated_at, created_at,
              (status::text <> ALL($2::text[])),
              status::text IN ('delivered_signed', 'completed')
         FROM equipment_purchase_requests
        WHERE ${NOT_BC}
     )
     SELECT kind, id, label, status, updated_at, created_at, active, delivered FROM all_purchases`,
    [PRIVATE_TERMINAL, PUBLIC_TERMINAL],
  );
  const now = Date.now();
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const active = rows.filter((r) => r.active);
  const stale = active
    .filter((r) => r.updated_at && now - new Date(r.updated_at).getTime() > STALE_DAYS * 86400000)
    .sort((a, b) => new Date(a.updated_at) - new Date(b.updated_at));
  return {
    active: active.length,
    active_private: active.filter((r) => r.kind === "private").length,
    active_public: active.filter((r) => r.kind === "public").length,
    created_month: rows.filter((r) => r.created_at && new Date(r.created_at) >= monthStart).length,
    delivered_month: rows.filter((r) => r.delivered && r.updated_at && new Date(r.updated_at) >= monthStart).length,
    stale_days: STALE_DAYS,
    stale_count: stale.length,
    stale: stale.slice(0, DEFAULT_ITEMS).map((r) => ({
      id: r.id,
      label: r.label,
      status: r.status,
      kind: r.kind,
      since: r.updated_at,
      path: r.kind === "private" ? privatePath(r.id) : publicPath(r.id),
    })),
  };
}

async function businessCaseOverview() {
  const { rows } = await db.query(
    `SELECT COUNT(*) FILTER (WHERE COALESCE(status::text, '') NOT IN ('cancelled', 'rejected', 'completed'))::int AS active,
            COUNT(*) FILTER (WHERE bc_stage = 'esperando_calculos')::int AS awaiting_feasibility
       FROM v_business_cases`,
  );
  const slaService = require("../business-case/businessCaseSla.service");
  const atRisk = await slaService.getAtRiskBcs().catch(() => []);
  return {
    active: rows[0]?.active || 0,
    awaiting_feasibility: rows[0]?.awaiting_feasibility || 0,
    at_risk_count: atRisk.length,
    at_risk: atRisk.slice(0, DEFAULT_ITEMS).map((r) => ({
      id: r.businessCaseId || r.business_case_id,
      label: r.clientName || r.client_name || "Business Case",
      state: r.canonicalState || r.canonical_state || null,
      path: bcPath(r.businessCaseId || r.business_case_id),
    })),
  };
}

// Cumplimiento del equipo comercial en el mes (misma fuente que el inicio del jefe comercial).
async function commercialOverview(user) {
  const home = await getCommercialHome(user);
  const team = Array.isArray(home?.team) ? home.team : [];
  const targets = team.reduce((sum, m) => sum + (m.targets_count || 0), 0);
  const visited = team.reduce((sum, m) => sum + (m.targets_visited || 0), 0);
  const withoutSchedule = team.filter((m) => !m.schedule_id || !["approved", "pending_approval"].includes(m.status));
  return {
    month: home?.today?.month || null,
    year: home?.today?.year || null,
    advisors: team.length,
    coverage: targets ? Math.round((visited / targets) * 100) : 0,
    clients_planned: targets,
    clients_visited: visited,
    today_planned: team.reduce((sum, m) => sum + (m.today_planned || 0), 0),
    today_visited: team.reduce((sum, m) => sum + (m.today_visited || 0), 0),
    without_schedule: withoutSchedule.length,
    approvals_pending: home?.approvals_pending || 0,
  };
}

// Consumibles: mismo bloque de indicadores que ve Operaciones (gerencia está en ese grupo).
async function consumablesOverview(user) {
  const { getKpis } = require("../consumable-files/consumableKpis.service");
  const kpis = await getKpis({ user });
  const ops = kpis?.operations || {};
  return {
    value_month: Number(ops.value_month || 0),
    extras_pending: ops.extras_pending || 0,
    swaps_pending: ops.swaps_pending || 0,
    receipts_discrepancy: ops.receipts_discrepancy || 0,
    lines_without_price: ops.lines_without_price || 0,
  };
}

async function getGerenciaHome(user, { itemsLimit } = {}) {
  // El inicio muestra 5 por sección; la página de contratos pide la lista completa.
  const limit = Math.min(MAX_ITEMS, Math.max(1, Number(itemsLimit) || DEFAULT_ITEMS));
  const [contracts, proformas, personnel, leave, appeals, purchases, businessCases, commercial, consumables] = await Promise.all([
    safe("contracts", () => contractsToApprove(limit), { count: 0, items: [] }),
    safe("proformas", () => proformasToSign(limit), { count: 0, items: [] }),
    safe("personnel", () => personnelToReview(limit), { count: 0, items: [] }),
    safe("leave", () => leaveToApprove(user, limit), { count: 0, items: [] }),
    safe("appeals", () => appealsToResolve(limit), { count: 0, items: [] }),
    safe("purchases", purchasesOverview, {}),
    safe("business_cases", businessCaseOverview, {}),
    safe("commercial", () => commercialOverview(user), {}),
    safe("consumables", () => consumablesOverview(user), {}),
  ]);

  const actions = [
    { key: "contracts", title: "Contratos por aprobar", description: "Compras privadas con el contrato firmado por el cliente.", path: "/dashboard/gerencia/aprobaciones-contratos", ...contracts },
    { key: "proformas", title: "Proformas por firmar", description: "Proformas del proveedor que esperan tu firma para habilitar el contrato.", path: "/dashboard/gerencia/aprobaciones-contratos", ...proformas },
    { key: "personnel", title: "Requisiciones de personal", description: "Solicitudes de nuevo personal en su primera revisión.", path: "/dashboard/talento-humano/workspace-personal", ...personnel },
    { key: "leave", title: "Permisos y vacaciones", description: "Solicitudes de jefaturas y Talento Humano que apruebas tú.", path: "/dashboard/talento-humano/permisos", ...leave },
    { key: "appeals", title: "Apelaciones de factibilidad", description: "Business Case no factibles cuyo asesor pidió revisión.", path: "/dashboard/business-case", ...appeals },
  ];

  return {
    generated_at: new Date().toISOString(),
    actions,
    pending_total: actions.reduce((sum, a) => sum + (Number(a.count) || 0), 0),
    purchases,
    business_cases: businessCases,
    commercial,
    consumables,
  };
}

module.exports = { getGerenciaHome };
