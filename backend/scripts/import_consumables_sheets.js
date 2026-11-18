/**
 * Importa al modulo consumable-files los expedientes en curso del Sheets anterior (Apps Script de Logistica).
 *
 * Uso:
 *   node scripts/import_consumables_sheets.js "<carpeta>"            -> prueba en seco: reporte, no escribe
 *   node scripts/import_consumables_sheets.js "<carpeta>" --apply    -> escribe (un expediente por libro, transaccion por libro)
 *   node scripts/import_consumables_sheets.js "<carpeta>" --apply --fix-units -> en libros ya importados corrige
 *     unidades por caja (DET/KIT) y cajas maximas de las lineas que quedaron con 1
 *
 * <carpeta> contiene una subcarpeta por asesor responsable ("Alex Fariño", "Galo Leon", ...) con los .xlsx descargados.
 * Conexion: DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, DB_SSL del entorno (no lee .env).
 *
 * Reglas (decididas con el usuario, 2026-11-09):
 *  - Solo libros con la "HOJA DE CONTROL DE DETERMINACIONES" del sistema anterior; se ignoran SIN USO, COPIAS, "Copia de",
 *    PRUEBAS y duplicados "(1)". Los libros de formato libre quedan fuera (se crean a mano).
 *  - Libro = expediente registrado, origen standalone, marca metadata.legacy_import; hoja = seccion; fila con maximo o pedidos = linea.
 *    Los documentos previos quedan pendientes (no bloquean: el bloqueo solo aplica al registrar).
 *  - Columna con fecha entre F y ESTADO = pedido (se agrupan por fecha entre hojas); las columnas "Stock ..." se ignoran.
 *    Celda = linea de pedido. Nota "ENVIO REGISTRADO" = despacho con fecha, egreso y usuario. Las celdas ALCANCE consumen
 *    saldo igual que en la formula RESTANTE del Sheets (maximo - suma de la fila).
 *  - Lo pedido sin envio en pedidos anteriores al ultimo despacho del libro se cierra (dato historico, queda anotado).
 *    Lo pedido despues del ultimo despacho queda por despachar.
 *  - Idempotente: si ya existe un expediente con el mismo metadata.legacy_import.key, el libro se omite.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const XLSX = require("xlsx");
const { Client } = require("pg");

const ROOT = process.argv[2];
const APPLY = process.argv.includes("--apply");
const FIX_UNITS = process.argv.includes("--fix-units");

// El Sheets cuenta UNIDADES (determinaciones): E = C (DET/KIT) x D (cajas). En SPI eso es
// units_per_box = DET/KIT y box_qty = cajas; si C x D no cuadra con E se deja 1 (unidad = empaque).
function packOf(line) {
  const det = Number(line.det_per_kit || 0);
  const boxes = Number(line.max_boxes || 0);
  if (det > 1 && boxes > 0 && Math.abs(det * boxes - Number(line.max_units || 0)) < det) return { unitsPerBox: det, boxQty: boxes };
  return { unitsPerBox: 1, boxQty: line.max_units };
}
const FALLBACK_ADVISOR = (process.argv.find((arg) => arg.startsWith("--fallback-advisor=")) || "").split("=")[1] || null;
const SKIP = /SIN USO|COPIAS|Copia de|PRUEBAS|\(1\)/i;
const SHEET_TITLE = "HOJA DE CONTROL DE DETERMINACIONES";
const FIRST_ROW = 8; // fila 9 del Sheets (0-based)
const FIRST_ORDER_COL = 5; // columna F
const NAME_HINTS = { "Alex Fariño": "alex", "Galo Leon": "galo", "Jose Morales": "jose" };

if (!ROOT || !fs.existsSync(ROOT)) {
  console.error("Indica la carpeta con las subcarpetas por asesor.");
  process.exit(1);
}

const num = (value) => {
  const n = Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const field = (note, label) => {
  const match = note.match(new RegExp(`${label}:[ \\t]*([^\\n]*)`, "i"));
  return match ? match[1].trim() : "";
};
const slug = (text) => String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const isoDate = (y, m, d) => {
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return Number.isNaN(date.getTime()) || date.getUTCMonth() !== Number(m) - 1 ? null : date.toISOString().slice(0, 10);
};

function headerDate(header) {
  if (header instanceof Date) return header.toISOString().slice(0, 10);
  const text = String(header);
  let match = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (match) return isoDate(match[3], match[2], match[1]);
  match = text.match(/^(\d{1,2})\/(\d{2})(\d{4})$/); // "03/092026"
  if (match) return isoDate(match[3], match[2], match[1]);
  return null;
}

function guessItemType(name, catalogType) {
  if (["reactivo", "control", "calibrador", "consumible", "material"].includes(catalogType)) return catalogType;
  if (/cal ?set|calibr|cfas|c\.f\.a\.s/i.test(name)) return "calibrador";
  if (/control|precicontrol|check|qc/i.test(name)) return "control";
  return "reactivo";
}

function sectionLabel(sheetName, fileName) {
  if (!/^(OPERATIVA|Hoja ?\d)/i.test(sheetName)) return sheetName.trim();
  const fromFile = fileName.match(/hematolog[ií]a|gasometr[ií]as?|inmunoqu[ií]mica|qu[ií]mica|inmuno/i);
  return fromFile ? fromFile[0].toUpperCase() : "GENERAL";
}

// --- Lectura de un libro -------------------------------------------------------------------------
function parseBook(advisorFolder, fileName) {
  const wb = XLSX.readFile(path.join(ROOT, advisorFolder, fileName), { cellDates: true });
  const prices = new Map();
  if (wb.Sheets.CONTROL_PRECIOS) {
    for (const row of XLSX.utils.sheet_to_json(wb.Sheets.CONTROL_PRECIOS, { defval: "" })) {
      const price = num(row.PRECIO_UNITARIO);
      if (price > 0) prices.set(`${row.HOJA}|${row.FILA}`, price);
    }
  }
  const book = { advisorFolder, fileName, key: `${advisorFolder}/${fileName}`, sections: [], issues: [] };
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
    if (sheetName === "PLANTILLA_BASE" || String(rows[0]?.[0]).trim().toUpperCase() !== SHEET_TITLE) continue;
    const meta = {
      entity: String(rows[1]?.[2] || "").trim(),
      client: String(rows[2]?.[2] || "").trim(),
      process_code: String(rows[3]?.[2] || "").trim(),
      object: String(rows[4]?.[2] || "").trim(),
      advisor_email: String(rows[5]?.[8] || "").trim(),
      city: String(rows[6]?.[2] || "").trim(),
    };
    const header = rows[7] || [];
    const statusRow = (rows[6] || []).map((value) => String(value).trim().toUpperCase());
    const estadoCol = statusRow.indexOf("ESTADO") > 0 ? statusRow.indexOf("ESTADO") : header.length;
    const restanteCol = statusRow.indexOf("RESTANTE");
    const cols = [];
    const stockCols = [];
    for (let c = FIRST_ORDER_COL; c < estadoCol; c += 1) {
      const value = header[c];
      if (/STOCK/i.test(String(value))) stockCols.push(c);
      if (/STOCK/i.test(String(value))) continue;
      // Columna sin encabezado pero con cantidades: el Sheets la suma en RESTANTE, asi que es un pedido.
      if (value === "" && !rows.slice(FIRST_ROW).some((row) => typeof row[c] === "number" && row[c] > 0)) continue;
      const label = value === "" ? `(columna ${XLSX.utils.encode_col(c)} sin encabezado)` : value instanceof Date ? headerDate(value) : String(value).trim();
      cols.push({ c, label, date: value === "" ? null : headerDate(value) });
    }
    const lines = [];
    for (let r = FIRST_ROW; r < rows.length; r += 1) {
      const item = String(rows[r]?.[1] || "").trim();
      if (!item) continue;
      const line = {
        row: r + 1,
        code: String(rows[r][0] || "").replace(/\s+/g, ""),
        item,
        det_per_kit: num(rows[r][2]),
        max_boxes: num(rows[r][3]),
        max_units: num(rows[r][4]),
        sheet_restante: restanteCol < 0 || rows[r][restanteCol] === "" ? null : num(rows[r][restanteCol]),
        unit_price: prices.get(`${sheetName}|${r + 1}`) || null,
        // La formula RESTANTE del Sheets suma tambien las columnas "Stock": se guarda para explicar diferencias.
        stock_in_sum: stockCols.reduce((acc, c) => acc + (typeof rows[r][c] === "number" ? rows[r][c] : 0), 0),
        cells: [],
      };
      for (const col of cols) {
        const requested = num(rows[r][col.c]);
        const addr = XLSX.utils.encode_cell({ r, c: col.c });
        const note = (ws[addr]?.c || []).map((comment) => comment.t).join("\n");
        if (!requested && !/ENVIO REGISTRADO/i.test(note)) continue;
        const cell = { col, requested, sent: 0, sent_at: null, egreso: null, sent_by: null, alcance: false };
        if (/ENVIO REGISTRADO/i.test(note)) {
          cell.sent = num(field(note, "Enviado acumulado") || field(note, "Enviado en este lote"));
          cell.sent_at = field(note, "Fecha envio") || null;
          cell.egreso = field(note, "Nro Egreso") || null;
          cell.alcance = /^ALCANCE/i.test(field(note, "Tipo"));
          const emails = note.match(/[\w.+-]+@fam-project\.com/gi);
          cell.sent_by = emails ? emails[emails.length - 1].toLowerCase() : null;
        } else if (note.trim()) {
          book.issues.push(`${sheetName} ${addr}: comentario libre "${note.replace(/\s+/g, " ").slice(0, 60)}" (se toma como pedido sin envio)`);
        }
        line.cells.push(cell);
      }
      if (line.max_units > 0 || line.cells.length) lines.push(line);
    }
    // Fecha de columnas sin fecha legible: la del primer envio registrado o la de la columna anterior.
    cols.forEach((col, index) => {
      if (col.date) return;
      const sentDates = lines.flatMap((l) => l.cells.filter((c) => c.col === col && c.sent_at).map((c) => c.sent_at)).sort();
      const previous = cols[index - 1]?.date || null;
      // Nunca antes de la columna anterior: el encabezado mal escrito no puede reordenar los pedidos.
      col.date = sentDates[0] && (!previous || sentDates[0] >= previous) ? sentDates[0] : previous || sentDates[0] || null;
      book.issues.push(`${sheetName}: columna "${col.label}" sin fecha legible -> se usa ${col.date || "SIN FECHA"}`);
    });
    if (lines.length) book.sections.push({ sheetName, label: sectionLabel(sheetName, fileName), meta, lines });
  }
  return book;
}

// --- Plan de importacion (sin base de datos) -----------------------------------------------------
function planBook(book) {
  const orders = new Map(); // fecha -> pedido
  for (const section of book.sections) {
    for (const line of section.lines) {
      for (const cell of line.cells) {
        const date = cell.col.date;
        if (!orders.has(date)) orders.set(date, { date, labels: new Set(), cells: [] });
        orders.get(date).labels.add(`${section.label}: ${cell.col.label}`);
        orders.get(date).cells.push({ section, line, cell });
      }
    }
  }
  const sorted = [...orders.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const lastSentDate = sorted.filter((o) => o.cells.some((x) => x.cell.sent > 0)).map((o) => o.date).pop() || null;
  // Saldo por linea en orden cronologico: base = lo que cabe en el maximo, el resto es excedente aprobado.
  const used = new Map();
  let closedUnsent = 0;
  for (const order of sorted) {
    const requested = order.cells.reduce((acc, x) => acc + x.cell.requested, 0);
    const sent = order.cells.reduce((acc, x) => acc + Math.min(x.cell.sent, x.cell.requested || x.cell.sent), 0);
    const historical = lastSentDate && order.date < lastSentDate;
    order.status = sent >= requested && requested > 0 ? "dispatched"
      : historical ? "dispatched"
      : sent > 0 ? "partially_dispatched" : "approved";
    order.unsent = Math.max(0, requested - sent);
    if (historical && order.unsent) closedUnsent += order.unsent;
    for (const x of order.cells) {
      const key = x.line;
      const before = Math.max(0, x.line.max_units - (used.get(key) || 0));
      const base = Math.min(x.cell.requested, before);
      Object.assign(x, { carryover: 0, newUnits: x.cell.requested, base, extra: x.cell.requested - base, before });
      used.set(key, (used.get(key) || 0) + base);
    }
  }
  const restanteDiffs = [];
  let plan_explained = 0;
  for (const section of book.sections) {
    for (const line of section.lines) {
      const saldo = Math.max(0, line.max_units - (used.get(line) || 0));
      const sheetWithoutStock = Math.max(0, line.sheet_restante + line.stock_in_sum);
      const explained = line.stock_in_sum > 0 && (Math.abs(saldo - sheetWithoutStock) < 0.001 || (line.sheet_restante === 0 && saldo <= sheetWithoutStock));
      if (explained) plan_explained += 1;
      if (line.sheet_restante !== null && Math.abs(saldo - Math.max(0, line.sheet_restante)) > 0.001 && !explained) {
        restanteDiffs.push(`${section.label} fila ${line.row} ${line.item.slice(0, 30)}: SPI ${saldo} vs Sheets ${line.sheet_restante}`);
      }
    }
  }
  return { orders: sorted, lastSentDate, closedUnsent, restanteDiffs, stockExplained: plan_explained };
}

// --- Escritura -----------------------------------------------------------------------------------
async function resolveAdvisor(db, book) {
  const email = book.sections.map((s) => s.meta.advisor_email).find((e) => /@fam-project\.com$/i.test(e));
  const hint = NAME_HINTS[book.advisorFolder] || slug(book.advisorFolder).split("_")[0];
  const surname = slug(book.advisorFolder).split("_").pop();
  const { rows } = await db.query(
    `SELECT id, email, fullname, role FROM public.users
      WHERE active = true AND (LOWER(email) = LOWER($1) OR (LOWER(email) LIKE $2 || '%' AND LOWER(email) LIKE '%' || $3 || '%'))
      ORDER BY (LOWER(email) = LOWER($1)) DESC LIMIT 1`,
    [email || "", hint, surname],
  );
  if (rows[0] || !FALLBACK_ADVISOR) return rows[0] || null;
  const { rows: fallback } = await db.query(
    "SELECT id, email, fullname, role FROM public.users WHERE active = true AND (LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1)) LIMIT 1",
    [FALLBACK_ADVISOR],
  );
  return fallback[0] ? { ...fallback[0], fallback: true } : null;
}

async function importBook(db, book, plan, ctx) {
  const { rows: existing } = await db.query(
    "SELECT id FROM public.consumable_files WHERE metadata->'legacy_import'->>'key' = $1", [book.key],
  );
  if (existing.length && FIX_UNITS) {
    let fixed = 0;
    for (const section of book.sections) {
      for (const line of section.lines) {
        const { unitsPerBox, boxQty } = packOf(line);
        if (unitsPerBox === 1) continue;
        const { rowCount } = await db.query(
          `UPDATE public.consumable_file_lines l SET units_per_box = $1, box_qty = $2, updated_at = NOW()
             FROM public.consumable_file_sections s
            WHERE s.id = l.consumable_file_section_id AND s.consumable_file_id = $3 AND s.label = $4
              AND l.item_key = $5 AND l.units_per_box = 1`,
          [unitsPerBox, boxQty, existing[0].id, section.label, `legacy:${line.row}`],
        );
        fixed += rowCount;
      }
    }
    return { skipped: `ya importado (${existing[0].id}); unidades por caja corregidas en ${fixed} linea(s)` };
  }
  if (existing.length) return { skipped: `ya importado (${existing[0].id})` };
  const advisor = await resolveAdvisor(db, book);
  if (!advisor) return { skipped: `asesor "${book.advisorFolder}" no existe en usuarios activos` };

  const meta = book.sections.find((s) => s.meta.entity)?.meta || book.sections[0].meta;
  const baseName = book.fileName.replace(/\.xlsx$/i, "").replace(/^TICS\s*-?\s*/i, "").trim();
  const entity = meta.entity || baseName;
  const fileId = crypto.randomUUID();
  const metadata = {
    standalone: {
      process_name_snapshot: baseName,
      contracting_entity: entity,
      same_entity_as_client: !meta.client || meta.client === meta.entity,
      client_id: null,
      client_name: meta.client || entity,
      client_snapshot: null,
      contract_object: meta.object || null,
      advisor_user_id: advisor.id,
      advisor_name: advisor.fullname,
      advisor_email: advisor.email,
      advisor_role: advisor.role,
      selected_equipment_ids: [],
      selected_equipment: [],
      documents: {},
      city: meta.city || null,
      updated_at: new Date().toISOString(),
    },
    legacy_import: {
      key: book.key,
      source: "sheets_apps_script",
      imported_at: new Date().toISOString(),
      closed_unsent_units: plan.closedUnsent,
      documents_pending: true,
    },
  };
  await db.query(
    `INSERT INTO public.consumable_files (id, origin_type, process_name, process_code, status, registered_at, metadata, created_by, created_at, updated_at)
     VALUES ($1, 'standalone', $2, $3, 'registered', NOW(), $4::jsonb, $5, NOW(), NOW())`,
    [fileId, baseName, meta.process_code && meta.process_code !== "NA" ? meta.process_code : null, JSON.stringify(metadata), advisor.id],
  );

  const lineIds = new Map();
  for (const [index, section] of book.sections.entries()) {
    const { rows: [sec] } = await db.query(
      `INSERT INTO public.consumable_file_sections (consumable_file_id, area_code, label, sort_order, created_at, updated_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW()) RETURNING id`,
      [fileId, slug(section.label) || `seccion_${index + 1}`, section.label, index],
    );
    for (const line of section.lines) {
      const catalog = line.code ? ctx.catalog.get(line.code) : null;
      const { rows: [inserted] } = await db.query(
        `INSERT INTO public.consumable_file_lines (consumable_file_section_id, item_key, item_name, item_type, source_type, catalog_consumable_id,
           presentation_unit, units_per_box, box_qty, max_units, unit_price, snapshot, created_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'unidad', $11, $12, $7, $8, $9::jsonb, $10, NOW(), NOW()) RETURNING id`,
        [sec.id, `legacy:${line.row}`, line.item, guessItemType(line.item, catalog?.type), catalog ? "catalog" : "manual",
          catalog?.id || null, line.max_units, line.unit_price,
          JSON.stringify({ imported_from: "sheets", code: line.code || null, sheet: section.sheetName, row: line.row, sheet_restante: line.sheet_restante }),
          advisor.id, packOf(line).unitsPerBox, packOf(line).boxQty],
      );
      lineIds.set(line, inserted.id);
    }
  }

  for (const order of plan.orders) {
    const at = `${order.date}T12:00:00-05:00`;
    const notes = `Migrado del Sheets · ${[...order.labels].join(" · ")}`;
    const dispatchNotes = order.unsent && order.status === "dispatched"
      ? `Migracion: ${order.unsent} u pedidas sin envio registrado en el Sheets; pedido cerrado.` : null;
    const { rows: [ord] } = await db.query(
      `INSERT INTO public.consumable_orders (consumable_file_id, period, status, notes, dispatch_notes, submitted_at, approved_at, requested_by, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $6, $6) RETURNING id`,
      [fileId, order.date.slice(0, 7), order.status, notes, dispatchNotes, at, advisor.id],
    );
    const batches = new Map();
    for (const x of order.cells) {
      const { rows: [ol] } = await db.query(
        `INSERT INTO public.consumable_order_lines (consumable_order_id, consumable_file_line_id, carryover_units, requested_new_units, requested_units,
           available_before_request, base_requested_units, extra_requested_units, approved_extra_units, extra_status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10, $10) RETURNING id`,
        [ord.id, lineIds.get(x.line), x.carryover, x.newUnits, x.cell.requested, x.before, x.base, x.extra, x.extra > 0 ? "approved" : null, at],
      );
      if (x.cell.sent <= 0) continue;
      const sentAt = x.cell.sent_at || order.date;
      const batchKey = `${x.cell.egreso || ""}|${sentAt}`;
      if (!batches.has(batchKey)) batches.set(batchKey, crypto.randomUUID());
      await db.query(
        `INSERT INTO public.consumable_dispatch_lines (consumable_order_id, consumable_order_line_id, sent_units, pending_units, notes, dispatched_by,
           dispatched_at, dispatch_date, egreso_number, dispatch_batch_id, unit_price, created_at)
         VALUES ($1, $2, $3, 0, $4, $5, $6, $7, $8, $9, $10, $6)`,
        [ord.id, ol.id, x.cell.sent, x.cell.alcance ? "Alcance (Sheets)" : null, ctx.users.get(x.cell.sent_by) || null,
          `${sentAt}T12:00:00-05:00`, sentAt, x.cell.egreso, batches.get(batchKey), x.line.unit_price],
      );
    }
  }
  return { fileId, advisor: advisor.email };
}

