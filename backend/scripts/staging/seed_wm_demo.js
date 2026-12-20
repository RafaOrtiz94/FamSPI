// Semilla de demo/capacitación de Work Management SOLO para el staging local.
// Crea el espacio "Comercial · Demo" con proyectos ligados a cuentas/oportunidades del CRM demo
// (seed_crm_demo.js debe haberse corrido antes), tableros, tareas en todos los estados,
// responsables, checklists, comentarios y su actividad reflejada en el CRM.
// Idempotente: borra y vuelve a crear todo lo del espacio demo.
// Uso: STAGING_DATABASE_URL=postgres://...@localhost:5544/famspi_staging node scripts/staging/seed_wm_demo.js
const { Client } = require("pg");

const URL = process.env.STAGING_DATABASE_URL || "";
if (!/localhost|127\.0\.0\.1/.test(URL) || !/famspi_staging/.test(URL)) {
  console.error("Solo corre contra el staging local (localhost/famspi_staging).");
  process.exit(1);
}
const WS_NAME = "Comercial · Demo capacitación";

let seed = 20261207;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const TODAY = new Date();

const GROUPS = ["Preparación", "Con el cliente", "Cierre y entrega"];
const TASKS = [
  ["Levantar requerimiento técnico del laboratorio", "visit", 0],
  ["Armar comparativo de equipos y reactivos", "task", 0],
  ["Validar disponibilidad con Operaciones", "task", 0],
  ["Revisar pliegos / términos de referencia", "task", 0],
  ["Presentar la oferta al comprador económico", "meeting", 1],
  ["Demo del analizador en sitio", "visit", 1],
  ["Resolver objeciones de precio", "meeting", 1],
  ["Enviar proforma ajustada", "task", 1],
  ["Recoger firma del contrato", "task", 2],
  ["Coordinar entrega e instalación", "task", 2],
  ["Agendar capacitación al personal", "task", 2],
  ["Confirmar primer pedido de consumibles", "task", 2],
];
const CHECKS = ["Confirmar contacto", "Adjuntar documento", "Validar con jefe comercial", "Registrar en el CRM"];
const COMMENTS = ["Cliente pidió mover la reunión al jueves.", "Ya enviamos la información técnica.", "Esperando respuesta de compras públicas.", "El jefe de laboratorio está de acuerdo, falta gerencia.", "Ojo: la competencia ofreció comodato."];

