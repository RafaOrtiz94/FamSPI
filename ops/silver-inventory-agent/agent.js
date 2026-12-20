#!/usr/bin/env node
// Agente de inventario en vivo: Oracle Silver (LAN) -> SPI (Cloud Run). ADR-004 en docs/integraciones/silver.
// Lee la foto de existencias por lote con una consulta fija (query.sql) dentro de una transaccion de solo
// lectura y la envia firmada (HMAC) a POST /internal/erp/v1/product-inventory/snapshot. Solo hace conexiones
// salientes; no recibe SQL ni ordenes de afuera.
//
// Uso:  node agent.js            -> sincroniza
//       node agent.js --dry-run  -> SPI compara contra la foto vigente (el CSV del dia) sin guardar
//       node agent.js --print    -> solo consulta Oracle y muestra un resumen (no envia nada)
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const oracledb = require("oracledb");

const COLUMNS = [
  "product_code", "product_name", "class_code", "group_name", "warehouse", "sanitary_registration",
  "product_stock", "lot_stock", "unit", "section", "lot", "manufactured_at", "expires_at", "stand",
];
const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run");
const PRINT_ONLY = args.has("--print");
const DESCRIBE = args.has("--describe");
const LOG_DIR = path.join(__dirname, "logs");

function env(name, required = true) {
  const value = String(process.env[name] || "").trim();
  if (required && !value) throw new Error(`Falta la variable ${name}`);
  return value;
}

function log(level, message, extra = {}) {
  const line = JSON.stringify({ at: new Date().toISOString(), level, message, ...extra });
  console.log(line);
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFileSync(path.join(LOG_DIR, `agent-${new Date().toISOString().slice(0, 7)}.log`), `${line}\n`);
  } catch { /* el log local es de apoyo */ }
}

// Oracle DATE llega como Date en hora local: se toma el dia local, sin convertir a UTC.
const toDay = (value) => {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null;
  const pad = (n) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
};

