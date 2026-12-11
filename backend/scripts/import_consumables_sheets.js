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
 *
 * Reimportacion (2026-12-08): los Sheets siguieron en uso despues del import.
 *   --only=<texto>   solo los libros cuya clave contiene el texto (se puede repetir)
 *   CORTE: desde 2026-12-08 el Sheets ya no es la fuente; los pedidos se hacen en SPI. No reimportar.
 *   --replace        si el libro ya esta importado, lo borra y lo vuelve a crear con el MISMO id. Se niega si el
 *                    expediente tiene trabajo hecho en SPI (pedidos, despachos, egresos, actas, facturas, canjes, kits, precios).
 *   --drop-spi-orders  permite descartar pedidos hechos en SPI (quedan en metadata y auditoria). Solo antes del corte.
 *   --client=<texto>=<id>  vincula el libro cuya clave contiene <texto> al cliente public.client_requests.id
 *   --drive="<asesor>:<fileId>"  descarga el Sheets vivo (GSA_KEY_JSON + GOOGLE_SUBJECT) y guarda su id de Drive: el
 *                    expediente se reconoce por ese id aunque se renombre el archivo (se puede repetir)
 *   --actor=<email>  usuario que queda en auditoria.logs (por defecto "script:import_consumables_sheets")
 *   Cada import/reimport deja registro en auditoria.logs; el reemplazo guarda en metadata.legacy_import.reimports lo que
 *   habia antes y los pedidos hechos en SPI que se descartaron. Las lineas que nacen sin saldo quedan marcadas como ya
 *   avisadas (exhausted_notified_at) para no disparar avisos de "saldo agotado" de meses atras.
 *   Precio: CONTROL_PRECIOS por hoja/fila y, si falta, CATALOGO_PRECIOS por codigo.
 *   Nota libre con "egreso <numero>" (sin "prestamo") en una celda con cantidad = envio anotado a mano.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const XLSX = require("xlsx");
const { Client } = require("pg");