(async () => {
  const books = [];
  for (const advisorFolder of fs.readdirSync(ROOT).filter((d) => fs.statSync(path.join(ROOT, d)).isDirectory())) {
    for (const fileName of fs.readdirSync(path.join(ROOT, advisorFolder))) {
      if (!fileName.endsWith(".xlsx") || SKIP.test(fileName)) continue;
      const book = parseBook(advisorFolder, fileName);
      if (!book.sections.length) {
        console.log(`- OMITIDO ${book.key}: sin hoja de control del sistema anterior (formato libre)`);
        continue;
      }
      if (!book.sections.some((s) => s.lines.some((l) => l.max_units > 0 || l.cells.length))) {
        console.log(`- OMITIDO ${book.key}: sin maximos ni pedidos`);
        continue;
      }
      books.push(book);
    }
  }

  const db = new Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432), user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : false,
  });
  await db.connect();
  const ctx = { catalog: new Map(), users: new Map() };
  for (const row of (await db.query("SELECT id, type, REPLACE(supplier_code, ' ', '') AS code FROM public.catalog_consumables WHERE supplier_code IS NOT NULL")).rows) {
    if (!ctx.catalog.has(row.code)) ctx.catalog.set(row.code, row);
  }
  for (const row of (await db.query("SELECT id, LOWER(email) AS email FROM public.users")).rows) ctx.users.set(row.email, row.id);

  console.log(`\n${APPLY ? "IMPORTANDO" : "PRUEBA EN SECO (sin escribir)"} en ${process.env.DB_HOST}/${process.env.DB_NAME}: ${books.length} libro(s)\n`);
  for (const book of books) {
    const plan = planBook(book);
    const lines = book.sections.reduce((acc, s) => acc + s.lines.length, 0);
    const dispatched = plan.orders.flatMap((o) => o.cells).filter((x) => x.cell.sent > 0);
    const counts = plan.orders.reduce((acc, o) => ({ ...acc, [o.status]: (acc[o.status] || 0) + 1 }), {});
    const advisor = await resolveAdvisor(db, book);
    console.log(`# ${book.key}`);
    console.log(`  asesor: ${advisor ? `${advisor.email}${advisor.fallback ? " (RESPALDO)" : ""}` : "NO ENCONTRADO"} | secciones: ${book.sections.map((s) => s.label).join(", ")} | lineas: ${lines}`);
    console.log(`  pedidos: ${plan.orders.length} ${JSON.stringify(counts)} | envios: ${dispatched.length} (sin egreso ${dispatched.filter((x) => !x.cell.egreso).length}) | catalogo: ${book.sections.flatMap((s) => s.lines).filter((l) => ctx.catalog.has(l.code)).length}/${lines}`);
    if (plan.closedUnsent) console.log(`  ! ${plan.closedUnsent} u pedidas sin envio en pedidos anteriores al ultimo despacho (${plan.lastSentDate}): se cierran`);
    if (plan.stockExplained) console.log(`  i ${plan.stockExplained} linea(s) con saldo mayor que RESTANTE del Sheets: la formula del Sheets resta las columnas "Stock"`);
    plan.restanteDiffs.slice(0, 5).forEach((d) => console.log(`  ! RESTANTE distinto: ${d}`));
    if (plan.restanteDiffs.length > 5) console.log(`  ! ... ${plan.restanteDiffs.length - 5} diferencia(s) de RESTANTE mas`);
    book.issues.slice(0, 6).forEach((i) => console.log(`  ! ${i}`));
    if (APPLY) {
      try {
        await db.query("BEGIN");
        const result = await importBook(db, book, plan, ctx);
        await db.query("COMMIT");
        console.log(`  => ${result.skipped ? `OMITIDO: ${result.skipped}` : `IMPORTADO ${result.fileId}`}`);
      } catch (error) {
        await db.query("ROLLBACK");
        console.log(`  => ERROR (sin cambios): ${error.message}`);
      }
    }
  }
  await db.end();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