// --describe: estructura de las fuentes de existencias de Silver (vista de lotes, definicion y tiempos).
const DESCRIBE_QUERIES = {
  objetos: "SELECT owner, object_name, object_type FROM all_objects WHERE object_name LIKE 'VW_EXIST%' OR object_name LIKE '%EXIST%LOTE%' OR object_name = 'PKGENERAL'",
  columnas_vista: "SELECT owner, column_id, column_name, data_type FROM all_tab_columns WHERE table_name = 'VW_EXIST_LOTE_WEB' ORDER BY owner, column_id",
  definicion_vista: "SELECT owner, text FROM all_views WHERE view_name = 'VW_EXIST_LOTE_WEB'",
  conteo_vista: "SELECT COUNT(*) filas, SUM(CASE WHEN exist_total > 0 THEN 1 ELSE 0 END) con_existencia, COUNT(DISTINCT articulo) articulos FROM vw_exist_lote_web",
  muestra_vista: "SELECT * FROM vw_exist_lote_web WHERE exist_total > 0 AND ROWNUM <= 5",
  columnas_registro_sanitario: "SELECT table_name, column_name FROM all_tab_columns WHERE owner = 'PRD' AND (column_name LIKE '%SANIT%' OR column_name LIKE '%REGI%SAN%' OR column_name LIKE 'REGSAN%' OR column_name LIKE '%NOTIF%') AND (table_name LIKE 'ALM%' OR table_name LIKE 'COM%' OR table_name LIKE 'IMP%')",
  bodegas_ubicacion: "SELECT secc_oficina, secc_codibode, secc_codisecc, COUNT(*) ubicaciones FROM alm_ubicacion WHERE artl_compania = :compania GROUP BY secc_oficina, secc_codibode, secc_codisecc",
  // Egresos del ERP (para vincularlos en SPI en vez de digitarlos). Solo lectura y acotado a dias recientes.
  egresos_columnas: "SELECT table_name, column_id, column_name, data_type FROM all_tab_columns WHERE owner = 'PRD' AND table_name IN ('ALM_ENTRASALI','ALM_DETAMOVI','ALM_DETALOTE') ORDER BY table_name, column_id",
  egresos_tablas_tipo_doc: "SELECT owner, table_name FROM all_tables WHERE owner = 'PRD' AND (table_name LIKE '%TIPODOC%' OR table_name LIKE '%TIPO_DOC%' OR table_name LIKE '%TPDC%')",
  egresos_tipos_60d: "SELECT tpdc_tipodocu, COUNT(*) documentos, MIN(fecha) desde, MAX(fecha) hasta FROM alm_entrasali WHERE ofcn_compania = :compania AND fecha >= TRUNC(SYSDATE) - 60 GROUP BY tpdc_tipodocu",
  egresos_muestra: "SELECT * FROM (SELECT * FROM alm_entrasali WHERE ofcn_compania = :compania AND fecha >= TRUNC(SYSDATE) - 15 ORDER BY fecha DESC) WHERE ROWNUM <= 10",
  egresos_detalle_muestra: "SELECT * FROM alm_detamovi WHERE (ensa_compania, ensa_oficina, ensa_tipodocu, ensa_numero) IN (SELECT ofcn_compania, ofcn_oficina, tpdc_tipodocu, numero FROM alm_entrasali WHERE ofcn_compania = :compania AND fecha >= TRUNC(SYSDATE) - 7) AND ROWNUM <= 20",
  egresos_tablas_cliente: "SELECT table_name, column_name FROM all_tab_columns WHERE owner = 'PRD' AND (column_name = 'IDCLIENTE' OR (column_name LIKE '%CEDURUC%' AND table_name LIKE '%CLIE%'))",
  egresos_tablas_transaccion: "SELECT table_name, column_name FROM all_tab_columns WHERE owner = 'PRD' AND column_name IN ('CODITRAN', 'CODITRAN_DESC') ",
  egresos_transacciones_60d: "SELECT incn_coditran, COUNT(*) documentos, SUM(CASE WHEN clte_idcliente IS NOT NULL THEN 1 ELSE 0 END) con_cliente, SUM(CASE WHEN vnta_numero IS NOT NULL THEN 1 ELSE 0 END) con_factura, MAX(obs) ejemplo_obs FROM alm_entrasali WHERE ofcn_compania = :compania AND tpdc_tipodocu = 'SA' AND egen_estado = 'VG' AND fecha >= TRUNC(SYSDATE) - 60 GROUP BY incn_coditran",
  egresos_lote_muestra: "SELECT * FROM alm_detalote WHERE dtmv_dtmv_id IN (SELECT dtmv_id FROM alm_detamovi WHERE (ensa_compania, ensa_oficina, ensa_tipodocu, ensa_numero) IN (SELECT ofcn_compania, ofcn_oficina, tpdc_tipodocu, numero FROM alm_entrasali WHERE ofcn_compania = :compania AND fecha >= TRUNC(SYSDATE) - 7)) AND ROWNUM <= 20",
};

async function describe(connection, compania) {
  const out = {};
  for (const [name, sql] of Object.entries(DESCRIBE_QUERIES)) {
    const started = Date.now();
    try {
      const binds = /:compania\b/.test(sql) ? { compania } : {};
      const r = await connection.execute(sql, binds, {
        outFormat: oracledb.OUT_FORMAT_OBJECT, maxRows: 60, fetchInfo: { TEXT: { type: oracledb.STRING } },
      });
      out[name] = { ms: Date.now() - started, rows: r.rows };
    } catch (error) {
      out[name] = { ms: Date.now() - started, error: error.message.split("\n")[0] };
    }
  }
  return out;
}