const ROOT = process.argv[2];
const APPLY = process.argv.includes("--apply");
const FIX_UNITS = process.argv.includes("--fix-units");
const REPLACE = process.argv.includes("--replace");
const DROP_SPI_ORDERS = process.argv.includes("--drop-spi-orders");
const argValues = (name) => process.argv.filter((arg) => arg.startsWith(`--${name}=`)).map((arg) => arg.slice(name.length + 3));
const ONLY = argValues("only");
const CLIENTS = argValues("client").map((value) => {
  const at = value.lastIndexOf("=");
  return { match: value.slice(0, at), id: Number(value.slice(at + 1)) };
});
// "1.234,56" / "834,00" / 834 -> numero
const money = (value) => {
  if (typeof value === "number") return value;
  const text = String(value ?? "").trim();
  const n = Number(text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text);
  return Number.isFinite(n) ? n : 0;
};
const codeKey = (value) => String(value ?? "").replace(/\s+/g, "").replace(/^0+/, "");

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
  const catalogPrices = new Map();
  if (wb.Sheets.CATALOGO_PRECIOS) {
    for (const row of XLSX.utils.sheet_to_json(wb.Sheets.CATALOGO_PRECIOS, { defval: "" })) {
      const price = money(row.PRECIO_UNITARIO);
      if (price > 0 && !catalogPrices.has(codeKey(row.ID))) catalogPrices.set(codeKey(row.ID), price);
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
        // CATALOGO_PRECIOS primero: CONTROL_PRECIOS es una plantilla copiada entre libros (hojas "Hoja 1"/"OPERATIVA ...").
        unit_price: catalogPrices.get(codeKey(rows[r][0])) || prices.get(`${sheetName}|${r + 1}`) || null,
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
        } else if (requested > 0 && /egreso\D{0,12}(\d{4,})/i.test(note) && !/PRESTAMO|PR[ÉE]STAMO/i.test(note)) {
          // Envio anotado a mano (sin "ENVIO REGISTRADO" del Apps Script): se toma lo pedido como enviado en la fecha de la columna.
          cell.sent = requested;
          cell.egreso = note.match(/egreso\D{0,12}(\d{4,})/i)[1];
          cell.manual = true;
          book.issues.push(`${sheetName} ${addr}: envio anotado a mano, egreso ${cell.egreso} (${requested} u)`);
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
      line.saldo = saldo; // agotado (saldo 0) nace ya avisado: el aviso "SIN RESTANTE" se dio en el Sheets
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

// Borra un expediente importado para recrearlo con el mismo id. Se niega si en SPI ya hubo trabajo que el Sheets no tiene.
// Los despachos importados llevan created_at = fecha del envio (anterior al import); uno posterior al import se hizo en SPI.
async function deleteImportedFile(db, fileId) {
  const { rows: [file] } = await db.query(
    "SELECT id, metadata, created_at, registered_at FROM public.consumable_files WHERE id = $1 FOR UPDATE", [fileId],
  );
  const since = file.metadata?.legacy_import?.reimported_at || file.metadata?.legacy_import?.imported_at;
  const orders = "SELECT id FROM public.consumable_orders WHERE consumable_file_id = $1";
  const lines = "SELECT l.id FROM public.consumable_file_lines l JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id WHERE s.consumable_file_id = $1";
  const { rows: [work] } = await db.query(
    `SELECT
       (SELECT COUNT(*) FROM public.consumable_dispatch_lines WHERE consumable_order_id IN (${orders}) AND created_at > $2::timestamptz)::int AS despachos,
       (SELECT COUNT(*) FROM public.consumable_dispatch_shipments WHERE consumable_order_id IN (${orders}))::int AS egresos,
       (SELECT COUNT(*) FROM public.consumable_dispatch_receipts WHERE consumable_order_id IN (${orders}))::int AS actas,
       (SELECT COUNT(*) FROM public.consumable_dispatch_invoices WHERE consumable_order_id IN (${orders}))::int AS facturas,
       (SELECT COUNT(*) FROM public.consumable_swaps WHERE consumable_file_id = $1)::int AS canjes,
       (SELECT COUNT(*) FROM public.consumable_line_price_changes WHERE consumable_file_line_id IN (${lines}))::int AS cambios_precio,
       (SELECT COUNT(*) FROM public.consumable_replenishments WHERE consumable_file_line_id IN (${lines}))::int AS reposiciones,
       (SELECT COUNT(*) FROM public.consumable_kit_openings k JOIN public.consumable_dispatch_lines d ON d.id = k.dispatch_line_id
         WHERE d.consumable_order_id IN (${orders}))::int AS kits,
       (SELECT COUNT(*) FROM public.consumable_orders WHERE consumable_file_id = $1 AND created_at > $2::timestamptz)::int AS pedidos_spi`,
    [fileId, since || "infinity"],
  );
  // Desde el corte del Sheets (2026-12-08) los pedidos se hacen en SPI: un pedido SPI tambien bloquea, salvo --drop-spi-orders.
  const blocking = Object.entries(work).filter(([key, n]) => (key !== "pedidos_spi" || !DROP_SPI_ORDERS) && n > 0);
  if (blocking.length) return { blocked: blocking.map(([key, n]) => `${n} ${key}`).join(", ") + " hechos en SPI" };
  const { rows: spiOrders } = await db.query(
    `SELECT o.id, o.period, o.status, o.created_at, u.email AS requested_by, o.notes,
            COALESCE(json_agg(json_build_object('item', l.item_name, 'units', ol.requested_units)) FILTER (WHERE ol.id IS NOT NULL), '[]') AS lines
       FROM public.consumable_orders o
       LEFT JOIN public.users u ON u.id = o.requested_by
       LEFT JOIN public.consumable_order_lines ol ON ol.consumable_order_id = o.id
       LEFT JOIN public.consumable_file_lines l ON l.id = ol.consumable_file_line_id
      WHERE o.consumable_file_id = $1 AND o.created_at > $2::timestamptz
      GROUP BY o.id, u.email ORDER BY o.created_at`,
    [fileId, since || "infinity"],
  );
  const summary = await fileSummary(db, fileId);
  await db.query(`DELETE FROM public.consumable_dispatch_lines WHERE consumable_order_id IN (${orders}) OR carried_forward_order_id IN (${orders})`, [fileId]);
  await db.query(`DELETE FROM public.consumable_order_lines WHERE consumable_order_id IN (${orders})`, [fileId]);
  await db.query("DELETE FROM public.consumable_orders WHERE consumable_file_id = $1", [fileId]);
  await db.query(`DELETE FROM public.consumable_file_lines WHERE id IN (${lines})`, [fileId]);
  await db.query("DELETE FROM public.consumable_file_sections WHERE consumable_file_id = $1", [fileId]);
  await db.query("DELETE FROM public.consumable_files WHERE id = $1", [fileId]);
  return { ...file, spiOrders, summary };
}

async function fileSummary(db, fileId) {
  const { rows: [s] } = await db.query(
    `SELECT f.process_name, f.process_code, f.client_id,
       (SELECT COUNT(*) FROM public.consumable_file_lines l JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id WHERE s.consumable_file_id = f.id)::int AS lineas,
       (SELECT COUNT(*) FROM public.consumable_orders o WHERE o.consumable_file_id = f.id)::int AS pedidos,
       (SELECT COUNT(*) FROM public.consumable_dispatch_lines d JOIN public.consumable_orders o ON o.id = d.consumable_order_id WHERE o.consumable_file_id = f.id)::int AS despachos,
       (SELECT COALESCE(SUM(d.sent_units), 0) FROM public.consumable_dispatch_lines d JOIN public.consumable_orders o ON o.id = d.consumable_order_id WHERE o.consumable_file_id = f.id)::float AS unidades_despachadas,
       (SELECT COALESCE(SUM(d.sent_units * COALESCE(d.unit_price, 0)), 0) FROM public.consumable_dispatch_lines d JOIN public.consumable_orders o ON o.id = d.consumable_order_id WHERE o.consumable_file_id = f.id)::float AS valor_despachado
     FROM public.consumable_files f WHERE f.id = $1`,
    [fileId],
  );
  return s;
}

// Expediente ya importado: primero por id de Drive (sobrevive a renombrar el Sheets), si no por carpeta/archivo.
async function findImported(db, book) {
  const { rows } = await db.query(
    `SELECT id FROM public.consumable_files
      WHERE ($1::text IS NOT NULL AND metadata->'legacy_import'->>'drive_file_id' = $1)
         OR metadata->'legacy_import'->>'key' = $2
      ORDER BY (metadata->'legacy_import'->>'drive_file_id' = $1) DESC NULLS LAST LIMIT 1`,
    [book.driveFileId || null, book.key],
  );
  return rows;
}

async function importBook(db, book, plan, ctx) {
  const existing = await findImported(db, book);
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
  if (existing.length && !REPLACE) return { skipped: `ya importado (${existing[0].id})` };
  const advisor = await resolveAdvisor(db, book);
  if (!advisor) return { skipped: `asesor "${book.advisorFolder}" no existe en usuarios activos` };
  let reuse = null;
  if (existing.length) {
    reuse = await deleteImportedFile(db, existing[0].id);
    if (reuse.blocked) return { skipped: `no se reemplaza (${existing[0].id}): ${reuse.blocked}` };
  }
  const clientMatch = CLIENTS.find((c) => book.key.includes(c.match));
  let clientSnapshot = null;
  if (clientMatch) {
    const { rows: [cr] } = await db.query(
      "SELECT id, commercial_name, ruc_cedula, establishment_city, establishment_province FROM public.client_requests WHERE id = $1",
      [clientMatch.id],
    );
    if (!cr) throw new Error(`cliente ${clientMatch.id} no existe en client_requests`);
    clientSnapshot = {
      id: Number(cr.id), name: cr.commercial_name, legal_name: cr.commercial_name, commercial_name: cr.commercial_name,
      ruc: cr.ruc_cedula, city: cr.establishment_city, province: cr.establishment_province,
    };
  }

  const meta = book.sections.find((s) => s.meta.entity)?.meta || book.sections[0].meta;
  const baseName = book.fileName.replace(/\.xlsx$/i, "").replace(/^TICS\s*-?\s*/i, "").trim();
  const entity = meta.entity || clientSnapshot?.name || baseName;
  const fileId = reuse?.id || crypto.randomUUID();
  const metadata = {
    standalone: {
      process_name_snapshot: baseName,
      contracting_entity: entity,
      same_entity_as_client: clientSnapshot ? true : !meta.client || meta.client === meta.entity,
      client_id: clientSnapshot?.id || null,
      client_name: clientSnapshot?.name || meta.client || entity,
      client_snapshot: clientSnapshot,
      contract_object: meta.object || null,
      advisor_user_id: advisor.id,
      advisor_name: advisor.fullname,
      advisor_email: advisor.email,
      advisor_role: advisor.role,
      selected_equipment_ids: [],
      selected_equipment: [],
      documents: reuse?.metadata?.standalone?.documents || {},
      // La ciudad del cliente manda: la de la hoja suele venir de PLANTILLA_BASE (Guaranda).
      city: clientSnapshot ? [clientSnapshot.province, clientSnapshot.city].filter(Boolean).join("/") : meta.city || null,
      updated_at: new Date().toISOString(),
    },
    legacy_import: {
      key: book.key,
      source: "sheets_apps_script",
      imported_at: reuse?.metadata?.legacy_import?.imported_at || new Date().toISOString(),
      drive_file_id: book.driveFileId || reuse?.metadata?.legacy_import?.drive_file_id || null,
      ...(reuse ? {
        reimported_at: new Date().toISOString(),
        // Historial de reimportaciones: lo que habia antes y los pedidos hechos en SPI que se descartaron.
        reimports: [...(reuse.metadata?.legacy_import?.reimports || []), {
          at: new Date().toISOString(), before: reuse.summary, dropped_spi_orders: reuse.spiOrders,
        }],
      } : {}),
      closed_unsent_units: plan.closedUnsent,
      documents_pending: true,
    },
  };
  await db.query(
    `INSERT INTO public.consumable_files (id, origin_type, process_name, process_code, status, registered_at, metadata, created_by, created_at, updated_at, client_id)
     VALUES ($1, 'standalone', $2, $3, 'registered', COALESCE($6::timestamptz, NOW()), $4::jsonb, $5, COALESCE($7::timestamptz, NOW()), NOW(), $8)`,
    [fileId, baseName, meta.process_code && meta.process_code !== "NA" ? meta.process_code : null, JSON.stringify(metadata), advisor.id,
      reuse?.registered_at || null, reuse?.created_at || null, clientSnapshot?.id || null],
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
           presentation_unit, units_per_box, box_qty, max_units, unit_price, snapshot, created_by, created_at, updated_at, exhausted_notified_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'unidad', $11, $12, $7, $8, $9::jsonb, $10, NOW(), NOW(), CASE WHEN $13 THEN NOW() END) RETURNING id`,
        [sec.id, `legacy:${line.row}`, line.item, guessItemType(line.item, catalog?.type), catalog ? "catalog" : "manual",
          catalog?.id || null, line.max_units, line.unit_price,
          JSON.stringify({ imported_from: "sheets", code: line.code || null, sheet: section.sheetName, row: line.row, sheet_restante: line.sheet_restante }),
          advisor.id, packOf(line).unitsPerBox, packOf(line).boxQty, line.max_units > 0 && line.saldo <= 0],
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
        [ord.id, ol.id, x.cell.sent, x.cell.alcance ? "Alcance (Sheets)" : x.cell.manual ? "Envio anotado a mano en el Sheets" : null, ctx.users.get(x.cell.sent_by) || null,
          `${sentAt}T12:00:00-05:00`, sentAt, x.cell.egreso, batches.get(batchKey), x.line.unit_price],
      );
    }
  }
  const after = await fileSummary(db, fileId);
  // Escritura directa (sin auditMiddleware): se deja el rastro en auditoria.logs a mano.
  await db.query(
    `INSERT INTO auditoria.logs (usuario_id, usuario_email, rol, modulo, accion, descripcion, datos_anteriores, datos_nuevos, auto, creado_en)
     VALUES ($1, $2, $3, 'consumable-files', $4, $5, $6::jsonb, $7::jsonb, true, NOW())`,
    [ctx.actor?.id || null, ctx.actor?.email || "script:import_consumables_sheets", ctx.actor?.role || null,
      reuse ? "reimport_sheets" : "import_sheets",
      `${reuse ? "Reimportado" : "Importado"} desde el Sheets ${book.key}${book.driveFileId ? ` (Drive ${book.driveFileId})` : ""}`,
      reuse ? JSON.stringify({ file_id: fileId, ...reuse.summary, dropped_spi_orders: reuse.spiOrders }) : null,
      JSON.stringify({ file_id: fileId, client_id: clientSnapshot?.id || null, ...after })],
  );
  return { fileId, advisor: advisor.email, after };
}

// --drive="<carpeta asesor>:<fileId>": descarga el Sheets vivo como xlsx a <carpeta>/<asesor>/<nombre>.xlsx con la cuenta
// de servicio (GSA_KEY_JSON + GOOGLE_SUBJECT del entorno) y recuerda el id de Drive del libro.
async function downloadDriveBooks() {
  const specs = argValues("drive");
  const ids = new Map();
  if (!specs.length) return ids;
  const { google } = require("googleapis");
  const key = JSON.parse(process.env.GSA_KEY_JSON || "{}");
  if (!key.client_email || !process.env.GOOGLE_SUBJECT) throw new Error("--drive necesita GSA_KEY_JSON y GOOGLE_SUBJECT en el entorno");
  const auth = new google.auth.JWT({
    email: key.client_email, key: key.private_key.replace(/\\n/g, "\n"),
    // Mismo scope que el backend: la delegacion de dominio no autoriza drive.readonly. Solo se lee y exporta.
    scopes: ["https://www.googleapis.com/auth/drive"], subject: process.env.GOOGLE_SUBJECT,
  });
  const drive = google.drive({ version: "v3", auth });
  for (const spec of specs) {
    const at = spec.lastIndexOf(":");
    const advisorFolder = spec.slice(0, at);
    const fileId = spec.slice(at + 1);
    const { data: meta } = await drive.files.get({ fileId, fields: "name,modifiedTime", supportsAllDrives: true });
    const fileName = `${meta.name.replace(/[\\/:*?"<>|]/g, "_").trim()}.xlsx`;
    const { data } = await drive.files.export(
      { fileId, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }, { responseType: "arraybuffer" },
    );
    fs.mkdirSync(path.join(ROOT, advisorFolder), { recursive: true });
    fs.writeFileSync(path.join(ROOT, advisorFolder, fileName), Buffer.from(data));
    ids.set(`${advisorFolder}/${fileName}`, fileId);
    console.log(`Drive ${fileId} -> ${advisorFolder}/${fileName} (modificado ${meta.modifiedTime})`);
  }
  return ids;
}

(async () => {
  const driveIds = await downloadDriveBooks();
  const books = [];
  for (const advisorFolder of fs.readdirSync(ROOT).filter((d) => fs.statSync(path.join(ROOT, d)).isDirectory())) {
    for (const fileName of fs.readdirSync(path.join(ROOT, advisorFolder))) {
      if (!fileName.endsWith(".xlsx") || SKIP.test(fileName)) continue;
      if (ONLY.length && !ONLY.some((text) => `${advisorFolder}/${fileName}`.includes(text))) continue;
      const book = parseBook(advisorFolder, fileName);
      book.driveFileId = driveIds.get(book.key) || null;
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
  const actorArg = argValues("actor")[0];
  if (actorArg) {
    ctx.actor = (await db.query("SELECT id, email, role FROM public.users WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1) LIMIT 1", [actorArg])).rows[0];
    if (!ctx.actor) throw new Error(`--actor ${actorArg} no existe en usuarios`);
  }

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
    const allLines = book.sections.flatMap((s) => s.lines);
    const value = dispatched.reduce((acc, x) => acc + x.cell.sent * (x.line.unit_price || 0), 0);
    console.log(`  precios: ${allLines.filter((l) => l.unit_price).length}/${lines} lineas | valor despachado USD ${value.toFixed(2)} | sin precio: ${allLines.filter((l) => !l.unit_price).map((l) => l.item.slice(0, 25)).join("; ") || "-"}`);
    const client = CLIENTS.find((c) => book.key.includes(c.match));
    if (client) console.log(`  cliente: client_requests.id ${client.id}`);
    const prev = await findImported(db, book);
    if (prev.length) console.log(`  ya importado ${prev[0].id}: ${REPLACE ? "se REEMPLAZA (mismo id)" : "se omite (usa --replace)"}`);
    if (prev.length && REPLACE) {
      const { rows: spi } = await db.query(
        `SELECT o.period, o.status, o.created_at::date AS creado, u.email FROM public.consumable_orders o
           JOIN public.consumable_files f ON f.id = o.consumable_file_id LEFT JOIN public.users u ON u.id = o.requested_by
          WHERE f.id = $1 AND o.created_at > COALESCE(f.metadata->'legacy_import'->>'reimported_at', f.metadata->'legacy_import'->>'imported_at')::timestamptz`,
        [prev[0].id],
      );
      spi.forEach((o) => console.log(`  ! se descarta pedido hecho en SPI: ${o.period} ${o.status} creado ${o.creado.toISOString().slice(0, 10)} por ${o.email} (queda guardado en metadata y auditoria)`));
    }
    console.log(`  lineas que nacen agotadas (sin aviso nuevo): ${allLines.filter((l) => l.max_units > 0 && l.saldo <= 0).length} | Drive: ${book.driveFileId || "-"}`);
    if (plan.closedUnsent) console.log(`  ! ${plan.closedUnsent} u pedidas sin envio en pedidos anteriores al ultimo despacho (${plan.lastSentDate}): se cierran`);
    if (plan.stockExplained) console.log(`  i ${plan.stockExplained} linea(s) con saldo mayor que RESTANTE del Sheets: la formula del Sheets resta las columnas "Stock"`);
    plan.restanteDiffs.slice(0, 5).forEach((d) => console.log(`  ! RESTANTE distinto: ${d}`));
    if (plan.restanteDiffs.length > 5) console.log(`  ! ... ${plan.restanteDiffs.length - 5} diferencia(s) de RESTANTE mas`);
    book.issues.slice(0, 15).forEach((i) => console.log(`  ! ${i}`));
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