(async () => {
  const c = new Client({ connectionString: URL });
  await c.connect();
  const q = (sql, params) => c.query(sql, params);
  const ins = async (table, row) => {
    const keys = Object.keys(row);
    const { rows } = await q(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")}) RETURNING *`, Object.values(row));
    return rows[0];
  };
  try {
    await q("BEGIN");
    // ── limpieza ────────────────────────────────────────────────────────────
    const ws = `(SELECT id FROM work_management.workspaces WHERE name = '${WS_NAME}')`;
    const pj = `(SELECT id FROM work_management.projects WHERE workspace_id IN ${ws})`;
    const it = `(SELECT id FROM work_management.items WHERE project_id IN ${pj})`;
    await q(`DELETE FROM crm.crm_activities WHERE id IN (SELECT crm_activity_id FROM work_management.items WHERE project_id IN ${pj} AND crm_activity_id IS NOT NULL)`);
    for (const sql of [
      `DELETE FROM work_management.comments WHERE item_id IN ${it}`,
      `DELETE FROM work_management.checklist_items WHERE checklist_id IN (SELECT id FROM work_management.checklists WHERE item_id IN ${it})`,
      `DELETE FROM work_management.checklists WHERE item_id IN ${it}`,
      `DELETE FROM work_management.item_assignees WHERE item_id IN ${it}`,
      `DELETE FROM work_management.followers WHERE item_id IN ${it}`,
      `DELETE FROM work_management.attachments WHERE item_id IN ${it}`,
      `DELETE FROM work_management.work_activity_log WHERE workspace_id IN ${ws} OR project_id IN ${pj}`,
      `DELETE FROM work_management.items WHERE project_id IN ${pj}`,
      `DELETE FROM work_management.board_groups WHERE board_id IN (SELECT id FROM work_management.boards WHERE project_id IN ${pj})`,
      `DELETE FROM work_management.boards WHERE project_id IN ${pj}`,
      `DELETE FROM work_management.project_members WHERE project_id IN ${pj}`,
      `DELETE FROM work_management.spi_links WHERE entity_type = 'project' AND entity_id IN ${pj}`,
      `DELETE FROM work_management.projects WHERE workspace_id IN ${ws}`,
      `DELETE FROM work_management.workspace_members WHERE workspace_id IN ${ws}`,
      `DELETE FROM work_management.workspaces WHERE name = '${WS_NAME}'`,
    ]) await q(sql);

    // ── personas ────────────────────────────────────────────────────────────
    const { rows: users } = await q(`SELECT id, email, role FROM users WHERE email LIKE 'prueba.%@staging.invalid' OR role IN ('comercial','jefe_comercial','backoffice_comercial') ORDER BY id`);
    const trainee = users.find((u) => u.email === "prueba.comercial@staging.invalid");
    const boss = users.find((u) => u.role === "jefe_comercial") || trainee;
    const sellers = [trainee, ...users.filter((u) => u.role === "comercial" && u.id !== trainee.id).slice(0, 4)];
    const backoffice = users.find((u) => u.role === "backoffice_comercial");
    const team = [...new Set([boss, ...sellers, backoffice].filter(Boolean))];

    const workspace = await ins("work_management.workspaces", {
      name: WS_NAME, description: "Proyectos comerciales de la cartera demo: cada proyecto sigue una oportunidad del CRM.",
      visibility: "company", color: "#2563eb", icon: "briefcase", owner_user_id: boss.id, created_by: boss.id, updated_by: boss.id,
    });
    for (const u of team) {
      await ins("work_management.workspace_members", { workspace_id: workspace.id, user_id: u.id, member_role: u.id === boss.id ? "owner" : "member", created_by: boss.id });
    }

    // ── proyectos: oportunidades abiertas de la cartera demo ─────────────────
    const { rows: opps } = await q(`
      SELECT o.id, o.name, o.account_id, o.owner_user_id, a.account_name
        FROM crm.crm_opportunities o JOIN crm.crm_accounts a ON a.id = o.account_id
       WHERE o.opportunity_code LIKE 'OPP-DEMO-%' AND o.status = 'open'
       ORDER BY (o.owner_user_id = $1) DESC, o.estimated_amount DESC LIMIT 9`, [trainee.id]);
    const projectStatuses = ["active", "active", "active", "active", "active", "on_hold", "active", "completed", "active"];
    let itemCount = 0;
    let crmCount = 0;
    const projectSpecs = [
      ...opps.map((o, i) => ({ name: o.name, opp: o, status: projectStatuses[i] || "active", type: "crm" })),
      { name: "Plan de visitas Q1 2027 – Sierra centro", status: "active", type: "general" },
      { name: "Feria de laboratorio clínico 2027", status: "draft", type: "general" },
    ];
    for (const spec of projectSpecs) {
      const owner = spec.opp ? (team.find((u) => u.id === spec.opp.owner_user_id) || trainee) : boss;
      const start = addDays(TODAY, -int(10, 60));
      const project = await ins("work_management.projects", {
        workspace_id: workspace.id, name: spec.name.slice(0, 200),
        description: spec.opp ? `Seguimiento de la oportunidad en ${spec.opp.account_name}.` : "Proyecto interno del equipo comercial.",
        project_type: spec.type, status: spec.status, priority: pick(["medium", "high", "high", "critical"]),
        origin_module: spec.opp ? "crm" : null, origin_entity_type: spec.opp ? "opportunity" : null, origin_entity_id: spec.opp?.id || null,
        crm_account_id: spec.opp?.account_id || null, crm_opportunity_id: spec.opp?.id || null,
        owner_user_id: owner.id, start_date: start, due_date: addDays(start, int(45, 120)),
        created_by: owner.id, updated_by: owner.id, created_at: start,
      });
      const members = [...new Set([owner, boss, backoffice, pick(sellers)].filter(Boolean))];
      for (const u of members) {
        await ins("work_management.project_members", { project_id: project.id, user_id: u.id, member_role: u.id === owner.id ? "owner" : "member", created_by: owner.id });
      }
      const board = await ins("work_management.boards", { project_id: project.id, name: "Tablero", board_type: "kanban", position: 0, is_default: true, created_by: owner.id, updated_by: owner.id });
      const groups = [];
      for (let g = 0; g < GROUPS.length; g += 1) {
        groups.push(await ins("work_management.board_groups", { board_id: board.id, name: GROUPS[g], color: ["#0ea5e9", "#6366f1", "#10b981"][g], position: g, created_by: owner.id, updated_by: owner.id }));
      }
      // Avance del proyecto: las tareas de fases anteriores están más hechas.
      const phase = spec.status === "completed" ? 3 : spec.status === "draft" ? 0 : int(0, 2);
      const tasks = TASKS.filter(() => rnd() < 0.75).slice(0, int(6, 10));
      let order = 0;
      for (const [title, itemType, groupIdx] of tasks) {
        const status = spec.status === "completed" ? "done"
          : groupIdx < phase ? pick(["done", "done", "done", "cancelled"])
            : groupIdx === phase ? pick(["in_progress", "in_progress", "todo", "blocked", "done"])
              : "todo";
        const due = addDays(TODAY, groupIdx < phase ? -int(5, 40) : groupIdx === phase ? int(-6, 10) : int(10, 45));
        const assignee = groupIdx === 2 && backoffice && rnd() < 0.4 ? backoffice : owner;
        order += 1;
        const item = await ins("work_management.items", {
          project_id: project.id, board_id: board.id, group_id: groups[groupIdx].id, title, item_type: itemType,
          description: spec.opp ? `${title} – ${spec.opp.account_name}.` : title,
          status, priority: pick(["low", "medium", "medium", "high", "critical"]),
          completion_pct: status === "done" ? 100 : status === "in_progress" ? int(20, 80) : 0,
          planned_start_at: addDays(due, -int(3, 12)), planned_end_at: due,
          started_at: ["in_progress", "done", "blocked"].includes(status) ? addDays(due, -int(2, 8)) : null,
          completed_at: status === "done" ? addDays(due, -int(0, 3)) : null,
          created_by: owner.id, updated_by: owner.id, sort_order: order, created_at: addDays(due, -int(14, 30)),
        });
        itemCount += 1;
        await ins("work_management.item_assignees", { item_id: item.id, user_id: assignee.id, assigned_by: owner.id });
        if (rnd() < 0.35) {
          const helper = pick(team.filter((u) => u.id !== assignee.id));
          if (helper) await ins("work_management.followers", { item_id: item.id, user_id: helper.id, context: "support", assigned_by: owner.id });
        }
        if (rnd() < 0.5) {
          const cl = await ins("work_management.checklists", { item_id: item.id, title: "Pasos", position: 0, created_by: owner.id });
          const nChecks = int(2, 4);
          for (let k = 0; k < nChecks; k += 1) {
            const done = status === "done" || rnd() < 0.4;
            await ins("work_management.checklist_items", { checklist_id: cl.id, title: CHECKS[k], is_done: done, done_at: done ? addDays(due, -1) : null, done_by: done ? assignee.id : null, position: k, created_by: owner.id });
          }
        }
        if (rnd() < 0.45) await ins("work_management.comments", { item_id: item.id, body: pick(COMMENTS), created_by: pick(members).id });
        // Reflejo en el CRM (mismo criterio que syncCrmActivityForItem).
        if (spec.opp && status !== "cancelled") {
          const act = await ins("crm.crm_activities", {
            opportunity_id: spec.opp.id, account_id: spec.opp.account_id, activity_type: "tarea", subject: title,
            description: `Origen: Work Management\nProyecto: ${project.name}\nItem ID: ${item.id}`,
            scheduled_at: due, completed_at: status === "done" ? item.completed_at : null, owner_user_id: assignee.id,
            status: status === "done" ? "completed" : "scheduled", source_module: "work_management", created_by: owner.id, updated_by: owner.id,
          });
          await q("UPDATE work_management.items SET crm_activity_id = $1 WHERE id = $2", [act.id, item.id]);
          crmCount += 1;
        }
      }
    }
    await q("COMMIT");
    console.log(JSON.stringify({ espacio: WS_NAME, proyectos: projectSpecs.length, tareas: itemCount, actividades_crm: crmCount, miembros: team.length }, null, 2));
  } catch (err) {
    await q("ROLLBACK");
    console.error(err);
    process.exitCode = 1;
  } finally {
    await c.end();
  }
})();