// Si la consulta no trae filas, se registran conteos (sin datos de productos) para saber que filtro falla.
const DIAGNOSTICS = {
  usuario_y_dueno: "SELECT USER usuario, (SELECT MAX(owner || ' ' || object_type) FROM all_objects WHERE object_name = 'ALM_UBICACION') alm_ubicacion FROM dual",
  companias_ubicacion: "SELECT artl_compania compania, COUNT(*) ubicaciones, SUM(CASE WHEN vigente = 'S' THEN 1 ELSE 0 END) vigentes FROM alm_ubicacion GROUP BY artl_compania",
  companias_articulos: "SELECT grar_compania compania, COUNT(*) articulos FROM alm_articulos GROUP BY grar_compania",
  existencia_columna: "SELECT COUNT(*) ubicaciones, SUM(CASE WHEN existencia <> 0 THEN 1 ELSE 0 END) con_existencia FROM alm_ubicacion WHERE artl_compania = :compania",
  existencia_funcion: `SELECT COUNT(*) probadas, SUM(CASE WHEN e <> 0 THEN 1 ELSE 0 END) con_existencia FROM (
    SELECT pkgeneral.f_articulo_existencia(artl_compania, artl_clase, artl_codigrup, artl_articulo, TRUNC(SYSDATE),
           secc_oficina, secc_codibode, secc_codisecc) e
      FROM alm_ubicacion WHERE artl_compania = :compania AND ROWNUM <= 300)`,
  movimientos_tipo: "SELECT entrsali, COUNT(*) movimientos FROM alm_detamovi WHERE artl_compania = :compania GROUP BY entrsali",
  lotes_detalle: "SELECT COUNT(*) detalles FROM alm_detalote",
};

async function diagnose(connection, compania) {
  const out = {};
  for (const [name, sql] of Object.entries(DIAGNOSTICS)) {
    try {
      const binds = /:compania\b/.test(sql) ? { compania } : {};
      const r = await connection.execute(sql, binds, { outFormat: oracledb.OUT_FORMAT_OBJECT, maxRows: 30 });
      out[name] = r.rows;
    } catch (error) {
      out[name] = { error: error.message.split("\n")[0] };
    }
  }
  return out;
}

let lastQueryMs = null;

// Oracle 11.2 de Silver se cae (ORA-03113) con joins o funciones analiticas sobre VW_EXIST_LOTE_WEB:
// la consulta principal es una lectura simple de la vista y lo demas se completa aqui con consultas simples.
// Si una de estas falla, la foto se envia igual sin ese dato (no es esencial).
async function enrich(connection, rows, compania) {
  const opts = { outFormat: oracledb.OUT_FORMAT_ARRAY, fetchArraySize: 2000 };
  if (rows.some((r) => r.section === null && r.stand === null)) {
    try {
      const r = await connection.execute(
        `SELECT artl_articulo, secc_codibode, MAX(secc_codisecc), MAX(codiperc) FROM alm_ubicacion
          WHERE artl_compania = :compania AND vigente = 'S' GROUP BY artl_articulo, secc_codibode`, { compania }, opts);
      const byKey = new Map(r.rows.map(([art, bod, secc, perc]) => [`${art}|${bod}`, { secc, perc }]));
      for (const row of rows) {
        const u = byKey.get(`${row.product_code}|${row.warehouse}`);
        if (u) { row.stand = u.secc ?? null; row.section = u.perc ?? null; }
      }
    } catch (error) {
      log("warn", `sin perchas/secciones: ${error.message.split("\n")[0]}`);
    }
  }
  if (rows.some((r) => r.manufactured_at === null && r.lot)) {
    try {
      const r = await connection.execute(
        "SELECT cmpn_compania, numelote, alcance, fechlote FROM alm_lote WHERE cmpn_compania = :compania AND fechlote IS NOT NULL",
        { compania }, opts);
      const byKey = new Map(r.rows.map(([cia, num, alc, fecha]) => [`${cia}|${num}|${alc}`, toDay(fecha)]));
      for (const row of rows) if (row.manufactured_at === null && byKey.has(row._lotKey)) row.manufactured_at = byKey.get(row._lotKey);
    } catch (error) {
      log("warn", `sin fechas de elaboracion: ${error.message.split("\n")[0]}`);
    }
  }
  // Existencia del producto = suma de sus lotes en la bodega (si la consulta no la trae).
  const totals = new Map();
  for (const row of rows) {
    const key = `${row.product_code}|${row.warehouse}`;
    totals.set(key, (totals.get(key) || 0) + row.lot_stock);
  }
  for (const row of rows) if (row.product_stock === null) row.product_stock = totals.get(`${row.product_code}|${row.warehouse}`);
}

