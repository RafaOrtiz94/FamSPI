/**
 * Genera en local el PDF de justificacion de horas extras de un mes, sumando como evidencia
 * los commits del repositorio (Cloud Run no tiene el repo, por eso el job mensual no los trae).
 *
 * Un commit grande suele reunir varios dias de trabajo y se hace al final. Para repartirlo, se
 * usa el registro de sesiones de desarrollo de Claude Code (~/.claude/projects/<proyecto>/*.jsonl),
 * que guarda fecha y hora de cada archivo editado: cada archivo del commit se atribuye a los dias
 * en que se edito dentro de la ventana (commit anterior -> este commit) y sus lineas se prorratean
 * segun la cantidad de ediciones de cada dia. Los archivos sin ediciones registradas quedan en el
 * dia del commit.
 *
 * Uso (con DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME/DB_SSL en el entorno, ver production-neon-query-skill):
 *   node scripts/overtime_report_local.js --email rafael.ortiz@fam-project.com --year 2026 --month 10 \
 *        [--salary 1200 (sueldo bruto mensual: valoriza las horas)] [--manual justificaciones.json] [--author RafaOrtiz94] [--transcripts carpeta] [--loc-per-hour N (opcional: agrega una estimacion por volumen)] [--out carpeta]
 * justificaciones.json: { "YYYY-MM-DD": "texto declarado por el colaborador" }
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { generateOvertimeJustificationReport, countCodeLines } = require("../src/modules/attendance/attendanceOvertimeJustification.service");

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, cur, i, all) => (cur.startsWith("--") ? [...acc, [cur.slice(2), all[i + 1]]] : acc), []));
const pad = (n) => String(n).padStart(2, "0");
const ecDay = (iso) => new Date(Date.parse(iso) - 5 * 3600e3).toISOString().slice(0, 10);
const REPO_ROOT = path.resolve(__dirname, "../..");
const LOOKBACK_DAYS = 60; // para conocer el commit anterior al primero del mes

function gitCommits({ since, until, author }) {
  const out = execFileSync("git", [
    "log", "--all", "--no-merges", `--author=${author}`, `--since=${since}`, `--until=${until}`,
    "--numstat", "--format=@@%H|%aI|%s",
  ], { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const commits = [];
  let current = null;
  out.split("\n").forEach((line) => {
    if (line.startsWith("@@")) {
      const [hash, time, ...subject] = line.slice(2).split("|");
      current = { hash, time, subject: subject.join("|"), changes: [] };
      commits.push(current);
      return;
    }
    // numstat: "<agregadas>\t<eliminadas>\t<ruta>"; binarios vienen como "-".
    const match = /^(\d+)\t(\d+)\t(.+)$/.exec(line);
    if (current && match) current.changes.push({ insertions: Number(match[1]), deletions: Number(match[2]), path: match[3] });
  });
  return commits.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

// ruta relativa al repo -> [timestamps ISO] de cada Edit/Write registrado en las sesiones de Claude Code.
function loadEditIndex(dir) {
  const index = new Map();
  if (!fs.existsSync(dir)) return index;
  const files = [];
  (function walk(d) {
    fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith(".jsonl")) files.push(p);
    });
  })(dir);
  const root = `${REPO_ROOT.replace(/\\/g, "/").toLowerCase()}/`;
  files.forEach((file) => {
    fs.readFileSync(file, "utf8").split("\n").forEach((line) => {
      if (!line.includes('"tool_use"')) return;
      let entry;
      try { entry = JSON.parse(line); } catch { return; }
      if (!entry.timestamp || !Array.isArray(entry.message?.content)) return;
      entry.message.content.forEach((block) => {
        if (block.type !== "tool_use" || !["Edit", "Write", "NotebookEdit"].includes(block.name)) return;
        const abs = String(block.input?.file_path || block.input?.notebook_path || "").replace(/\\/g, "/");
        if (!abs.toLowerCase().startsWith(root)) return;
        const rel = abs.slice(root.length);
        if (rel.startsWith(".claude/")) return;
        if (!index.has(rel)) index.set(rel, []);
        index.get(rel).push(entry.timestamp);
      });
    });
  });
  return index;
}

// Tiempo activo de desarrollo del mes: eventos de cada sesion agrupados en bloques (pausa > 30 min corta el bloque);
// solo cuentan los bloques con al menos una edicion de codigo y solo la parte que cae dentro del mes.
const ACTIVE_GAP_MS = 30 * 60 * 1000;
function loadDevelopmentTime(dir, fromMs, toMs) {
  const result = { recordedSeconds: 0, sessionCount: 0 };
  if (!fs.existsSync(dir)) return result;
  const root = `${REPO_ROOT.replace(/\\/g, "/").toLowerCase()}/`;
  const files = [];
  (function walk(d) {
    fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
      const q = path.join(d, e.name);
      if (e.isDirectory()) walk(q);
      else if (q.endsWith(".jsonl")) files.push(q);
    });
  })(dir);
  files.forEach((file) => {
    const events = []; // [ms, esEdicion]
    fs.readFileSync(file, "utf8").split("\n").forEach((line) => {
      if (!line.includes('"timestamp"')) return;
      let entry;
      try { entry = JSON.parse(line); } catch { return; }
      const ms = Date.parse(entry.timestamp);
      if (!ms || !["user", "assistant"].includes(entry.type)) return;
      const isEdit = Array.isArray(entry.message?.content) && entry.message.content.some((b) => {
        if (b.type !== "tool_use" || !["Edit", "Write", "NotebookEdit"].includes(b.name)) return false;
        const abs = String(b.input?.file_path || b.input?.notebook_path || "").replace(/\\/g, "/").toLowerCase();
        return abs.startsWith(root) && !abs.slice(root.length).startsWith(".claude/");
      });
      events.push([ms, isEdit]);
    });
    events.sort((a, b) => a[0] - b[0]);
    let block = null;
    const close = () => {
      if (!block || !block.edit) return;
      const start = Math.max(block.start, fromMs);
      const end = Math.min(block.end, toMs);
      if (end > start) { result.recordedSeconds += Math.round((end - start) / 1000); result.sessionCount += 1; }
    };
    events.forEach(([ms, isEdit]) => {
      if (block && ms - block.end <= ACTIVE_GAP_MS) { block.end = ms; block.edit ||= isEdit; return; }
      close();
      block = { start: ms, end: ms, edit: isEdit };
    });
    close();
  });
  return result;
}

// Reparte el valor entero `total` en proporcion a `weights`; el resto va al ultimo.
function apportion(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  let left = total;
  return weights.map((w, i) => {
    const part = i === weights.length - 1 ? left : Math.round((total * w) / sum);
    left -= part;
    return part;
  });
}

// Devuelve { "YYYY-MM-DD": [commit-parcial] } con el trabajo de cada commit repartido por dia de edicion.
function distributeCommits(commits, editIndex) {
  const byDay = {};
  commits.forEach((commit, i) => {
    const windowStart = i > 0 ? Date.parse(commits[i - 1].time) : Date.parse(commit.time) - 14 * 86400e3;
    const windowEnd = Date.parse(commit.time);
    const commitDay = ecDay(commit.time);
    const pieces = new Map(); // dia -> { changes, first, last }
    const piece = (day) => {
      if (!pieces.has(day)) pieces.set(day, { changes: [], undated: [], first: null, last: null });
      return pieces.get(day);
    };
    commit.changes.forEach((change) => {
      const edits = (editIndex.get(change.path) || []).filter((ts) => Date.parse(ts) > windowStart && Date.parse(ts) <= windowEnd);
      if (!edits.length) {
        piece(commitDay).undated.push(change);
        return;
      }
      const perDay = new Map();
      edits.forEach((ts) => {
        const day = ecDay(ts);
        const cur = perDay.get(day) || { count: 0, first: ts, last: ts };
        cur.count += 1;
        if (ts < cur.first) cur.first = ts;
        if (ts > cur.last) cur.last = ts;
        perDay.set(day, cur);
      });
      const days = [...perDay.keys()].sort();
      const weights = days.map((d) => perDay.get(d).count);
      const ins = apportion(change.insertions, weights);
      const del = apportion(change.deletions, weights);
      days.forEach((day, k) => {
        const target = piece(day);
        target.changes.push({ path: change.path, insertions: ins[k], deletions: del[k] });
        const { first, last } = perDay.get(day);
        if (!target.first || first < target.first) target.first = first;
        if (!target.last || last > target.last) target.last = last;
      });
    });
    pieces.forEach((value, day) => {
      const distributed = (pieces.size > 1 || day !== commitDay) && value.changes.length > 0;
      (byDay[day] ||= []).push({
        hash: commit.hash,
        time: commit.time,
        subject: commit.subject,
        changes: value.changes,
        ...(value.undated.length ? { undated: value.undated, windowFrom: new Date(windowStart).toISOString() } : {}),
        ...(distributed && value.first ? { editStart: value.first, editEnd: value.last } : {}),
        ...(distributed ? { distributed: true } : {}),
      });
    });
  });
  Object.values(byDay).forEach((list) => list.sort((a, b) => Date.parse(a.editStart || a.time) - Date.parse(b.editStart || b.time)));
  return byDay;
}

(async () => {
  const year = Number(args.year);
  const month = Number(args.month);
  if (!args.email || !year || !month) throw new Error("Uso: --email <correo> --year <aaaa> --month <1-12> [--manual f.json] [--author nombre] [--transcripts carpeta] [--out carpeta]");
  const author = args.author || execFileSync("git", ["config", "user.name"], { encoding: "utf8" }).trim();
  const manualJustifications = args.manual ? JSON.parse(fs.readFileSync(args.manual, "utf8")) : {};

  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
  const monthStart = `${year}-${pad(month)}-01T00:00:00-05:00`;
  const monthEnd = `${next.y}-${pad(next.m)}-01T00:00:00-05:00`;
  const since = new Date(Date.parse(monthStart) - LOOKBACK_DAYS * 86400e3).toISOString();
  const projectDir = REPO_ROOT.replace(/[^A-Za-z0-9]/g, "-").replace(/^./, (c) => c.toLowerCase());
  const transcripts = args.transcripts || path.join(os.homedir(), ".claude", "projects", projectDir);

  const allCommits = gitCommits({ since, until: monthEnd, author });
  const editIndex = loadEditIndex(transcripts);
  const distributed = distributeCommits(allCommits, editIndex);
  // Solo los dias del mes del informe; el trabajo repartido a otros meses va en su propio informe.
  const prefix = `${year}-${pad(month)}-`;
  const commits = Object.fromEntries(Object.entries(distributed).filter(([day]) => day.startsWith(prefix)));

  const devTime = loadDevelopmentTime(transcripts, Date.parse(monthStart), Date.parse(monthEnd));
  const development = { ...devTime, locPerHour: args["loc-per-hour"] ? Number(args["loc-per-hour"]) : undefined };
  const monthlySalary = Number(args.salary || process.env.OVERTIME_REPORT_MONTHLY_SALARY) || null;
  const report = await generateOvertimeJustificationReport({ email: args.email, year, month, manualJustifications, commits, development, monthlySalary });
  const file = path.join(args.out || process.cwd(), report.fileName);
  fs.writeFileSync(file, report.buffer);
  if (args.print === "true") report.rows.forEach((r) => console.log(`
${r.date} | ${r.rate} | ${r.telework ? "Teletrabajo" : r.kind} | ${r.extra}
  ${r.technical}`));
  const pieces = Object.values(commits).flat();
  console.log(
    `Desarrollo medido: ${(devTime.recordedSeconds / 3600).toFixed(1)} h en ${devTime.sessionCount} bloques de sesion
` +
    `PDF: ${file}\nNeto: ${(report.totals.netSeconds / 3600).toFixed(2)} h` +
    `${report.valuation ? ` = USD ${report.valuation.total.toFixed(2)}` : " (sin --salary: sin valor USD)"} | autor ${author}: ${allCommits.length} commits (incl. mes anterior), ` +
    `${pieces.length} registros de trabajo en ${Object.keys(commits).length} dias | ediciones indexadas: ${editIndex.size} archivos`
  );
  Object.keys(commits).sort().forEach((day) => {
    const list = commits[day];
    const code = countCodeLines(list.flatMap((c) => c.changes));
    const undated = countCodeLines(list.flatMap((c) => c.undated || []));
    console.log(`  ${day}: ${list.length} registro(s), ${code.files} archivos de codigo, +${code.insertions}/-${code.deletions} lineas | sin fecha verificable: ${undated.files} archivos, +${undated.insertions}/-${undated.deletions}`);
  });
  process.exit(0);
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
