/* Actualización masiva de cargos (Talento Humano, nov-2026).
 * Uso: DB_HOST=.. DB_PORT=.. DB_USER=.. DB_PASSWORD=.. DB_NAME=.. [DB_SSL=true] node bulk_update_cargos_2026_11.js [--apply]
 * Sin --apply solo muestra el cruce (dry-run).
 */
const { Client } = require("pg");

const ROWS = [
  ["CEO", "ALTAMIRANO PAMELA", "CEO"],
  ["COMMERCIAL", "ROMERO LILIANA", "COMMERCIAL HEAD"],
  ["COMMERCIAL", "FARIÑO ALEX", "SALES MANAGER"],
  ["COMMERCIAL", "LEON GALO", "CUSTOMER LEAD"],
  ["COMMERCIAL", "BARBERAN KAREN", "CUSTOMER LEAD"],
  ["COMMERCIAL", "MORALES JOSE", "CUSTOMER LEAD"],
  ["COMMERCIAL", "RUIZ LESLY", "CUSTOMER LEAD"],
  ["COMMERCIAL", "ROJAS EVELYN", "CONTRACTS AND OFFERS LEAD PUBLIC"],
  ["COMMERCIAL", "GAVILANES ERIC", "LEAD OF CORPORATE COMMUNICATIONS AND PUBLIC AFFAIRS"],
  ["COMMERCIAL", "ALTAMIRANO DANIELA", "BRAND IDENTITY & VISUAL COMMUNICATIONS PARTNER"],
  ["QUALITY", "MEDINA VERONICA", "TECHNICAL LEAD / QUALITY COMPLIANCE AND POLICY REGULATORY LEAD"],
  ["QUALITY", "VIRACOCHA LIDIA", "QUALITY AND PROCESS ANALYST / REGULATORY SPECIALIST"],
  ["TECHNICAL SERVICE", "LALALEO KEVIN", "SERVICE EXPERIENCE LEAD"],
  ["TECHNICAL SERVICE", "GONZALEZ JEFFERSON", "FIELD SERVICE ENGINEER"],
  ["TECHNICAL SERVICE", "PIEDRA ANDRES", "FIELD SERVICE ENGINEER"],
  ["TECHNICAL SERVICE", "CHICAIZA BRYAN", "FIELD SERVICE ENGINEER"],
  ["TECHNICAL SERVICE", "ARROYO CLARA", "FIELD SERVICE APPLICATIONS SPECIALIST"],
  ["COMPLIANCE, LEGAL & SHE", "AGUIRRE JUAN CARLOS", "LEGAL & COMPLIANCE EXPERT"],
  ["COMPLIANCE, LEGAL & SHE", "REVELO EVELYN", "WELLBEING & CULTURE PARTNER"],
  ["COMPLIANCE, LEGAL & SHE", "JARA PABLO", "SHE BUSINESS PARTNER"],
  ["ENTERPRISE IT OPERATIONS", "ORTIZ RAFAEL", "ENTERPRISE IT OPERATIONS HEAD"],
  ["FINANCE & BUSINESS OPERATIONS", "MOLINA ALEXANDRA", "FINANCE BUSINESS OPERATIONS HEAD"],
  ["FINANCE & BUSINESS OPERATIONS", "CEPEDA LUIS", "SUPPLY AND DEMAND PLANNING LEAD"],
  ["FINANCE & BUSINESS OPERATIONS", "ACOSTA FLAVIO", "WAREHOUSING DISTRIBUTION LEAD"],
  ["FINANCE & BUSINESS OPERATIONS", "CALAPIÑA CHRISTIAN", "WAREHOUSE DISTRIBUTION COORDINATOR"],
];

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const tokens = (s) => norm(s).split(/[^A-Z]+/).filter(Boolean);

(async () => {
  const apply = process.argv.includes("--apply");
  const db = new Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : false,
  });
  await db.connect();
  const { rows: users } = await db.query(`
    SELECT u.id, u.fullname, u.email, u.active, cp.user_id AS has_profile,
           cp.profile->'personal'->>'nombres' AS nombres, cp.profile->'personal'->>'apellidos' AS apellidos,
           cp.profile->'laboral'->>'cargo' AS cargo, cp.profile->'laboral'->>'area' AS area
    FROM users u LEFT JOIN collaborator_profiles cp ON cp.user_id = u.id`);

  const plan = [];
  for (const [area, name, cargo] of ROWS) {
    const want = tokens(name);
    const hits = users.filter((u) => {
      const have = new Set(tokens(`${u.fullname} ${u.nombres} ${u.apellidos}`));
      return want.every((t) => have.has(t));
    });
    const firstSurname = hits.filter((u) => tokens(u.fullname)[0] === want[0]);
    const pool = firstSurname.length ? firstSurname : hits;
    const active = pool.filter((u) => u.active);
    const pick = active.length === 1 ? active : pool;
    if (pick.length !== 1) {
      console.log(`!! ${name}: ${pick.length} coincidencias ${pick.map((u) => `${u.fullname}<${u.email}>`).join(", ")}`);
      continue;
    }
    const u = pick[0];
    console.log(`OK ${name} -> ${u.fullname} <${u.email}>${u.has_profile ? "" : " [SIN PERFIL]"} | cargo: "${u.cargo || ""}" => "${cargo}" | area: "${u.area || ""}" => "${area}"`);
    if (u.has_profile) plan.push({ id: u.id, cargo, area });
  }

  if (!apply) { console.log(`\nDry-run: ${plan.length}/${ROWS.length} listos. Usa --apply para escribir.`); return db.end(); }

  await db.query("BEGIN");
  for (const p of plan) {
    await db.query(
      `UPDATE collaborator_profiles
          SET profile = jsonb_set(jsonb_set(profile, '{laboral,cargo}', to_jsonb($2::text), true), '{laboral,area}', to_jsonb($3::text), true)
        WHERE user_id = $1`,
      [p.id, p.cargo, p.area],
    );
  }
  await db.query("COMMIT");
  console.log(`\nAplicado: ${plan.length} perfiles.`);
  await db.end();
})().catch((e) => { console.error(e); process.exit(1); });