// ---- Egresos (salidas SA) para SPI (ADR-005). Consultas simples (sin cruces con la vista: ORA-03113 en 11.2). ----
const DISPATCH_TYPES = ["046", "005", "010", "047", "031", "002"];
let lastDispatches = null;

async function readDispatches(connection, compania) {
  const desde = env("SILVER_EGRESOS_DESDE", false) || "2026-12-08"; // corte: egresos desde el 8-dic-2026 (decision 2026-12-10)
  const opts = { outFormat: oracledb.OUT_FORMAT_OBJECT, fetchArraySize: 1000 };
  const docFilter = `ofcn_compania = :compania AND tpdc_tipodocu = 'SA' AND fecha >= TO_DATE(:desde, 'YYYY-MM-DD')
     AND incn_coditran IN (${DISPATCH_TYPES.map((t) => `'${t}'`).join(",")})`;
  const binds = { compania, desde };
  const started = Date.now();
  const heads = (await connection.execute(
    `SELECT ofcn_compania, ofcn_oficina, tpdc_tipodocu, numero, fecha, egen_estado, incn_coditran, clte_idcliente,
            vnta_serie, vnta_numero, obs, descripc, cpre_numero, fechanul
       FROM alm_entrasali WHERE ${docFilter}`, binds, opts)).rows;
  if (!heads.length) return { dispatches: [], ms: Date.now() - started };
  const detail = (await connection.execute(
    `SELECT d.dtmv_id, d.ensa_oficina, d.ensa_tipodocu, d.ensa_numero, d.artl_articulo, d.cantidad, d.umed_unidmedi, d.secc_codibode, d.entrsali,
            (SELECT MAX(ar.nombre) FROM alm_articulos ar WHERE ar.articulo = d.artl_articulo AND ar.grar_compania = d.artl_compania
                AND ar.grar_clase = d.artl_clase AND ar.grar_codigrup = d.artl_codigrup) nombre
       FROM alm_detamovi d
      WHERE (d.ensa_compania, d.ensa_oficina, d.ensa_tipodocu, d.ensa_numero) IN
            (SELECT ofcn_compania, ofcn_oficina, tpdc_tipodocu, numero FROM alm_entrasali WHERE ${docFilter})`, binds, opts)).rows;
  const lots = (await connection.execute(
    `SELECT dtmv_dtmv_id, lote_numelote, lote_alcance, cantparc FROM alm_detalote
      WHERE dtmv_dtmv_id IN (SELECT dtmv_id FROM alm_detamovi
              WHERE (ensa_compania, ensa_oficina, ensa_tipodocu, ensa_numero) IN
                    (SELECT ofcn_compania, ofcn_oficina, tpdc_tipodocu, numero FROM alm_entrasali WHERE ${docFilter}))`, binds, opts)).rows;
  const expiry = new Map();
  if (lots.length) {
    const r = await connection.execute(
      `SELECT numelote, alcance, fvenlote FROM alm_lote WHERE cmpn_compania = :compania
          AND numelote IN (SELECT lote_numelote FROM alm_detalote WHERE dtmv_dtmv_id IN (SELECT dtmv_id FROM alm_detamovi
              WHERE (ensa_compania, ensa_oficina, ensa_tipodocu, ensa_numero) IN
                    (SELECT ofcn_compania, ofcn_oficina, tpdc_tipodocu, numero FROM alm_entrasali WHERE ${docFilter})))`, binds, opts);
    for (const row of r.rows) expiry.set(`${row.NUMELOTE}|${row.ALCANCE}`, toDay(row.FVENLOTE));
  }
  const clientIds = [...new Set(heads.map((h) => h.CLTE_IDCLIENTE).filter((v) => v !== null && v !== undefined))];
  const rucById = new Map();
  for (let i = 0; i < clientIds.length; i += 500) {
    const chunk = clientIds.slice(i, i + 500);
    const r = await connection.execute(
      `SELECT idcliente, ceduruc FROM cli_cliente WHERE idcliente IN (${chunk.map((_, j) => `:c${j}`).join(",")})`,
      Object.fromEntries(chunk.map((v, j) => [`c${j}`, v])), opts);
    for (const row of r.rows) if (!rucById.has(String(row.IDCLIENTE))) rucById.set(String(row.IDCLIENTE), row.CEDURUC);
  }
  const lotsByLine = new Map();
  for (const l of lots) {
    const list = lotsByLine.get(Number(l.DTMV_DTMV_ID)) || [];
    list.push({ lot: l.LOTE_NUMELOTE, quantity: Number(l.CANTPARC), expires_at: expiry.get(`${l.LOTE_NUMELOTE}|${l.LOTE_ALCANCE}`) || null });
    lotsByLine.set(Number(l.DTMV_DTMV_ID), list);
  }
  const linesByDoc = new Map();
  for (const d of detail) {
    const key = `${d.ENSA_OFICINA}|${d.ENSA_TIPODOCU}|${d.ENSA_NUMERO}`;
    const list = linesByDoc.get(key) || [];
    list.push({ dtmv_id: Number(d.DTMV_ID), product_code: d.ARTL_ARTICULO, product_name: d.NOMBRE || null, quantity: Number(d.CANTIDAD), unit: d.UMED_UNIDMEDI,
      warehouse: d.SECC_CODIBODE, direction: d.ENTRSALI, lots: lotsByLine.get(Number(d.DTMV_ID)) || [] });
    linesByDoc.set(key, list);
  }
  const dispatches = heads.map((h) => ({
    company: h.OFCN_COMPANIA, office: h.OFCN_OFICINA, doc_type: h.TPDC_TIPODOCU, number: String(h.NUMERO),
    date: h.FECHA instanceof Date ? h.FECHA.toISOString() : h.FECHA, status: h.EGEN_ESTADO, transaction_code: h.INCN_CODITRAN,
    client_silver_id: h.CLTE_IDCLIENTE === null ? null : String(h.CLTE_IDCLIENTE),
    client_ruc: h.CLTE_IDCLIENTE === null ? null : rucById.get(String(h.CLTE_IDCLIENTE)) || null,
    invoice_number: h.VNTA_NUMERO ? `${h.VNTA_SERIE || ""}-${h.VNTA_NUMERO}` : null,
    observation: h.OBS || h.DESCRIPC || null, transformation_ref: h.CPRE_NUMERO || null,
    annulled_at: h.FECHANUL instanceof Date ? h.FECHANUL.toISOString() : null,
    lines: linesByDoc.get(`${h.OFCN_OFICINA}|${h.TPDC_TIPODOCU}|${h.NUMERO}`) || [],
  }));
  return { dispatches, unit_ratios: await readUnitRatios(connection, compania), ms: Date.now() - started };
}

