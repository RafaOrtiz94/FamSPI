/**
 * Cartera de demostración del CRM-Fam para presentar el módulo y capacitar al personal.
 * Solo admite la base local famspi_staging; nunca puede ejecutarse contra Neon.
 * Es idempotente: borra y vuelve a crear SOLO lo suyo (cuentas con RUC 179990…, leads LD-DEMO-*,
 * oportunidades OPP-DEMO-* y las campañas de DEMO_CAMPAIGNS).
 *
 * Uso: STAGING_DATABASE_URL=postgres://famspi_staging:<clave>@localhost:5544/famspi_staging \
 *      node scripts/staging/seed_crm_demo.js
 */
const { Client } = require("pg");
const calc = require("../../src/modules/crm-fam/crm.calculators");

const TODAY = new Date("2026-12-07T12:00:00Z");
const RUC_PREFIX = "179990";

// ── utilidades deterministas ────────────────────────────────────────────────
let seed = 20261207;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const chance = (p) => rnd() < p;
const shuffle = (arr) => arr.map((v) => [rnd(), v]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const iso = (d) => d.toISOString().slice(0, 10);
const round = (n, step = 100) => Math.round(n / step) * step;

function localTarget() {
  const raw = process.env.STAGING_DATABASE_URL;
  if (!raw) throw new Error("Falta STAGING_DATABASE_URL");
  const target = new URL(raw);
  if (!["localhost", "127.0.0.1"].includes(target.hostname) || target.pathname !== "/famspi_staging") {
    throw new Error("Este seed solo se permite en localhost/famspi_staging");
  }
  return target;
}

// ── catálogos de contenido ──────────────────────────────────────────────────
const CITIES = [
  ["Pichincha", "Quito", 14], ["Guayas", "Guayaquil", 12], ["Azuay", "Cuenca", 7], ["Tungurahua", "Ambato", 6],
  ["Chimborazo", "Riobamba", 4], ["Loja", "Loja", 4], ["Manabí", "Manta", 4], ["Manabí", "Portoviejo", 3],
  ["El Oro", "Machala", 4], ["Imbabura", "Ibarra", 4], ["Cotopaxi", "Latacunga", 3],
  ["Santo Domingo de los Tsáchilas", "Santo Domingo", 3], ["Esmeraldas", "Esmeraldas", 2], ["Los Ríos", "Babahoyo", 2],
  ["Santa Elena", "Salinas", 2], ["Cañar", "Azogues", 2],
];
const PRIVATE_PREFIX = ["Laboratorio Clínico", "Laboratorio Clínico", "Laboratorio", "Clínica", "Hospital", "Centro Médico", "Laboratorio de Análisis"];
const PRIVATE_NAMES = ["San Gabriel", "Santa Lucía", "Los Andes", "Bioanálisis", "Vida Sana", "La Merced", "Biolab", "Diagnostika", "San Francisco",
  "Pasteur", "Galeno", "Santa Inés", "Metropolitano", "Del Valle", "Alfa Lab", "Medilab", "Integral", "Kennedy Norte", "La Pradera", "Biocentro",
  "San Rafael", "Nova Diagnóstico", "Monte Sinaí", "Ecuamed", "Sur Andino", "Cristo Rey", "Panamericano", "Interlab", "Santa Cecilia", "Bio Salud",
  "Los Ceibos", "Austral", "Primavera", "Clinilab", "Esperanza", "Imbalab", "Cotolab", "Machala Lab", "Manta Diagnóstico", "Riolab", "Del Pacífico",
  "Pichincha Lab", "Tungulab", "La Floresta", "San Juan de Dios", "Mediagnóstico", "Equilab", "Biomédica", "Quitumbe", "El Batán"];
const PUBLIC_ACCOUNTS = ["Hospital General Docente de Calderón", "Hospital Provincial General Docente de Riobamba", "Hospital General Ambato",
  "Hospital de Especialidades del Sur", "Hospital General Machala", "Hospital Básico de Latacunga", "Hospital General de Manta",
  "Hospital Isidro Ayora de Loja", "Hospital San Vicente de Paúl Ibarra", "Hospital General Santo Domingo", "Hospital Delfina Torres de Esmeraldas",
  "Hospital Martín Icaza Babahoyo", "Hospital General Liborio Panchana", "Hospital Homero Castanier Azogues", "Hospital de Especialidades Portoviejo",
  "Hospital Vicente Corral Moscoso"];
const NGOS = ["Fundación Hospitalaria Sonrisas", "Patronato Provincial de Salud", "Fundación Médica del Austro", "Cruz Solidaria Banco de Sangre"];

const FIRST = ["María", "José", "Ana", "Carlos", "Lucía", "Andrés", "Gabriela", "Diego", "Paola", "Fernando", "Verónica", "Santiago", "Daniela",
  "Juan Pablo", "Carolina", "Esteban", "Mónica", "Ricardo", "Patricia", "Marco", "Silvia", "Luis", "Natalia", "Jorge", "Cristina", "Pablo",
  "Andrea", "Héctor", "Valeria", "Roberto", "Elena", "Francisco", "Sofía", "Iván", "Rocío", "Gustavo", "Tatiana", "Edison", "Karina", "Wilson"];
const LAST = ["Andrade", "Benítez", "Cevallos", "Delgado", "Espinoza", "Flores", "Guerrero", "Herrera", "Iturralde", "Jaramillo", "León", "Mera",
  "Naranjo", "Ortega", "Paredes", "Quintana", "Ríos", "Salazar", "Torres", "Ubidia", "Vásquez", "Yépez", "Zambrano", "Cárdenas", "Moreno",
  "Pazmiño", "Villacís", "Arias", "Chávez", "Mosquera", "Proaño", "Sarmiento", "Tapia", "Valencia", "Burbano", "Cordero"];
const JOBS = [
  ["Gerente General", "Gerencia", "economic_buyer"], ["Director Médico", "Dirección Médica", "economic_buyer"],
  ["Jefe de Laboratorio", "Laboratorio", "user_buyer"], ["Bioquímica Responsable", "Laboratorio", "user_buyer"],
  ["Coordinador de Compras", "Compras", "technical_buyer"], ["Jefe Administrativo Financiero", "Finanzas", "economic_buyer"],
  ["Tecnólogo Médico", "Laboratorio", "user_buyer"], ["Ingeniero Biomédico", "Mantenimiento", "technical_buyer"],
  ["Analista de Contratación Pública", "Compras Públicas", "technical_buyer"], ["Coordinadora de Calidad", "Calidad", "coach"],
];
const PRODUCTS = [
  ["cobas c 311", "QC-C311", 38000], ["cobas c 501", "QC-C501", 72000], ["cobas e 411", "INM-E411", 56000], ["cobas e 601", "INM-E601", 98000],
  ["cobas pure", "INT-PURE", 145000], ["cobas b 123", "GAS-B123", 21000], ["cobas u 411", "URO-U411", 18000], ["Sysmex XN-550", "HEM-XN550", 33000],
  ["cobas 6800", "MOL-6800", 210000], ["Reactivos química clínica (anual)", "REA-QC", 26000], ["Reactivos inmunología (anual)", "REA-INM", 34000],
  ["Calibradores y controles (anual)", "CAL-CTL", 9000], ["Servicio de mantenimiento preventivo", "SRV-MP", 6500], ["Interfaz LIS e informática", "LIS-INT", 7500],
];
const OPP_THEMES = [
  ["Comodato química clínica", [0, 9, 11]], ["Comodato inmunología", [2, 10, 11]], ["Renovación de contrato de reactivos", [9, 10]],
  ["Automatización del laboratorio", [4, 13]], ["Licitación SERCOP química e inmunología", [1, 3, 9, 10]], ["Gasometría para UCI", [5, 11]],
  ["Uroanálisis automatizado", [6, 11]], ["Hematología completa", [7, 11]], ["Biología molecular", [8]],
  ["Ampliación de capacidad inmunología", [3, 10]], ["Mantenimiento y soporte plurianual", [12, 13]], ["Reemplazo de analizador obsoleto", [0, 2]],
];
const COMPETITORS = [
  ["Abbott Diagnostics", "Plataforma Alinity muy agresiva en precio", "Soporte técnico lento fuera de Quito"],
  ["Siemens Healthineers", "Marca reconocida en hospitales públicos", "Reactivos con vencimiento corto"],
  ["Beckman Coulter", "Buen menú de inmunología", "Pocos ingenieros de campo en el país"],
  ["Mindray", "Precio de equipo muy bajo", "Menú de pruebas limitado y calidad variable"],
  ["Distribuidor local multimarca", "Relación cercana con compras", "Sin respaldo de fábrica"],
];
const STRENGTHS = [
  ["Servicio", "Ingenieros de campo propios en 4 ciudades con respuesta en 24 h"], ["Producto", "Menú de pruebas más amplio del mercado"],
  ["Relación", "Relación de 8 años con el área de laboratorio"], ["Calidad", "Controles y calibradores trazables con certificado"],
  ["Logística", "Bodega en Quito y Guayaquil, despacho en 48 h"], ["Capacitación", "Plan de capacitación certificado para tecnólogos"],
  ["Informática", "Interfaz LIS ya integrada con su sistema"],
];
const RED_FLAGS = [
  ["No tenemos acceso al comprador económico", "high"], ["El presupuesto aún no está aprobado", "critical"],
  ["El competidor actual tiene contrato vigente hasta el próximo año", "medium"], ["Cambio de gerencia en el cliente", "high"],
  ["El coach dejó la institución", "medium"], ["Pliegos con especificaciones dirigidas a otra marca", "critical"],
  ["Plazo de pago mayor a 120 días", "medium"], ["Falta validar el espacio físico para el equipo", "low"],
];
const ACTIONS = [
  ["Agendar reunión con el gerente general", "reunion"], ["Enviar propuesta técnica actualizada", "propuesta"],
  ["Demostración del equipo en el laboratorio", "demo"], ["Visita técnica para validar espacio y energía", "visita"],
  ["Presentar caso de éxito de cliente similar", "reunion"], ["Confirmar partida presupuestaria con finanzas", "llamada"],
  ["Revisar pliegos con el área legal", "tarea"], ["Llamar al coach para conocer el avance del comité", "llamada"],
];
const ACTIVITY_SUBJECTS = {
  visita: ["Visita de seguimiento al laboratorio", "Visita técnica al área de química", "Visita de cortesía a la jefatura", "Recorrido por el laboratorio con el jefe de área"],
  llamada: ["Llamada de seguimiento de la oferta", "Llamada para confirmar consumo mensual", "Llamada al coach", "Llamada de cobranza coordinada con finanzas"],
  reunion: ["Reunión con gerencia para presentar la propuesta", "Reunión de cierre de contrato", "Reunión con el comité de compras", "Reunión de revisión trimestral"],
  email: ["Envío de proforma actualizada", "Envío de fichas técnicas", "Respuesta a consultas del pliego", "Envío de cronograma de instalación"],
  demo: ["Demostración de cobas pure", "Demostración de interfaz LIS", "Demo de hematología con muestras reales"],
  propuesta: ["Entrega de propuesta económica", "Presentación de oferta técnica"],
  seguimiento: ["Seguimiento de consumo de reactivos", "Seguimiento post instalación", "Seguimiento de satisfacción del cliente"],
  tarea: ["Preparar business case", "Actualizar Blue Sheet de la cuenta", "Revisar historial de compras del cliente"],
};
const OUTCOMES = ["El cliente confirmó interés y pidió proforma formal.", "Se resolvieron dudas técnicas; queda pendiente aprobación de gerencia.",
  "El jefe de laboratorio validó el menú de pruebas.", "Se acordó una demostración para la próxima semana.", "El cliente pidió mejorar el plazo de pago.",
  "Se confirmó que el presupuesto sale en el próximo trimestre.", "Reunión productiva: se definió el cronograma de instalación.",
  "El cliente comparó con la competencia; se enviará análisis de costo por prueba."];
const NOTES = ["El cliente valora mucho el tiempo de respuesta del servicio técnico.", "Hay rotación alta en el personal del laboratorio: reforzar capacitación.",
  "La decisión final la toma el comité de compras, se reúne el primer martes de cada mes.", "Pidieron incluir controles de tercera opinión en la oferta.",
  "Consumo mensual estable, posibilidad de ampliar a inmunología el próximo año.", "La competencia ofreció equipo nuevo sin costo; responder con costo total.",
  "El coach recomienda presentar caso de éxito de un hospital de la misma red.", "Revisar con logística la frecuencia de despacho a la sucursal."];

const DEMO_CAMPAIGNS = ["Lanzamiento cobas pure 2026", "Webinar control de calidad interno", "Feria Laboratorio Clínico Quito 2026",
  "Promoción reactivos fin de año", "Novedades del menú de inmunología", "Plantilla: invitación a demostración", "Plantilla: seguimiento de proforma"];

// ── limpieza de lo sembrado antes ───────────────────────────────────────────
async function cleanup(c) {
  const acc = `(SELECT id FROM crm.crm_accounts WHERE ruc LIKE '${RUC_PREFIX}%')`;
  const opp = `(SELECT id FROM crm.crm_opportunities WHERE opportunity_code LIKE 'OPP-DEMO-%' OR account_id IN ${acc})`;
  const bs = `(SELECT id FROM crm.crm_blue_sheets WHERE account_id IN ${acc})`;
  const camp = `(SELECT id FROM crm.crm_email_campaigns WHERE campaign_name = ANY($1::text[]))`;
  const steps = [
    `DELETE FROM crm.crm_email_campaign_recipients WHERE campaign_id IN ${camp}`,
    `DELETE FROM crm.crm_email_campaigns WHERE id IN ${camp}`,
  ];
  for (const s of steps) await c.query(s, [DEMO_CAMPAIGNS]);
  const plain = [
    `DELETE FROM crm.crm_email_campaign_recipients WHERE account_id IN ${acc}`,
    `DELETE FROM crm.crm_competitive_preferences WHERE blue_sheet_id IN ${bs}`,
    `DELETE FROM crm.crm_win_results WHERE blue_sheet_id IN ${bs}`,
    `DELETE FROM crm.crm_red_flags WHERE blue_sheet_id IN ${bs}`,
    `DELETE FROM crm.crm_scorecard_answers WHERE blue_sheet_id IN ${bs}`,
    `DELETE FROM crm.crm_action_items WHERE blue_sheet_id IN ${bs}`,
    `DELETE FROM crm.crm_review_comments WHERE blue_sheet_id IN ${bs}`,
    `DELETE FROM crm.crm_blue_sheet_versions WHERE blue_sheet_id IN ${bs}`,
    `DELETE FROM crm.crm_strengths WHERE blue_sheet_id IN ${bs}`,
    `DELETE FROM crm.crm_competitors WHERE blue_sheet_id IN ${bs}`,
    `DELETE FROM crm.crm_buying_influences WHERE blue_sheet_id IN ${bs}`,
    `DELETE FROM crm.crm_documents WHERE account_id IN ${acc} OR opportunity_id IN ${opp}`,
    `DELETE FROM crm.crm_notes WHERE account_id IN ${acc} OR opportunity_id IN ${opp}`,
    `DELETE FROM crm.crm_activities WHERE account_id IN ${acc} OR opportunity_id IN ${opp}`,
    `UPDATE crm.crm_leads SET converted_opportunity_id = NULL WHERE converted_opportunity_id IN ${opp}`,
    `DELETE FROM crm.crm_blue_sheets WHERE account_id IN ${acc}`,
    `DELETE FROM crm.crm_opportunity_products WHERE opportunity_id IN ${opp}`,
    `DELETE FROM crm.crm_audit_log WHERE entity_id IN ${opp}`,
    `DELETE FROM crm.crm_opportunities WHERE id IN ${opp}`,
    `DELETE FROM crm.crm_leads WHERE lead_code LIKE 'LD-DEMO-%'`,
    `DELETE FROM crm.crm_account_swot_items WHERE account_id IN ${acc}`,
    `DELETE FROM crm.crm_account_swot_versions WHERE account_id IN ${acc}`,
    `DELETE FROM crm.crm_account_plans WHERE account_id IN ${acc}`,
    `DELETE FROM crm.crm_contacts WHERE account_id IN ${acc}`,
    `DELETE FROM crm.crm_accounts WHERE ruc LIKE '${RUC_PREFIX}%'`,
  ];
  for (const s of plain) await c.query(s);
}

const insert = async (c, table, row) => {
  const cols = Object.keys(row);
  const { rows } = await c.query(
    `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
    cols.map((k) => row[k]),
  );
  return rows[0];
};

async function main() {
  const c = new Client({ connectionString: localTarget().toString(), ssl: false });
  await c.connect();
  await c.query("BEGIN");
  try {
    await cleanup(c);

    // Equipo: vendedores reales del staging + la cuenta de capacitación prueba.comercial (cartera grande).
    const { rows: users } = await c.query(
      `SELECT id, fullname, role, email FROM users WHERE active AND role IN ('comercial','jefe_comercial','acp_comercial') ORDER BY id`);
    const byEmail = (e) => users.find((u) => u.email === e);
    const trainee = byEmail("prueba.comercial@staging.invalid");
    const boss = byEmail("prueba.jefe_comercial@staging.invalid");
    if (!trainee || !boss) throw new Error("Faltan las cuentas prueba.comercial / prueba.jefe_comercial (seed_staging_test_users.js)");
    const sellers = users.filter((u) => u.role === "comercial");
    const sellerPool = [...sellers.filter((u) => u.id !== trainee.id), trainee, trainee, trainee]; // la cuenta de prueba pesa x4
    const managers = users.filter((u) => u.role === "jefe_comercial");

    const { rows: stages } = await c.query(`SELECT id, name, order_index, probability_default FROM crm.crm_pipeline_stages WHERE is_active ORDER BY order_index`);
    const { rows: criteria } = await c.query(`SELECT id, weight FROM crm.crm_scorecard_criteria WHERE is_active ORDER BY display_order`);
    const { rows: lostReasons } = await c.query(`SELECT id, reason_name FROM crm.crm_lost_reasons WHERE is_active`);
    const stageAt = (i) => stages[Math.min(i, stages.length - 1)];

    // ── cuentas ──────────────────────────────────────────────────────────────
    const cityPool = CITIES.flatMap(([prov, city, w]) => Array(w).fill([prov, city]));
    const accountSpecs = [];
    const names = shuffle(PRIVATE_NAMES);
    for (let i = 0; i < 52; i += 1) accountSpecs.push({ name: `${pick(PRIVATE_PREFIX)} ${names[i % names.length]}`, type: "empresa" });
    PUBLIC_ACCOUNTS.forEach((n) => accountSpecs.push({ name: n, type: "gobierno" }));
    NGOS.forEach((n) => accountSpecs.push({ name: n, type: "ong" }));
    // Cuentas extra en otros estados: prospectos en primeras conversaciones, recién creadas sin
    // oportunidad todavía e inactivas (clientes viejos sin compras recientes).
    const EXTRA_SUFFIX = ["Norte", "Sur", "Centro", "Valle", "Express", "Plus", "Integral", "Médica"];
    for (let i = 0; i < 80; i += 1) {
      const kind = i < 46 ? "prospect" : i < 58 ? "new" : "inactive";
      accountSpecs.push({ name: `${pick(PRIVATE_PREFIX)} ${names[(i + 7) % names.length]} ${EXTRA_SUFFIX[i % EXTRA_SUFFIX.length]}`, type: chance(0.85) ? "empresa" : "ong", kind });
    }
    const tiers = shuffle([...Array(11).fill("oro"), ...Array(19).fill("plata"), ...Array(22).fill("bronce"), ...Array(20).fill("normal")]);

    const accounts = [];
    for (let i = 0; i < accountSpecs.length; i += 1) {
      const spec = accountSpecs[i];
      const [province, city] = spec.type === "gobierno"
        ? (CITIES.find(([, ct]) => spec.name.includes(ct)) || pick(cityPool))
        : pick(cityPool);
      const owner = i < 18 ? trainee : pick(sellerPool);
      const tier = tiers[i] || "normal";
      const slug = spec.name.toLowerCase().normalize("NFD").replace(/[^a-z ]/g, "").split(" ").filter((w) => w.length > 2).slice(-2).join("");
      accounts.push(await insert(c, "crm.crm_accounts", {
        account_name: spec.name,
        legal_name: spec.type === "empresa" ? `${spec.name.toUpperCase()} S.A.` : spec.name.toUpperCase(),
        ruc: `${RUC_PREFIX}${String(i + 1).padStart(4, "0")}001`,
        account_type: spec.type,
        industry: spec.type === "gobierno" ? "Salud pública" : spec.name.startsWith("Hospital") || spec.name.startsWith("Clínica") ? "Hospitalario" : "Laboratorio clínico",
        employee_count_range: pick(["11-50", "51-200", "201-500", "500+"]),
        annual_revenue_range: pick(["< 1M", "1M-5M", "5M-20M", "> 20M"]),
        country: "Ecuador", province, city,
        address: `Av. ${pick(["Amazonas", "10 de Agosto", "de las Américas", "Shyris", "9 de Octubre", "Solano", "Cevallos", "Bolívar"])} ${int(100, 2999)} y ${pick(LAST)}`,
        website: `https://www.${slug || "cliente"}.ec`,
        phone: `0${int(2, 7)}${int(2000000, 2999999)}`,
        email: `contacto@${slug || "cliente"}.ec`,
        status: "active",
        visibility: spec.type === "empresa" ? pick(["company", "company", "team"]) : "company",
        owner_user_id: owner.id,
        classification: tier,
        created_by: owner.id, updated_by: owner.id,
        created_at: spec.kind === "new" ? addDays(TODAY, -int(2, 30)) : spec.kind === "inactive" ? addDays(TODAY, -int(800, 1400)) : addDays(TODAY, -int(200, 720)),
      }));
      accounts[accounts.length - 1]._kind = spec.kind || null;
    }

    // ── contactos ────────────────────────────────────────────────────────────
    const contactsByAccount = new Map();
    let contactCount = 0;
    for (const a of accounts) {
      const list = [];
      const jobs = shuffle(JOBS).slice(0, a.classification === "oro" ? 6 : int(3, 5));
      for (let j = 0; j < jobs.length; j += 1) {
        const [title, dept, role] = jobs[j];
        const first = pick(FIRST); const last = `${pick(LAST)} ${pick(LAST)}`;
        const domain = a.email.split("@")[1];
        const ct = await insert(c, "crm.crm_contacts", {
          account_id: a.id, first_name: first, last_name: last,
          job_title: title, department: dept, phone: a.phone, mobile: `09${int(80000000, 99999999)}`,
          email: `${first.split(" ")[0].toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")}.${last.split(" ")[0].toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")}@${domain}`,
          is_primary_contact: j === 0, decision_maker_level: role === "economic_buyer" ? "high" : role === "coach" ? "medium" : pick(["medium", "low"]),
          created_by: a.owner_user_id, updated_by: a.owner_user_id, created_at: addDays(a.created_at, int(1, 30)),
        });
        ct._role = role;
        list.push(ct);
        contactCount += 1;
      }
      contactsByAccount.set(a.id, list);
    }

    // ── oportunidades ────────────────────────────────────────────────────────
    const opps = [];
    let oppN = 0;
    const oppsPerTier = { oro: [5, 8], plata: [3, 6], bronce: [2, 4], normal: [1, 3] };
    for (const a of accounts) {
      const [mn, mx] = oppsPerTier[a.classification];
      const n = a._kind === "new" ? 0 : a._kind === "prospect" ? int(0, 2) : a._kind === "inactive" ? int(1, 2) : int(mn, mx);
      for (let k = 0; k < n; k += 1) {
        oppN += 1;
        const [theme, productIdx] = a.account_type === "gobierno" && chance(0.6) ? OPP_THEMES[4] : pick(OPP_THEMES);
        const roll = rnd();
        // 52 % abiertas, 28 % ganadas, 15 % perdidas, 5 % suspendidas
        const status = a._kind === "prospect" ? (roll < 0.8 ? "open" : "lost")
          : a._kind === "inactive" ? (roll < 0.5 ? "won" : "lost")
            : roll < 0.52 ? "open" : roll < 0.8 ? "won" : roll < 0.95 ? "lost" : "suspended";
        const tierMul = { oro: 2.2, plata: 1.4, bronce: 1, normal: 0.7 }[a.classification];
        const lines = productIdx.map((pi) => { const [pn, sku, price] = PRODUCTS[pi]; const qty = pi >= 9 ? int(1, 3) : 1; return { pn, sku, price: round(price * tierMul * (0.85 + rnd() * 0.4)), qty }; });
        const amount = lines.reduce((s, l) => s + l.price * l.qty, 0);
        let stage; let closeEst; let closeReal = null; let won = null;
        if (status === "open") {
          // Más peso en las primeras fases; algunas en contrato/entrega/consumibles (vendidas pero abiertas).
          const si = a._kind === "prospect" ? pick([0, 0, 1, 1, 2]) : pick([0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 7]);
          stage = stageAt(si);
          closeEst = si >= 5 ? addDays(TODAY, -int(5, 250)) : addDays(TODAY, int(-20, 300));
        } else if (status === "won") {
          stage = stageAt(pick([5, 6, 7, 7]));
          closeReal = addDays(TODAY, a._kind === "inactive" ? -int(560, 900) : -int(10, 520)); closeEst = addDays(closeReal, int(-30, 15));
          won = round(amount * (0.9 + rnd() * 0.12));
        } else {
          stage = stageAt(int(0, 4));
          closeEst = addDays(TODAY, -int(15, 400)); closeReal = status === "lost" ? closeEst : null;
        }
        const owner = chance(0.85) ? accounts.find((x) => x.id === a.id).owner_user_id : pick(sellerPool).id;
        const contact = contactsByAccount.get(a.id)[0];
        const created = addDays(closeReal || closeEst, -int(40, 200));
        const lost = status === "lost" ? pick(lostReasons) : null;
        const o = await insert(c, "crm.crm_opportunities", {
          opportunity_code: `OPP-DEMO-${String(oppN).padStart(4, "0")}`,
          name: `${theme} – ${a.account_name}`,
          account_id: a.id, primary_contact_id: contact.id, stage_id: stage.id, status,
          estimated_amount: amount, probability_override: null,
          currency: "USD", estimated_close_date: iso(closeEst), actual_close_date: closeReal ? iso(closeReal) : null, won_amount: won,
          lost_reason_id: lost?.id || null,
          lost_reason_detail: lost ? pick(["El cliente priorizó precio sobre servicio.", "La licitación se declaró desierta.", "Se adjudicó al proveedor actual.", "El proyecto se pospuso al próximo año."]) : null,
          lesson_learned: status === "lost" && chance(0.6) ? pick(["Entrar antes al proceso, cuando se arman los pliegos.", "Asegurar acceso al comprador económico desde la primera visita.", "Presentar costo por prueba, no solo precio de equipo."]) : null,
          requires_blue_sheet: stage.order_index >= 2 && stage.order_index <= 6,
          health_status: "gray",
          owner_user_id: owner, assigned_by: managers[0]?.id || boss.id,
          source: a.account_type === "gobierno" ? "public_purchase" : pick(["private_purchase", "private_purchase", "directo", "referido", "web"]),
          description: `${theme} para ${a.account_name} (${a.city}). Incluye ${lines.map((l) => l.pn).join(", ")}.`,
          created_by: owner, updated_by: owner, created_at: created, updated_at: addDays(created, int(1, 30)),
          stage_entered_at: addDays(TODAY, -int(1, 75)),
        });
        for (const l of lines) {
          await insert(c, "crm.crm_opportunity_products", {
            opportunity_id: o.id, product_name: l.pn, sku: l.sku, quantity: l.qty, unit_price: l.price, discount_pct: 0, total_price: l.price * l.qty, currency: "USD",
          });
        }
        o._stage = stage; o._account = a;
        opps.push(o);
      }
    }

    // ── estado de la cuenta: cliente activo si compró (ganada o abierta desde Contratos),
    // inactiva si su última compra tiene más de 18 meses, prospecto en el resto.
    for (const a of accounts) {
      const mine = opps.filter((o) => o._account.id === a.id);
      const sold = mine.some((o) => o.status === "won" || (o.status === "open" && o._stage.order_index >= 6));
      const status = a._kind === "inactive" ? "inactive" : sold ? "active" : "prospect";
      await c.query(`UPDATE crm.crm_accounts SET status=$2 WHERE id=$1`, [a.id, status]);
      a.status = status;
    }

    // ── leads (nuevos, contactados, calificados, convertidos y descalificados) ──
    let leadN = 0;
    const leadStatuses = [...Array(40).fill("new"), ...Array(30).fill("contacted"), ...Array(25).fill("qualified"), ...Array(15).fill("unqualified")];
    for (const st of leadStatuses) {
      leadN += 1;
      const first = pick(FIRST); const last = pick(LAST);
      const [, city] = pick(cityPool);
      const company = `${pick(PRIVATE_PREFIX)} ${pick(["Nuevo Amanecer", "Vital", "Salud Total", "Clinicorp", "Bienestar", "Familiar", "Los Pinos", "Central", "Del Norte", "Sur", "Express Lab", "Unilab"])} ${city}`;
      const owner = leadN % 3 === 0 ? trainee : pick(sellerPool);
      const created = addDays(TODAY, -int(1, 160));
      await insert(c, "crm.crm_leads", {
        lead_code: `LD-DEMO-${String(leadN).padStart(4, "0")}`, first_name: first, last_name: last,
        company_name: company, job_title: pick(JOBS)[0], email: `${first.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")}@${company.split(" ").pop().toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")}lab.ec`,
        phone: `09${int(80000000, 99999999)}`, source: pick(["directo", "referido", "web", "redes_sociales", "feria", "otro"]), status: st,
        priority: pick(["low", "medium", "medium", "high", "urgent"]),
        interest_description: pick(["Quiere reemplazar su analizador de química por uno de mayor capacidad.", "Busca proveedor de reactivos con despacho semanal.",
          "Interesado en hematología automatizada para su nueva sede.", "Pidió información de comodato de inmunología.", "Necesita gasometría para la nueva UCI."]),
        estimated_value: round(int(8000, 160000), 500), owner_user_id: owner.id, city,
        disqualified_at: st === "unqualified" ? addDays(created, int(3, 30)) : null,
        disqualify_reason: st === "unqualified" ? pick(["Sin presupuesto en los próximos 12 meses", "Volumen de pruebas muy bajo", "Ya firmó contrato con la competencia"]) : null,
        created_by: owner.id, updated_by: owner.id, created_at: created, updated_at: created,
      });
    }
    // Convertidos: un lead por oportunidad reciente, enlazado a cuenta, contacto y oportunidad.
    for (const o of shuffle(opps.filter((x) => x.status === "open")).slice(0, 30)) {
      leadN += 1;
      const ct = contactsByAccount.get(o.account_id)[0];
      const created = addDays(new Date(o.created_at), -int(5, 40));
      const l = await insert(c, "crm.crm_leads", {
        lead_code: `LD-DEMO-${String(leadN).padStart(4, "0")}`, first_name: ct.first_name, last_name: ct.last_name,
        company_name: o._account.account_name, job_title: ct.job_title, email: ct.email, phone: ct.mobile, source: pick(["directo", "referido", "web", "feria"]),
        status: "converted", priority: pick(["medium", "high"]), interest_description: o.description, estimated_value: o.estimated_amount,
        owner_user_id: o.owner_user_id, city: o._account.city, converted_at: o.created_at, converted_account_id: o.account_id,
        converted_contact_id: ct.id, converted_opportunity_id: o.id, created_by: o.owner_user_id, updated_by: o.owner_user_id, created_at: created, updated_at: o.created_at,
      });
      await c.query(`UPDATE crm.crm_opportunities SET lead_id = $1 WHERE id = $2`, [l.id, o.id]);
    }

    // ── Blue Sheets (uno por cuenta con oportunidad desde "Desarrollo de la oferta") ──
    const bsByAccount = new Map();
    const bsAccounts = accounts.filter((a) => opps.some((o) => o.account_id === a.id && o._stage.order_index >= 2));
    const bsStatuses = shuffle(bsAccounts.map((_, i) => ["approved", "approved", "approved", "ready_for_review", "in_progress", "in_progress", "observed", "needs_update", "draft"][i % 9]));
    for (let i = 0; i < bsAccounts.length; i += 1) {
      const a = bsAccounts[i];
      const status = bsStatuses[i];
      const origin = opps.filter((o) => o.account_id === a.id).sort((x, y) => y._stage.order_index - x._stage.order_index)[0];
      const full = status !== "draft";
      const strong = ["approved", "ready_for_review"].includes(status);
      const created = addDays(TODAY, -int(30, 200));
      const bs = await insert(c, "crm.crm_blue_sheets", {
        account_id: a.id, opportunity_id: origin.id, version_number: status === "approved" ? int(1, 3) : 1, status,
        sales_objective_text: full ? `Firmar el ${origin.name.split(" – ")[0].toLowerCase()} con ${a.account_name} por ${Math.round(origin.estimated_amount / 1000)} mil USD antes de ${iso(new Date(origin.estimated_close_date))}.` : null,
        sales_objective_specificity: full ? "high" : null, sales_objective_measurable: full, sales_objective_timebound: full, sales_objective_validated: strong,
        customer_situation_current: full ? pick(["Trabajan con un analizador de 9 años con paradas frecuentes y reactivos caros.", "Procesan 600 muestras diarias con equipos de dos marcas distintas.", "Tercerizan las pruebas de inmunología y pierden 2 días de entrega."]) : null,
        customer_situation_desired: full ? pick(["Un solo proveedor con equipo nuevo, servicio en 24 h y costo por prueba fijo.", "Procesar inmunología en casa y entregar resultados el mismo día.", "Automatizar la fase preanalítica y reducir errores."]) : null,
        urgency_level: pick(["medium", "high", "high", "critical"]), urgency_source: full ? pick(["Vencimiento del contrato actual", "Auditoría de acreditación ISO 15189", "Equipo actual fuera de soporte", "Apertura de nueva sede"]) : null,
        budget_status: strong ? pick(["approved", "identified"]) : pick(["unknown", "identified", "constrained"]), budget_amount: full ? origin.estimated_amount : null,
        budget_confirmed_by: strong ? "Jefe Administrativo Financiero" : null,
        buying_process_description: full ? (a.account_type === "gobierno" ? "Proceso SERCOP por subasta inversa; el comité técnico arma los pliegos y la máxima autoridad adjudica." : "El jefe de laboratorio recomienda, finanzas valida el flujo y gerencia firma el contrato.") : null,
        buying_process_maturity: full ? (a.account_type === "gobierno" ? "formal" : pick(["informal", "defined"])) : null,
        decision_timeline: full ? pick(["Decisión en 30 días", "Comité en la segunda semana del mes", "Adjudicación prevista para el próximo trimestre"]) : null,
        procurement_involved: a.account_type === "gobierno", legal_involved: a.account_type === "gobierno" || chance(0.3),
        strategy_approach: full ? pick(["Consultivo", "Por servicio", "Costo total de propiedad", "Por relación"]) : null,
        strategy_summary: full ? `Posicionar a FAM como socio integral: equipo, reactivos, servicio técnico local y capacitación. Demostrar ahorro por costo por prueba frente a ${pick(COMPETITORS)[0]} y asegurar respaldo del jefe de laboratorio antes del comité.` : null,
        strategy_key_themes: full ? "Costo por prueba, continuidad del servicio, capacitación" : null,
        differentiation_factors: full ? "Servicio técnico propio, menú amplio, interfaz LIS sin costo" : null,
        strategy_risks: full ? "Que la decisión se tome solo por precio de equipo" : null,
        submitted_at: ["approved", "ready_for_review", "observed"].includes(status) ? addDays(created, int(5, 20)) : null,
        submitted_by: ["approved", "ready_for_review", "observed"].includes(status) ? a.owner_user_id : null,
        approved_at: status === "approved" ? addDays(created, int(21, 40)) : null, approved_by: status === "approved" ? boss.id : null,
        approval_notes: status === "approved" ? "Estrategia clara, seguir de cerca el acceso al comprador económico." : null,
        observed_at: status === "observed" ? addDays(created, int(21, 40)) : null, observed_by: status === "observed" ? boss.id : null,
        reopened_at: status === "needs_update" ? addDays(TODAY, -int(2, 15)) : null, reopened_by: status === "needs_update" ? boss.id : null,
        reopen_reason: status === "needs_update" ? "La oportunidad cambió más de 20 % en monto: actualizar estrategia." : null,
        created_by: a.owner_user_id, updated_by: a.owner_user_id, created_at: created, updated_at: addDays(created, int(1, 30)),
      });
      bsByAccount.set(a.id, bs);
      if (!full) continue;

      // Compradores
      const cts = contactsByAccount.get(a.id);
      const roles = strong ? ["economic_buyer", "user_buyer", "technical_buyer", "coach"] : shuffle(["economic_buyer", "user_buyer", "technical_buyer", "coach"]).slice(0, int(2, 3));
      const buyers = [];
      for (let r = 0; r < roles.length; r += 1) {
        const ct = cts.find((x) => x._role === roles[r]) || cts[r % cts.length];
        buyers.push(await insert(c, "crm.crm_buying_influences", {
          blue_sheet_id: bs.id, contact_id: ct.id, full_name: ct.full_name, job_title: ct.job_title, influence_role: roles[r],
          receptivity: pick(["growth", "trouble", "even_keel", "overconfident"]), access_level: strong ? pick(["direct", "direct", "limited"]) : pick(["direct", "limited", "none"]),
          priority_weight: int(1, 5), display_order: r, is_confirmed: strong, created_by: a.owner_user_id, updated_by: a.owner_user_id,
        }));
      }
      for (const b of buyers) {
        await insert(c, "crm.crm_win_results", {
          blue_sheet_id: bs.id, buying_influence_id: b.id, result_type: "result",
          description: pick(["Reducir el costo por prueba en 15 %", "Entregar resultados el mismo día", "Cumplir la acreditación del laboratorio", "Eliminar paradas no programadas"]),
          importance_level: pick(["medium", "high"]), our_position: "Nuestra propuesta lo cubre", created_by: a.owner_user_id, updated_by: a.owner_user_id,
        });
        if (strong || chance(0.5)) {
          await insert(c, "crm.crm_win_results", {
            blue_sheet_id: bs.id, buying_influence_id: b.id, result_type: "win",
            description: pick(["Ser reconocido por la gerencia por modernizar el laboratorio", "Tranquilidad de no tener reclamos de médicos", "Ganar visibilidad para su ascenso", "Menos horas extra para su equipo"]),
            importance_level: "high", created_by: a.owner_user_id, updated_by: a.owner_user_id,
          });
        }
      }
      // Competencia y fortalezas
      for (const [name, st, wk] of shuffle(COMPETITORS).slice(0, int(1, 3))) {
        await insert(c, "crm.crm_competitors", {
          blue_sheet_id: bs.id, competitor_name: name, known_strengths: st, known_weaknesses: wk, threat_level: pick(["low", "medium", "high", "critical"]),
          is_incumbent: chance(0.35), created_by: a.owner_user_id, updated_by: a.owner_user_id,
        });
      }
      for (const [cat, desc] of shuffle(STRENGTHS).slice(0, int(2, 4))) {
        await insert(c, "crm.crm_strengths", { blue_sheet_id: bs.id, strength_category: cat, strength_description: desc, relevance_score: int(3, 5), status: "active", created_by: a.owner_user_id, updated_by: a.owner_user_id });
      }
      // Red flags: en aprobados ya mitigadas o de baja severidad; en el resto, abiertas.
      for (const [title, sev] of shuffle(RED_FLAGS).slice(0, strong ? int(0, 2) : int(1, 3))) {
        const severity = status === "approved" && sev === "critical" ? "high" : sev;
        await insert(c, "crm.crm_red_flags", {
          blue_sheet_id: bs.id, flag_title: title, flag_description: title, severity,
          status: status === "approved" ? pick(["mitigated", "open"]) : "open",
          mitigation_plan: pick(["Pedir al coach una reunión con gerencia", "Presentar plan de financiamiento", "Llevar caso de éxito de la misma red", null]),
          owner_user_id: a.owner_user_id, due_date: iso(addDays(TODAY, int(-10, 40))), created_by: a.owner_user_id, updated_by: a.owner_user_id,
        });
      }
      // Scorecard
      for (const cr of criteria) {
        await insert(c, "crm.crm_scorecard_answers", {
          blue_sheet_id: bs.id, criterion_id: cr.id, score: strong ? int(3, 5) : ["observed", "needs_update"].includes(status) ? int(0, 2) : int(1, 4), justification: "Evaluado en la última visita", updated_by: a.owner_user_id, scored_by: a.owner_user_id,
        });
      }
      // Acciones
      for (const [title, type] of shuffle(ACTIONS).slice(0, int(2, 5))) {
        const due = addDays(TODAY, int(-25, 35));
        const done = due < TODAY && chance(0.6);
        await insert(c, "crm.crm_action_items", {
          blue_sheet_id: bs.id, opportunity_id: origin.id, title, item_type: type, priority: pick(["medium", "high", "urgent", "low"]),
          status: done ? "completed" : pick(["pending", "pending", "in_progress"]), owner_user_id: a.owner_user_id, due_date: iso(due),
          completed_at: done ? addDays(due, -int(0, 3)) : null, completion_notes: done ? "Hecho, ver nota en la actividad." : null,
          created_by: a.owner_user_id, updated_by: a.owner_user_id,
        });
      }
      if (status === "observed") {
        await insert(c, "crm.crm_review_comments", { blue_sheet_id: bs.id, section_name: "compradores", comment_text: "Falta identificar al comprador económico real: ¿quién firma el contrato?", severity: "warning", requires_correction: true, created_by: boss.id });
        await insert(c, "crm.crm_review_comments", { blue_sheet_id: bs.id, section_name: "estrategia", comment_text: "La estrategia es muy general; aterrízala al costo por prueba.", severity: "info", requires_correction: false, created_by: boss.id });
      }
      if (status === "approved") {
        for (let v = 1; v < bs.version_number; v += 1) {
          await insert(c, "crm.crm_blue_sheet_versions", { blue_sheet_id: bs.id, version_number: v, snapshot_data: JSON.stringify({ status: "approved", note: "versión anterior" }), reason: "Aprobación", created_by: boss.id, created_at: addDays(bs.created_at, v * 20) });
        }
      }

      // Puntajes con las mismas calculadoras del backend.
      const q = (t) => c.query(`SELECT * FROM crm.${t} WHERE blue_sheet_id=$1 AND deleted_at IS NULL`, [bs.id]).then((r) => r.rows);
      const [bi, wr, comp, str, rf, ai] = await Promise.all(["crm_buying_influences", "crm_win_results", "crm_competitors", "crm_strengths", "crm_red_flags", "crm_action_items"].map(q));
      const { rows: sa } = await c.query(`SELECT * FROM crm.crm_scorecard_answers WHERE blue_sheet_id=$1`, [bs.id]);
      const completeness = calc.calculateCompletenessScore({ blueSheet: bs, buyingInfluences: bi, winResults: wr, competitors: comp, strengths: str, redFlags: rf, scorecardAnswers: sa });
      const scorecard = calc.calculateScorecardScore(criteria, sa);
      const health = calc.calculateHealthScore({ scorecardScore: scorecard, completenessScore: completeness, actionItems: ai, redFlags: rf });
      await c.query(`UPDATE crm.crm_blue_sheets SET completeness_score=$2, scorecard_score=$3, health_score=$4 WHERE id=$1`, [bs.id, completeness, scorecard, health]);
      await c.query(`UPDATE crm.crm_opportunities SET health_status=$2 WHERE account_id=$1 AND status='open'`, [a.id, calc.getHealthStatus(health)]);
    }

    // ── actividades ──────────────────────────────────────────────────────────
    let actCount = 0;
    const types = ["visita", "visita", "visita", "llamada", "llamada", "reunion", "email", "seguimiento", "demo", "propuesta", "tarea"];
    for (const a of accounts) {
      const accOpps = opps.filter((o) => o.account_id === a.id);
      const cts = contactsByAccount.get(a.id);
      const n = { oro: 28, plata: 18, bronce: 12, normal: 7 }[a.classification] + int(0, 6);
      for (let k = 0; k < n; k += 1) {
        const type = pick(types);
        const when = addDays(TODAY, int(-180, 30));
        when.setUTCHours(int(13, 22), pick([0, 15, 30, 45]));
        const past = when < TODAY;
        const status = past ? (chance(0.82) ? "completed" : chance(0.5) ? "visited_pending_followup" : chance(0.6) ? "scheduled" : "cancelled") : "scheduled";
        const opp = accOpps.length && chance(0.75) ? pick(accOpps) : null;
        const owner = opp ? opp.owner_user_id : a.owner_user_id;
        const done = status === "completed";
        await insert(c, "crm.crm_activities", {
          account_id: a.id, contact_id: pick(cts).id, opportunity_id: opp?.id || null, blue_sheet_id: bsByAccount.get(a.id)?.id || null,
          activity_type: type, subject: pick(ACTIVITY_SUBJECTS[type]), description: opp ? `Relacionada con ${opp.name}.` : "Gestión de la cuenta.",
          status, scheduled_at: when, completed_at: done ? addDays(when, 0) : null, duration_minutes: pick([15, 30, 45, 60, 90]),
          outcome: done ? pick(OUTCOMES) : null, outcome_notes: done && chance(0.5) ? pick(NOTES) : null, outcome_rating: done ? int(2, 5) : null,
          next_step: done ? pick(["Enviar proforma", "Agendar demo", "Llamar en 15 días", "Visitar con el ingeniero de servicio", "Esperar decisión del comité"]) : null,
          owner_user_id: owner, created_by: owner, updated_by: owner, created_at: addDays(when, -int(1, 10)),
        });
        actCount += 1;
      }
    }

    // ── notas ────────────────────────────────────────────────────────────────
    let noteCount = 0;
    for (const a of accounts) {
      for (let k = 0; k < int(1, a.classification === "oro" ? 6 : 3); k += 1) {
        const opp = chance(0.5) ? pick(opps.filter((o) => o.account_id === a.id)) : null;
        await insert(c, "crm.crm_notes", { account_id: a.id, opportunity_id: opp?.id || null, note_text: pick(NOTES), visibility: "team", created_by: opp?.owner_user_id || a.owner_user_id, created_at: addDays(TODAY, -int(1, 150)) });
        noteCount += 1;
      }
    }

    // ── planes de cuenta (foco de la presentación) ────────────────────────────
    // Meta = vendido en el periodo × factor, para que haya planes cumplidos, en ritmo, atrasados y sin avance.
    const soldIn = (accId, from, to) => opps.filter((o) => o.account_id === accId
      && (o.status === "won" || (o.status === "open" && o._stage.order_index >= 6))
      && new Date(o.actual_close_date || o.estimated_close_date) >= new Date(from) && new Date(o.actual_close_date || o.estimated_close_date) <= new Date(to))
      .reduce((s, o) => s + Number(o.won_amount || o.estimated_amount), 0);
    let planCount = 0;
    const plan = async (a, row) => { planCount += 1; return insert(c, "crm.crm_account_plans", { account_id: a.id, created_by: a.owner_user_id, updated_by: a.owner_user_id, ...row }); };
    for (const a of accounts) {
      const tier = a.classification;
      if (tier === "normal" && chance(0.6)) continue;
      const base = { oro: 450000, plata: 220000, bronce: 110000, normal: 50000 }[tier];
      const sold26 = soldIn(a.id, "2026-01-01", "2026-12-31");
      // A diciembre se espera ~93 %: ≤1 cumplido, ~1.05 en ritmo, 1.2-1.3 atención, ≥1.6 atrasado.
      const factor = pick([0.85, 0.95, 1.02, 1.06, 1.08, 1.2, 1.3, 1.6, 2]);
      // Sin ventas en 2026: meta modesta (queda atrasado, que también sirve para la capacitación).
      const target26 = round(sold26 > 0 ? sold26 * factor : base * (0.3 + rnd() * 0.3), 5000);
      const seller = a.owner_user_id;
      await plan(a, {
        name: `Plan ${tier === "oro" ? "estratégico" : "comercial"} 2026`, period_start: "2026-01-01", period_end: "2026-12-31", target_amount: target26,
        seller_user_id: seller, status: "active",
        notes: pick(["Prioridad: renovar contrato de reactivos y ampliar a inmunología.", "Crecer 20 % sobre 2025 con la nueva sede.", "Defender la cuenta frente a la competencia con servicio.", null]),
      });
      if (tier !== "normal" && chance(0.7)) {
        const sold25 = soldIn(a.id, "2025-01-01", "2025-12-31");
        await plan(a, { name: "Plan comercial 2025", period_start: "2025-01-01", period_end: "2025-12-31", target_amount: round(Math.max(sold25 * pick([0.9, 1.1, 1.4]), base * 0.5), 5000), seller_user_id: seller, status: "closed", notes: "Cerrado al fin del periodo." });
      }
      if (tier === "oro" || (tier === "plata" && chance(0.5))) {
        await plan(a, { name: "Plan 2027", period_start: "2027-01-01", period_end: "2027-12-31", target_amount: round(base * (1 + rnd() * 0.6), 5000), seller_user_id: seller, status: "active", notes: "Proyección del próximo año: ampliar menú y renovar equipos." });
      }
      if (tier === "oro" && chance(0.5)) {
        await plan(a, { name: "Plan Q1 2027 – inmunología", period_start: "2027-01-01", period_end: "2027-03-31", target_amount: round(base * 0.25, 5000), seller_user_id: pick(sellerPool).id, status: "active", notes: "Plan corto de otro vendedor para la línea de inmunología." });
      }
    }

    // ── FODA manual en cuentas oro ────────────────────────────────────────────
    for (const a of accounts.filter((x) => x.classification === "oro")) {
      const items = [["strength", "Relación de años con el jefe de laboratorio"], ["opportunity", "Nueva sede prevista para 2027"],
        ["weakness", "Precio de equipo más alto que la competencia"], ["threat", "Competidor ofreciendo comodato sin consumo mínimo"]];
      for (const [quadrant, title] of items) {
        await insert(c, "crm.crm_account_swot_items", { account_id: a.id, quadrant, title, impact: pick(["high", "medium"]), source: "manual", status: "active", created_by: a.owner_user_id, updated_by: a.owner_user_id });
      }
    }

    // ── metas mensuales por vendedor (2026) ───────────────────────────────────
    for (const s of [...new Set(sellerPool.map((u) => u.id))]) {
      for (let m = 1; m <= 12; m += 1) {
        await c.query(
          `INSERT INTO crm.crm_sales_goals (user_id, period_month, target_amount, created_by, updated_by) VALUES ($1,$2,$3,$4,$4)
           ON CONFLICT (user_id, period_month) DO UPDATE SET target_amount = EXCLUDED.target_amount`,
          [s, `2026-${String(m).padStart(2, "0")}-01`, round(int(60000, 140000), 5000), boss.id]);
      }
    }

    // ── campañas (sin envío real: solo historial) ─────────────────────────────
    const allContacts = [...contactsByAccount.values()].flat();
    for (let i = 0; i < DEMO_CAMPAIGNS.length; i += 1) {
      const name = DEMO_CAMPAIGNS[i];
      const isTemplate = name.startsWith("Plantilla");
      const sent = !isTemplate && i < 3;
      const camp = await insert(c, "crm.crm_email_campaigns", {
        campaign_name: name, subject: name.replace("Plantilla: ", ""), preheader: "FAM – Soluciones para su laboratorio",
        body_content: `<p>Estimado/a {{nombre}},</p><p>Le compartimos ${name.toLowerCase()} pensado para {{laboratorio}}.</p><p>Saludos,<br/>Equipo comercial FAM</p>`,
        status: sent ? "sent" : "draft", is_template: isTemplate, created_by: boss.id, updated_by: boss.id,
        sent_at: sent ? addDays(TODAY, -int(5, 90)) : null, send_started_at: sent ? addDays(TODAY, -int(5, 90)) : null, send_confirmed_by: sent ? boss.id : null,
      });
      if (isTemplate) continue;
      for (const ct of shuffle(allContacts).slice(0, sent ? int(60, 140) : int(15, 40))) {
        const acc = accounts.find((a) => a.id === ct.account_id);
        const opened = sent && chance(0.45);
        await insert(c, "crm.crm_email_campaign_recipients", {
          campaign_id: camp.id, contact_id: ct.id, account_id: ct.account_id, recipient_name: ct.full_name, recipient_email: ct.email, laboratory_name: acc.account_name,
          delivery_status: sent ? (chance(0.96) ? "sent" : "failed") : "pending", sent_at: sent ? camp.sent_at : null,
          open_count: opened ? int(1, 4) : 0, first_opened_at: opened ? addDays(camp.sent_at, int(0, 3)) : null,
          click_count: opened && chance(0.4) ? int(1, 2) : 0, first_clicked_at: opened && chance(0.4) ? addDays(camp.sent_at, int(0, 4)) : null,
        });
      }
    }

    await c.query("COMMIT");
    const summary = {
      cuentas: accounts.length, contactos: contactCount, oportunidades: opps.length,
      abiertas: opps.filter((o) => o.status === "open").length, ganadas: opps.filter((o) => o.status === "won").length, perdidas: opps.filter((o) => o.status === "lost").length,
      leads: leadN, blue_sheets: bsByAccount.size, actividades: actCount, notas: noteCount, planes: planCount, campanas: DEMO_CAMPAIGNS.length,
      cartera_prueba_comercial: accounts.filter((a) => a.owner_user_id === trainee.id).length,
    };
    console.log(JSON.stringify(summary, null, 2));
  } catch (err) {
    await c.query("ROLLBACK");
    throw err;
  } finally {
    await c.end();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