// Equivalencia kit -> unidades sueltas (<kit>-FAM, -FAM1, -FAM2) aprendida de las transformaciones del ultimo ano:
// la salida SA del kit y la entrada EN de las sueltas comparten CPRE_NUMERO. No todas las sueltas son determinaciones
// (WDF Fluorocell: 1 suelta = 1 frasco), por eso no se supone ninguna equivalencia.
async function readUnitRatios(connection, compania) {
  try {
    const r = await connection.execute(
      `SELECT e.cpre_numero, e.tpdc_tipodocu, d.artl_articulo, d.cantidad
         FROM alm_entrasali e, alm_detamovi d
        WHERE d.ensa_compania = e.ofcn_compania AND d.ensa_oficina = e.ofcn_oficina
          AND d.ensa_tipodocu = e.tpdc_tipodocu AND d.ensa_numero = e.numero
          AND e.ofcn_compania = :compania AND e.cpre_numero IS NOT NULL AND e.egen_estado = 'VG'
          AND e.tpdc_tipodocu IN ('SA', 'EN') AND e.fecha >= ADD_MONTHS(SYSDATE, -12)`,
      { compania }, { outFormat: oracledb.OUT_FORMAT_OBJECT, fetchArraySize: 2000 });
    const byRef = new Map();
    for (const row of r.rows) {
      const ref = byRef.get(row.CPRE_NUMERO) || { kits: new Map(), loose: new Map() };
      const target = row.TPDC_TIPODOCU === "SA" ? ref.kits : ref.loose;
      target.set(row.ARTL_ARTICULO, (target.get(row.ARTL_ARTICULO) || 0) + Number(row.CANTIDAD || 0));
      byRef.set(row.CPRE_NUMERO, ref);
    }
    const acc = new Map(); // codigo suelto -> { kit, loose, kits, refs }
    for (const { kits, loose } of byRef.values()) {
      for (const [code, qty] of loose) {
        const kit = code.replace(/-FAM\d*$/i, "");
        if (kit === code || !kits.get(kit)) continue;
        const a = acc.get(code) || { kit, loose: 0, kits: 0, refs: 0 };
        a.loose += qty; a.kits += kits.get(kit); a.refs += 1;
        acc.set(code, a);
      }
    }
    const totalByKit = new Map();
    for (const a of acc.values()) totalByKit.set(a.kit, (totalByKit.get(a.kit) || 0) + a.loose / a.kits);
    return [...acc.entries()].map(([code, a]) => ({
      product_code: code, kit_code: a.kit, loose_per_kit: Math.round((a.loose / a.kits) * 1000) / 1000,
      kit_loose_total: Math.round(totalByKit.get(a.kit) * 1000) / 1000, transformations: a.refs,
    }));
  } catch (error) {
    log("warn", `sin equivalencias kit/unidad: ${error.message.split("\n")[0]}`);
    return [];
  }
}

async function readSnapshot() {
  const sql = fs.readFileSync(path.join(__dirname, "query.sql"), "utf8").replace(/;\s*$/, "");
  // Solo se enlazan los parametros que la consulta usa (si se reemplaza por la del reporte puede no tenerlos).
  const binds = {};
  if (/:compania\b/i.test(sql)) binds.compania = env("SILVER_COMPANIA");
  if (/:oficina\b/i.test(sql)) binds.oficina = env("SILVER_OFICINA", false) || null;

  // Silver corre en un Oracle anterior a 12.1 (192.168.0.14, servicio famp): el modo thin no lo soporta (NJS-138),
  // asi que se usa el modo thick con el Instant Client 19c que viene en la carpeta instantclient\ del paquete.
  // Nunca se cae al modo thin en silencio: si no hay cliente, se dice exactamente donde se busco.
  const candidates = [process.env.ORACLE_CLIENT_DIR, path.join(__dirname, "instantclient")].filter(Boolean);
  const clientDir = candidates.find((dir) => fs.existsSync(path.join(dir, "oci.dll")));
  if (!clientDir) {
    throw new Error(`No se encontro el cliente de Oracle (oci.dll) en: ${candidates.join(" | ")}. `
      + "Copia la carpeta instantclient del paquete junto a agent.js o deja vacio el campo 'Cliente Oracle'.");
  }
  // Windows busca las dependencias de oci.dll (Visual C++, UCRT) en el PATH, no en la carpeta de oci.dll:
  // se antepone la carpeta del cliente para que use las DLL que vienen en el paquete (error 126 si no).
  if (!String(process.env.PATH || "").toLowerCase().startsWith(clientDir.toLowerCase())) {
    process.env.PATH = `${clientDir};${process.env.PATH || ""}`;
  }
  if (oracledb.thin) oracledb.initOracleClient({ libDir: clientDir });
  log("info", `Cliente Oracle (thick): ${clientDir}`);
  const connection = await oracledb.getConnection({
    user: env("SILVER_DB_USER"),
    password: env("SILVER_DB_PASSWORD"),
    connectString: env("SILVER_DB_CONNECT"),
  });
  try {
    // Se identifica en la auditoria de Oracle (V$SESSION.MODULE) como el agente, no como la persona de TICS.
    connection.module = "SPI_INVENTORY_SYNC";
    connection.action = "snapshot";
    connection.clientId = env("AGENT_NAME", false) || os.hostname();
    // Aunque el usuario de TICS pueda escribir, dentro de esta transaccion cualquier escritura falla.
    await connection.execute("SET TRANSACTION READ ONLY");
    // Nunca queda colgado: si Oracle no responde en el limite (15 min por defecto), se corta con error.
    connection.callTimeout = Number(env("SILVER_QUERY_TIMEOUT_MS", false)) || 15 * 60 * 1000;
    if (DESCRIBE) {
      const result = await describe(connection, binds.compania || env("SILVER_COMPANIA"));
      fs.mkdirSync(LOG_DIR, { recursive: true });
      const file = path.join(LOG_DIR, "diagnostico-silver.json");
      fs.writeFileSync(file, JSON.stringify(result, null, 2));
      log("info", `diagnostico guardado en ${file}`);
      return null;
    }
    const queryStarted = Date.now();
    const result = await connection.execute(sql, binds, { outFormat: oracledb.OUT_FORMAT_OBJECT, fetchArraySize: 1000 });
    lastQueryMs = Date.now() - queryStarted;
    if (!(result.rows || []).length) {
      log("warn", "la consulta no devolvio filas: diagnostico", { compania: binds.compania, diagnostico: await diagnose(connection, binds.compania) });
      return [];
    }
    const rows = result.rows.map((raw) => {
      const row = {};
      for (const col of COLUMNS) row[col] = raw[col.toUpperCase()] ?? null;
      row.manufactured_at = toDay(row.manufactured_at);
      row.expires_at = toDay(row.expires_at);
      row.lot_stock = row.lot_stock === null ? 0 : Number(row.lot_stock);
      row.product_stock = row.product_stock === null ? null : Number(row.product_stock);
      row._lotKey = `${raw.LOT_COMPANY ?? ""}|${raw.LOT ?? ""}|${raw.LOT_SCOPE ?? ""}`;
      return row;
    });
    await enrich(connection, rows, binds.compania || env("SILVER_COMPANIA"));
    for (const row of rows) delete row._lotKey;
    // Los egresos nunca frenan el inventario: si fallan, se registra y el inventario se envia igual.
    try {
      lastDispatches = await readDispatches(connection, binds.compania || env("SILVER_COMPANIA"));
    } catch (error) {
      lastDispatches = { error: error.message.split("\n")[0] };
    }
    return rows;
  } finally {
    await connection.rollback().catch(() => {});
    await connection.close().catch(() => {});
  }
}

async function send(rows) {
  return postSigned(env("SPI_SNAPSHOT_URL"), {
    extracted_at: new Date().toISOString(),
    agent: env("AGENT_NAME", false) || os.hostname(),
    dry_run: DRY_RUN,
    rows,
  });
}

// Misma firma y misma URL base que el inventario: .../product-inventory/snapshot -> .../consumables/erp-dispatches
function dispatchesUrl() {
  return env("SPI_DISPATCHES_URL", false) || env("SPI_SNAPSHOT_URL").replace(/\/product-inventory\/snapshot\/?$/, "/consumables/erp-dispatches");
}

async function postSigned(url, body) {
  const payload = JSON.stringify(body);
  const secret = env("ERP_BRIDGE_HMAC");
  const delays = [0, 5000, 15000];
  let lastError;
  for (const delay of delays) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const t = Math.floor(Date.now() / 1000);
    const signature = crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-erp-signature": `t=${t},v1=${signature}` },
        body: payload,
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) return data;
      // 4xx: la foto o la firma estan mal; reintentar no lo arregla.
      if (response.status < 500) throw Object.assign(new Error(`SPI respondio ${response.status}: ${data.message || ""}`), { fatal: true, data });
      lastError = new Error(`SPI respondio ${response.status}`);
    } catch (error) {
      if (error.fatal) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

// Control interno sin CSV: la suma de los lotes de cada producto deberia dar su existencia total.
function lotCheck(rows) {
  const byProduct = new Map();
  for (const r of rows) {
    const p = byProduct.get(r.product_code) || { total: 0, lots: 0, withLot: false };
    p.total = r.product_stock; p.lots += r.lot_stock; p.withLot ||= Boolean(r.lot);
    byProduct.set(r.product_code, p);
  }
  const withLot = [...byProduct.entries()].filter(([, p]) => p.withLot);
  const off = withLot.filter(([, p]) => Math.abs(p.total - p.lots) > 0.001);
  return { productos_con_lote: withLot.length, cuadran: withLot.length - off.length, no_cuadran: off.length,
    ejemplos_no_cuadran: off.slice(0, 5).map(([code, p]) => ({ code, total: p.total, suma_lotes: p.lots })) };
}

async function main() {
  const started = Date.now();
  const rows = await readSnapshot();
  if (DESCRIBE) return;
  if (!rows.length) throw new Error("La consulta no devolvio filas; no se envia una foto vacia (ver diagnostico arriba)");
  if (PRINT_ONLY) {
    const products = new Set(rows.map((r) => r.product_code)).size;
    log("info", "consulta ok (no se envio)", { rows: rows.length, products, query_ms: lastQueryMs, control_lotes: lotCheck(rows), sample: rows.slice(0, 3) });
    await sendDispatches();
    return;
  }
  const result = await send(rows);
  log(result.result === "rejected" ? "warn" : "info", `sincronizacion: ${result.result}`, {
    rows: rows.length, ms: Date.now() - started, query_ms: lastQueryMs, control_lotes: lotCheck(rows), ...(DRY_RUN ? { diff: result.diff, lots: result.lots } : { import_id: result.import_id, warnings: result.warnings }),
  });
  if (DRY_RUN) console.log(JSON.stringify(result, null, 2));
  await sendDispatches();
}

async function sendDispatches() {
  if (!lastDispatches) return;
  if (lastDispatches.error && (PRINT_ONLY || DRY_RUN)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.writeFileSync(path.join(LOG_DIR, "prueba-egresos-silver.json"), JSON.stringify({ leido_en: new Date().toISOString(), error: lastDispatches.error }, null, 2));
  }
  if (lastDispatches.error) { log("warn", `egresos: la consulta fallo (${lastDispatches.error}); el inventario se envio igual`); return; }
  const { dispatches, unit_ratios: unitRatios = [], ms } = lastDispatches;
  if (PRINT_ONLY || DRY_RUN) {
    // Prueba: resumen legible en logs\prueba-egresos-silver.json (no se envia nada a SPI).
    const porTipo = {};
    for (const d of dispatches) porTipo[d.transaction_code] = (porTipo[d.transaction_code] || 0) + 1;
    const resumen = {
      leido_en: new Date().toISOString(), consulta_ms: ms, egresos: dispatches.length, por_tipo: porTipo,
      equivalencias_kit_unidad: unitRatios.length, equivalencias: unitRatios,
      anulados: dispatches.filter((d) => d.status === "AN").length,
      sin_ruc: dispatches.filter((d) => d.transaction_code !== "002" && !d.client_ruc).length,
      sin_lineas: dispatches.filter((d) => !d.lines.length).length,
      egresos_detalle: dispatches,
    };
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.writeFileSync(path.join(LOG_DIR, "prueba-egresos-silver.json"), JSON.stringify(resumen, null, 2));
    log("info", "egresos leidos (no se enviaron)", { egresos: dispatches.length, query_ms: ms, por_tipo: porTipo });
    return;
  }
  try {
    const result = await postSigned(dispatchesUrl(), { agent: env("AGENT_NAME", false) || os.hostname(), dispatches, unit_ratios: unitRatios });
    log("info", "egresos sincronizados", { egresos: dispatches.length, query_ms: ms, guardados: result.stored, cotejo: result.match });
  } catch (error) {
    // SPI sin la ruta todavia (404) u otro error: no afecta al inventario.
    log("warn", `egresos: ${error.message}`);
  }
}

main().catch((error) => {
  log("error", error.message, error.data ? { data: error.data } : {});
  process.exitCode = 1;
});
