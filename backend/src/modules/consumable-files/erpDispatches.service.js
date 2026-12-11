// Egresos (salidas SA) de Oracle Silver enviados por el agente (ADR-005, docs/integraciones/silver).
// Fase 1: se guardan y se cotejan con los pedidos abiertos; el resultado se muestra en la bandeja, sin vincular.
const db = require("../../config/db");

// Corte (decision 2026-12-10): solo egresos desde el 2026-12-08, sin historico anterior.
const CUTOFF = () => String(process.env.SILVER_DISPATCH_CUTOFF || "2026-12-08");
// Tipos de salida (INCN_CODITRAN) que van a clientes, y la transformacion (apertura de kit).
const TRANSACTION_LABELS = {
  "046": "Consumibles a cliente",
  "005": "Entrega / excedente de contrato",
  "010": "Venta diferida (con factura)",
  "047": "Consignacion",
  "031": "Devolucion / traslado de reactivos",
  "002": "Transformacion (apertura de kit)",
};
const CLIENT_TYPES = new Set(["046", "005", "010", "047", "031"]);
const OPEN_ORDER = new Set(["approved", "partially_dispatched"]);
const FINAL = new Set(["linked", "ignored"]);
const VIEW_ROLES = new Set(["backoffice_comercial", "jefe_operaciones", "operaciones", "gerencia", "gerencia_general", "admin", "administrador"]);

const badRequest = (message) => Object.assign(new Error(message), { status: 400, code: "ERP_DISPATCH_INVALID" });
const text = (v) => (v === null || v === undefined ? null : String(v).trim() || null);
const num = (v) => Math.round(Number(v || 0) * 1000) / 1000;
const squash = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const day = (v) => (v ? String(v).slice(0, 10) : null);
// Pedidos aprobados hasta N dias despues del egreso: candidatos solo a mano (Silver se adelanto a la aprobacion en SPI).
const LATE_DAYS = Number(process.env.SILVER_LATE_APPROVAL_DAYS || 3);
const orderLabel = (orders) => orders.map((o) => `#${o.number ?? o.id}`).join(", ");

function normalizeDispatch(raw) {
  const company = text(raw.company);
  const office = text(raw.office);
  const docType = text(raw.doc_type);
  const number = text(raw.number);
  const date = raw.date ? new Date(raw.date) : null;
  if (!company || !office || !docType || !number || !date || Number.isNaN(date.getTime())) {
    throw badRequest("Egreso sin compania, oficina, tipo, numero o fecha");
  }
  const lines = [];
  for (const line of Array.isArray(raw.lines) ? raw.lines : []) {
    const code = text(line.product_code);
    const dtmv = Number(line.dtmv_id);
    if (!code || !Number.isFinite(dtmv)) throw badRequest(`Linea invalida en el egreso ${docType} ${number}`);
    // Solo las salidas cuentan (la transformacion trae la entrada del codigo convertido en otro documento EN).
    if (line.direction && line.direction !== "S") continue;
    const lots = Array.isArray(line.lots) && line.lots.length ? line.lots : [{ lot: null, quantity: line.quantity, expires_at: null }];
    for (const lot of lots) {
      lines.push({ dtmv_id: dtmv, product_code: code, product_name: text(line.product_name), quantity: num(lot.quantity), unit: text(line.unit),
        warehouse: text(line.warehouse), lot: text(lot.lot), expires_at: day(lot.expires_at) });
    }
  }
  return {
    source_key: `${company}|${office}|${docType}|${number}`,
    company, office, doc_type: docType, doc_number: number, doc_date: date.toISOString(),
    status: text(raw.status) || "VG",
    transaction_code: text(raw.transaction_code),
    client_silver_id: text(raw.client_silver_id),
    client_ruc: text(raw.client_ruc),
    invoice_number: text(raw.invoice_number),
    observation: text(raw.observation),
    transformation_ref: text(raw.transformation_ref),
    annulled_at: raw.annulled_at ? new Date(raw.annulled_at).toISOString() : null,
    lines,
  };
}

// Codigo de Silver -> producto del catalogo y unidades base (codigo revisado en presentaciones, o supplier_code).
async function resolveCodes(client, codes) {
  if (!codes.length) return new Map();
  const { rows } = await client.query(
    `SELECT p.product_code AS code, c.id AS catalog_id, COALESCE(c.product_root_id, c.id) AS root_id,
            p.base_units_per_erp_unit::float AS factor
       FROM public.product_inventory_presentations p
       JOIN public.catalog_consumables c ON c.id = p.catalog_consumable_id
      WHERE p.product_code = ANY($1::text[])
     UNION ALL
     SELECT c.supplier_code, c.id, COALESCE(c.product_root_id, c.id), GREATEST(COALESCE(c.units_per_kit, 1), 1)::float
       FROM public.catalog_consumables c
      WHERE c.supplier_code = ANY($1::text[])
        AND (c.valid_to IS NULL OR c.valid_to > CURRENT_DATE)
        AND NOT EXISTS (SELECT 1 FROM public.product_inventory_presentations p WHERE p.product_code = c.supplier_code)
      ORDER BY 1, 2 DESC`,
    [codes],
  );
  const map = new Map();
  for (const row of rows) if (!map.has(row.code)) map.set(row.code, row);
  // Unidad suelta de un kit abierto en Silver (<kit>-FAM, -FAM1, -FAM2). Su valor NO es fijo: en COLESTEROL es una
  // determinacion (2600 por kit) y en WDF Fluorocell un frasco (2 por kit de 3400 det). Se usa la equivalencia que el
  // agente aprende de las transformaciones (erp_unit_ratios): 1 suelta = unidades del kit / sueltas por kit.
  // Sin equivalencia el codigo queda sin resolver (por revisar), nunca se supone.
  const loose = codes.filter((c) => !map.has(c) && UNIT_SUFFIX.test(c));
  if (loose.length) {
    const { rows: ratios } = await client.query(
      "SELECT product_code, kit_code, kit_loose_total::float AS total FROM public.erp_unit_ratios WHERE product_code = ANY($1::text[]) AND kit_loose_total > 0",
      [loose],
    );
    const kits = await resolveCodes(client, [...new Set(ratios.map((r) => r.kit_code))].filter((k) => !UNIT_SUFFIX.test(k)));
    for (const r of ratios) {
      const k = kits.get(r.kit_code);
      if (k) map.set(r.product_code, { code: r.product_code, catalog_id: k.catalog_id, root_id: k.root_id, factor: Number(k.factor) / r.total });
    }
  }
  return map;
}
const UNIT_SUFFIX = /-FAM\d*$/i;

async function saveUnitRatios(client, ratios) {
  for (const r of Array.isArray(ratios) ? ratios : []) {
    const code = text(r.product_code);
    const kit = text(r.kit_code);
    const per = Number(r.loose_per_kit);
    const total = Number(r.kit_loose_total);
    if (!code || !kit || !(per > 0) || !(total > 0)) continue;
    await client.query(
      `INSERT INTO public.erp_unit_ratios (product_code, kit_code, loose_per_kit, kit_loose_total, transformations, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (product_code) DO UPDATE SET kit_code = EXCLUDED.kit_code, loose_per_kit = EXCLUDED.loose_per_kit,
              kit_loose_total = EXCLUDED.kit_loose_total, transformations = EXCLUDED.transformations, updated_at = now()`,
      [code, kit, per, total, Number(r.transformations) || 0],
    );
  }
}

async function syncErpDispatches({ dispatches, unitRatios = [], agent = null }) {
  if (!Array.isArray(dispatches)) throw badRequest("dispatches debe ser una lista");
  const cutoff = new Date(`${CUTOFF()}T00:00:00-05:00`);
  const docs = dispatches.map(normalizeDispatch).filter((d) => new Date(d.doc_date) >= cutoff);
  const client = await db.getClient();
  const result = { received: dispatches.length, stored: 0, skipped_before_cutoff: dispatches.length - docs.length };
  try {
    await client.query("BEGIN");
    await saveUnitRatios(client, unitRatios);
    const codes = await resolveCodes(client, [...new Set(docs.flatMap((d) => d.lines.map((l) => l.product_code)))]);
    for (const doc of docs) {
      const { rows: [saved] } = await client.query(
        `INSERT INTO public.erp_dispatch_docs (source_key, company, office, doc_type, doc_number, doc_date, status, transaction_code,
                client_silver_id, client_ruc, invoice_number, observation, transformation_ref, annulled_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (source_key) DO UPDATE SET doc_date = EXCLUDED.doc_date, status = EXCLUDED.status,
                transaction_code = EXCLUDED.transaction_code, client_silver_id = EXCLUDED.client_silver_id,
                client_ruc = EXCLUDED.client_ruc, invoice_number = EXCLUDED.invoice_number, observation = EXCLUDED.observation,
                transformation_ref = EXCLUDED.transformation_ref,
                annulled_at = COALESCE(public.erp_dispatch_docs.annulled_at, EXCLUDED.annulled_at,
                                       CASE WHEN EXCLUDED.status = 'AN' THEN now() END),
                last_seen_at = now()
         RETURNING id`,
        [doc.source_key, doc.company, doc.office, doc.doc_type, doc.doc_number, doc.doc_date, doc.status, doc.transaction_code,
          doc.client_silver_id, doc.client_ruc, doc.invoice_number, doc.observation, doc.transformation_ref, doc.annulled_at],
      );
      // El detalle de un egreso de Silver no cambia: se reemplaza completo en cada envio.
      await client.query("DELETE FROM public.erp_dispatch_doc_lines WHERE doc_id = $1", [saved.id]);
      for (const line of doc.lines) {
        const c = codes.get(line.product_code);
        await client.query(
          `INSERT INTO public.erp_dispatch_doc_lines (doc_id, dtmv_id, product_code, quantity, unit, warehouse, lot, expires_at,
                  catalog_consumable_id, base_units, product_name)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [saved.id, line.dtmv_id, line.product_code, line.quantity, line.unit, line.warehouse, line.lot, line.expires_at,
            c ? c.catalog_id : null, c ? num(line.quantity * c.factor) : null, line.product_name || null],
        );
      }
      result.stored += 1;
    }
    await client.query(
      `INSERT INTO public.erp_dispatch_sync_state (id, synced_at, agent, received, result) VALUES (1, now(), $1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET synced_at = now(), agent = EXCLUDED.agent, received = EXCLUDED.received, result = EXCLUDED.result`,
      [agent, dispatches.length, JSON.stringify(result)],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  result.annulled = await handleAnnulledLinked();
  result.match = await rematchOpenDocs();
  return result;
}

// ---------- Cotejo ----------

function aggregateDocLines(lines) {
  const byRoot = new Map();
  const unresolved = new Set();
  for (const line of lines) {
    if (!line.root_id) { unresolved.add(line.product_code); continue; }
    const acc = byRoot.get(Number(line.root_id)) || { root_id: Number(line.root_id), codes: new Set(), units: 0 };
    acc.codes.add(line.product_code);
    if (line.product_name && !acc.name) acc.name = line.product_name;
    acc.units = num(acc.units + Number(line.base_units || 0));
    byRoot.set(acc.root_id, acc);
  }
  return { products: [...byRoot.values()], unresolved: [...unresolved] };
}

// Coteja un egreso contra los pedidos abiertos de los expedientes del mismo RUC. Pura (para pruebas).
// files: [{ id, name, process_code, orders: [{ id, number, approved_at, lines: [{ root_id, remaining, name }] }] }]
function evaluateMatch(doc, docLines, files) {
  const reasons = [];
  if (doc.status === "AN") return { status: "annulled", reasons: ["Anulado en Silver"] };
  if (doc.transaction_code === "002") return { status: "transformation", reasons: ["Apertura de kit (se usara en la fase 3)"] };
  if (!CLIENT_TYPES.has(doc.transaction_code)) return { status: "excluded", reasons: ["Tipo de salida que no va a clientes"] };
  if (!doc.client_ruc) return { status: "no_match", reasons: ["El egreso no tiene cliente en Silver"] };
  if (!files.length) return { status: "no_match", reasons: ["El RUC no tiene expediente de consumibles en SPI"] };

  const agg = aggregateDocLines(docLines);
  const { unresolved } = agg;
  // Un producto que no esta en ningun expediente del cliente (p. ej. gasometria sin expediente en SPI)
  // no impide vincular el resto: queda fuera, con aviso, y el vinculo es siempre a mano.
  const known = new Set(files.flatMap((f) => f.roots || []));
  const outside = known.size ? agg.products.filter((p) => !known.has(p.root_id)) : [];
  const products = agg.products.filter((p) => !outside.includes(p));
  const outsideNote = outside.length
    ? [`${outside.map((p) => `${[...p.codes].join("/")}${p.name ? ` (${p.name})` : ""}`).join(", ")} no esta en ningun expediente del cliente ni en pedidos pendientes: se vincula sin ${outside.length > 1 ? "esos productos" : "ese producto"}`]
    : [];
  if (!products.length && !unresolved.length) return { status: "pending_review", reasons: ["Ningun producto del egreso esta en los expedientes del cliente"] };
  const obs = squash(doc.observation);
  const evaluations = [];
  const tooLate = [];
  const docTime = new Date(doc.doc_date).getTime();
  for (const file of files) {
    const processHit = Boolean(file.process_code) && squash(file.process_code).length >= 6 && obs.includes(squash(file.process_code));
    for (const order of file.orders) {
      if (!OPEN_ORDER.has(order.status)) continue;
      const lateMs = order.approved_at ? new Date(order.approved_at).getTime() - docTime : 0;
      if (lateMs > LATE_DAYS * 86400000) { tooLate.push(order); continue; }
      const missing = [];
      const over = [];
      let found = 0;
      for (const p of products) {
        const remaining = order.lines.filter((l) => Number(l.root_id) === p.root_id).reduce((s, l) => s + Number(l.remaining || 0), 0);
        const inOrder = order.lines.some((l) => Number(l.root_id) === p.root_id);
        if (!inOrder) { missing.push([...p.codes].join("/")); continue; }
        found += 1;
        if (p.units > remaining + 0.001) over.push(`${[...p.codes].join("/")}: salen ${p.units}, pendiente ${num(remaining)}`);
      }
      evaluations.push({ file, order, processHit, found, missing, over, late: lateMs > 0, complete: !missing.length && !over.length && !unresolved.length });
    }
  }
  if (!evaluations.length) {
    return { status: "pending_review", reasons: [tooLate.length
      ? `Los pedidos ${orderLabel(tooLate)} se aprobaron mas de ${LATE_DAYS} dias despues del egreso: no se cotejan`
      : "El cliente no tiene pedidos aprobados pendientes de egreso"] };
  }
  const lateNote = (list) => {
    const late = list.filter((e) => e.late).map((e) => e.order);
    return late.length ? [`${late.length > 1 ? "Los pedidos" : "El pedido"} ${orderLabel(late)} se ${late.length > 1 ? "aprobaron" : "aprobo"} despues del egreso: confirmalo a mano`] : [];
  };

  const candidates = evaluations.map((e) => ({
    file_id: e.file.id, file_name: e.file.name, order_id: e.order.id, order_number: e.order.number ?? null, complete: e.complete,
    process_hit: e.processHit, approved_after: e.late,
    issues: [...e.missing.map((c) => `${c} no esta en el pedido`), ...e.over.map((o) => `Excedente: ${o}`),
      ...(e.late ? ["Aprobado despues del egreso"] : []), ...outsideNote],
  }));
  let complete = evaluations.filter((e) => e.complete);
  if (complete.length > 1 && complete.some((e) => e.processHit)) complete = complete.filter((e) => e.processHit);
  const pick = (e, status, extra = []) => ({
    status,
    candidates,
    file_id: e.file.id,
    order_id: e.order.id,
    reasons: [
      "Mismo cliente (RUC)",
      ...(e.processHit ? [`Proceso ${e.file.process_code} en la observacion`] : []),
      `${e.found} de ${products.length + unresolved.length} producto(s) en el pedido #${e.order.number ?? e.order.id}`,
      ...outsideNote,
      ...extra,
    ],
  });
  // Solo se vincula solo un pedido aprobado antes del egreso.
  if (complete.length === 1) return pick(complete[0], complete[0].late || outside.length ? "pending_review" : "auto_ready", lateNote(complete));
  if (complete.length > 1) {
    return { status: "pending_review", candidates, reasons: [`Varios pedidos posibles: ${orderLabel(complete.map((e) => e.order))}`, ...lateNote(complete)] };
  }

  // Ningun pedido solo cubre el egreso: se propone repartirlo entre pedidos del mismo expediente (solo a mano).
  const split = unresolved.length ? null : planSplit(products, evaluations);
  if (split) {
    const used = split.order_ids.map((id) => evaluations.find((e) => e.order.id === id));
    return {
      status: "pending_review",
      candidates: [...candidates, { split: true, complete: true, file_id: split.file_id, file_name: split.file_name,
        order_ids: split.order_ids, order_numbers: used.map((e) => e.order.number ?? e.order.id) }],
      file_id: split.file_id,
      reasons: ["Mismo cliente (RUC)", `Ningun pedido solo cubre el egreso: se reparte entre ${orderLabel(used.map((e) => e.order))}`, ...outsideNote, ...lateNote(used)],
    };
  }

  const best = [...evaluations].sort((a, b) => (b.processHit - a.processHit) || (b.found - a.found))[0];
  return pick(best, "pending_review", [
    ...unresolved.map((c) => `Codigo ${c} sin enlace al catalogo`),
    ...best.missing.map((c) => `${c} no esta en el pedido`),
    ...best.over.map((o) => `Excedente: ${o}`),
    ...lateNote([best]),
  ]);
}

// Reparte el egreso entre los pedidos de un mismo expediente, del mas antiguo al mas nuevo. null si no cubre todo o basta uno.
function planSplit(products, evaluations) {
  const byFile = new Map();
  for (const e of evaluations) byFile.set(e.file.id, [...(byFile.get(e.file.id) || []), e]);
  for (const list of byFile.values()) {
    const sorted = [...list].sort((a, b) => new Date(a.order.approved_at || 0) - new Date(b.order.approved_at || 0) || a.order.id - b.order.id);
    const used = new Set();
    let covered = true;
    for (const p of products) {
      let units = p.units;
      for (const e of sorted) {
        if (units <= 0.0005) break;
        const remaining = e.order.lines.filter((l) => Number(l.root_id) === p.root_id).reduce((s, l) => s + Number(l.remaining || 0), 0);
        const take = Math.min(units, remaining);
        if (take <= 0.0005) continue;
        units = num(units - take);
        used.add(e.order.id);
      }
      if (units > 0.0005) { covered = false; break; }
    }
    if (covered && used.size > 1) {
      return { file_id: sorted[0].file.id, file_name: sorted[0].file.name, order_ids: sorted.map((e) => e.order.id).filter((id) => used.has(id)) };
    }
  }
  return null;
}

async function loadFilesByRuc(ruc, cache) {
  if (cache.has(ruc)) return cache.get(ruc);
  const { getFileDetail } = require("./consumableFiles.service");
  const { rows } = await db.query(
    `SELECT f.id FROM public.consumable_files f
       JOIN public.client_requests cr ON cr.id = f.client_id
      WHERE regexp_replace(COALESCE(cr.ruc_cedula, ''), '\\D', '', 'g') = regexp_replace($1, '\\D', '', 'g')`,
    [ruc],
  );
  const files = [];
  for (const { id } of rows) {
    const detail = await getFileDetail(id);
    const lineInfo = new Map(detail.sections.flatMap((s) => s.lines).map((l) => [Number(l.id), l]));
    const catalogIds = [...new Set([...lineInfo.values()].map((l) => Number(l.catalog_consumable_id)).filter(Boolean))];
    const { rows: roots } = catalogIds.length
      ? await db.query("SELECT id, COALESCE(product_root_id, id) AS root_id FROM public.catalog_consumables WHERE id = ANY($1::int[])", [catalogIds])
      : { rows: [] };
    const rootOf = new Map(roots.map((r) => [Number(r.id), Number(r.root_id)]));
    files.push({
      id: detail.file.id,
      name: detail.file.process_name,
      process_code: detail.file.process_code,
      roots: [...new Set(roots.map((r) => Number(r.root_id)))],
      orders: detail.orders.map((o) => ({
        id: o.id, number: o.order_number, status: o.status, approved_at: o.approved_at,
        lines: (o.lines || []).map((l) => {
          const fl = lineInfo.get(Number(l.consumable_file_line_id)) || {};
          return { root_id: rootOf.get(Number(fl.catalog_consumable_id)) || null, remaining: Number(l.remaining_dispatch_units || 0) };
        }),
      })),
    });
  }
  cache.set(ruc, files);
  return files;
}

async function rematchOpenDocs() {
  const { rows: docs } = await db.query(
    `SELECT * FROM public.erp_dispatch_docs WHERE match_status <> ALL($1::text[]) ORDER BY doc_date`,
    [[...FINAL]],
  );
  if (!docs.length) return {};
  const { rows: lines } = await db.query(
    `SELECT l.*, COALESCE(c.product_root_id, c.id) AS root_id
       FROM public.erp_dispatch_doc_lines l LEFT JOIN public.catalog_consumables c ON c.id = l.catalog_consumable_id
      WHERE l.doc_id = ANY($1::bigint[])`,
    [docs.map((d) => d.id)],
  );
  // Egresos ya digitados a mano en SPI con el mismo numero: quedan como registrados.
  const { rows: manual } = await db.query(
    `SELECT dispatch_batch_id, egreso_number FROM public.consumable_dispatch_shipments WHERE egreso_number IS NOT NULL`,
  );
  const manualByNumber = new Map(manual.map((m) => [String(m.egreso_number).replace(/\D/g, ""), m.dispatch_batch_id]));
  const cache = new Map();
  const counts = {};
  for (const doc of docs) {
    // Anulado ya tratado (se desvinculo o quedo en alerta): conserva su explicacion.
    if (doc.status === "AN" && doc.annul_handled_at) { counts.annulled = (counts.annulled || 0) + 1; continue; }
    const docLines = lines.filter((l) => Number(l.doc_id) === Number(doc.id));
    let outcome;
    const manualBatch = manualByNumber.get(String(doc.doc_number).replace(/\D/g, ""));
    if (manualBatch && doc.status !== "AN") {
      outcome = { status: "registered_manual", reasons: ["Ya registrado a mano en SPI con el mismo numero"], batch: manualBatch };
    } else {
      const files = doc.client_ruc ? await loadFilesByRuc(doc.client_ruc, cache) : [];
      outcome = evaluateMatch(doc, docLines, files);
    }
    if (outcome.status === "auto_ready" && doc.auto_blocked) {
      outcome = { ...outcome, status: "pending_review", reasons: [...outcome.reasons, "Desvinculado antes: se vincula a mano"] };
    }
    await db.query(
      `UPDATE public.erp_dispatch_docs SET match_status = $2, match_reasons = $3, match_file_id = $4, match_order_id = $5,
              dispatch_batch_id = COALESCE($6, dispatch_batch_id), match_candidates = $7, matched_at = now() WHERE id = $1`,
      [doc.id, outcome.status, JSON.stringify(outcome.reasons || []), outcome.file_id || null, outcome.order_id || null, outcome.batch || null,
        JSON.stringify(outcome.candidates || [])],
    );
    // Vinculacion automatica (fase 2): solo lo que el cotejo da como seguro. SILVER_AUTO_LINK=false la apaga.
    if (outcome.status === "auto_ready" && String(process.env.SILVER_AUTO_LINK || "true").toLowerCase() !== "false") {
      try {
        await linkDoc({ docId: doc.id, orderId: outcome.order_id, user: SYSTEM_USER });
        outcome = { ...outcome, status: "linked" };
        cache.delete(doc.client_ruc); // el pendiente del pedido cambio
      } catch (error) {
        outcome = { ...outcome, status: "pending_review" };
        await db.query(
          "UPDATE public.erp_dispatch_docs SET match_status = 'pending_review', match_reasons = match_reasons || $2::jsonb WHERE id = $1",
          [doc.id, JSON.stringify([`No se pudo vincular solo: ${error.message}`])],
        );
      }
    }
    counts[outcome.status] = (counts[outcome.status] || 0) + 1;
  }
  return counts;
}

// ---------- Vincular / desvincular / ignorar ----------

const SYSTEM_USER = Object.freeze({ id: null, role: "backoffice_comercial", system: true, fullname: "Sincronizacion Silver" });
const EGRESO_ROLES = new Set(["backoffice_comercial", "admin", "administrador"]);
const rolesOf = (user) => [user?.role, ...(user?.roles || []), ...(user?.extra_roles || [])].filter(Boolean).map((r) => String(r).toLowerCase());
const conflict = (message, code) => Object.assign(new Error(message), { status: 409, code });
// Fecha del egreso en Ecuador (UTC-5) para dispatch_date.
const ecuadorDay = (value) => new Date(new Date(value).getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);

async function loadDocWithLines(docId) {
  const { rows: [doc] } = await db.query("SELECT * FROM public.erp_dispatch_docs WHERE id = $1", [docId]);
  if (!doc) throw Object.assign(new Error("Egreso de Silver no encontrado"), { status: 404, code: "ERP_DISPATCH_NOT_FOUND" });
  const { rows: lines } = await db.query(
    `SELECT l.*, COALESCE(c.product_root_id, c.id) AS root_id FROM public.erp_dispatch_doc_lines l
       LEFT JOIN public.catalog_consumables c ON c.id = l.catalog_consumable_id WHERE l.doc_id = $1 ORDER BY l.id`,
    [docId],
  );
  return { doc, lines };
}

// Reparte las lineas (y lotes) del egreso de Silver entre las lineas pendientes de uno o varios pedidos del mismo
// expediente, en el orden dado. Devuelve Map(orderId -> lineas). Lanza 409 si algo no cuadra.
async function buildLinkLines(doc, docLines, orderIds) {
  const { getFileDetail } = require("./consumableFiles.service");
  const ids = [...new Set(orderIds.map(Number))];
  const { rows: orders } = await db.query("SELECT id, consumable_file_id, order_number FROM public.consumable_orders WHERE id = ANY($1::bigint[])", [ids]);
  if (orders.length !== ids.length) throw Object.assign(new Error("Pedido no encontrado"), { status: 404, code: "CONSUMABLE_ORDER_NOT_FOUND" });
  const fileId = orders[0].consumable_file_id;
  if (orders.some((o) => o.consumable_file_id !== fileId)) {
    throw conflict("Solo se reparte entre pedidos del mismo expediente", "ERP_DISPATCH_SPLIT_FILES");
  }
  const detail = await getFileDetail(fileId);
  const { rows: [fileClient] } = await db.query(
    `SELECT regexp_replace(COALESCE(cr.ruc_cedula, ''), '\\D', '', 'g') AS ruc FROM public.consumable_files f
       LEFT JOIN public.client_requests cr ON cr.id = f.client_id WHERE f.id = $1`,
    [fileId],
  );
  if (doc.client_ruc && fileClient?.ruc && fileClient.ruc !== String(doc.client_ruc).replace(/\D/g, "")) {
    throw conflict("El egreso de Silver es de otro cliente (RUC distinto al del expediente)", "ERP_DISPATCH_OTHER_CLIENT");
  }
  const fileLines = new Map(detail.sections.flatMap((sec) => sec.lines).map((l) => [Number(l.id), l]));
  const catalogIds = [...new Set([...fileLines.values()].map((l) => Number(l.catalog_consumable_id)).filter(Boolean))];
  const { rows: roots } = catalogIds.length
    ? await db.query("SELECT id, COALESCE(product_root_id, id) AS root_id FROM public.catalog_consumables WHERE id = ANY($1::int[])", [catalogIds])
    : { rows: [] };
  const rootOf = new Map(roots.map((r) => [Number(r.id), Number(r.root_id)]));
  // Productos de cualquier expediente del cliente: esos nunca se saltan.
  const clientRoots = new Set([...rootOf.values(),
    ...(doc.client_ruc ? (await loadFilesByRuc(String(doc.client_ruc), new Map())).flatMap((f) => f.roots || []) : [])]);
  const slots = ids.flatMap((oid) => (detail.orders.find((o) => Number(o.id) === oid)?.lines || []).map((l) => {
    const fl = fileLines.get(Number(l.consumable_file_line_id)) || {};
    return { orderId: oid, id: Number(l.id), root: rootOf.get(Number(fl.catalog_consumable_id)) || null, catalogId: Number(fl.catalog_consumable_id) || null,
      left: Number(l.remaining_dispatch_units || 0), name: fl.item_name };
  }));
  const where = ids.length > 1 ? "los pedidos" : "el pedido";
  const out = new Map(ids.map((id) => [id, []]));
  const problems = [];
  for (const line of docLines) {
    if (!line.root_id || line.base_units == null) { problems.push(`Codigo ${line.product_code} sin enlace al catalogo o sin equivalencia kit/unidad`); continue; }
    let units = Number(line.base_units);
    const mine = slots.filter((sl) => sl.root === Number(line.root_id));
    // Fuera del expediente (no se controla en SPI): no se registra, queda en la conciliacion como diferencia.
    if (!mine.length && !clientRoots.has(Number(line.root_id))) continue;
    if (!mine.length) { problems.push(`${line.product_code} no esta en ${where}`); continue; }
    for (const sl of mine) {
      if (units <= 0.0005) break;
      const take = Math.min(units, sl.left);
      if (take <= 0.0005) continue;
      sl.left = num(sl.left - take);
      units = num(units - take);
      out.get(sl.orderId).push({
        order_line_id: sl.id, sent_units: num(take), lot: line.lot || null, lot_expires_at: line.expires_at ? day(line.expires_at instanceof Date ? line.expires_at.toISOString() : line.expires_at) : null,
        erp_product_code: line.product_code, dispatch_mode: UNIT_SUFFIX.test(line.product_code) ? "unit" : "kit",
        ...(Number(line.catalog_consumable_id) !== sl.catalogId ? { catalog_consumable_id: Number(line.catalog_consumable_id) } : {}),
      });
    }
    if (units > 0.0005) problems.push(`Excedente: ${line.product_code} supera lo pendiente en ${num(units)}`);
  }
  const numberOf = new Map(orders.map((o) => [Number(o.id), o.order_number ?? o.id]));
  if (ids.length > 1) for (const [oid, list] of out) if (!list.length) problems.push(`El pedido #${numberOf.get(oid)} no recibe nada de este egreso`);
  if (problems.length) throw conflict(`No cuadra con ${where}: ${[...new Set(problems)].join("; ")}`, "ERP_DISPATCH_MISMATCH");
  if (![...out.values()].some((l) => l.length)) throw conflict("El egreso no tiene unidades para este pedido", "ERP_DISPATCH_EMPTY");
  return out;
}

const batchesOf = (doc) => [...new Set([...(doc.dispatch_batch_ids || []), doc.dispatch_batch_id].filter(Boolean).map(String))];

// orderId: un pedido. orderIds (2+): reparto a mano entre pedidos del mismo expediente (un egreso de SPI por pedido).
async function linkDoc({ docId, orderId, orderIds = null, user }) {
  if (!user?.system && !rolesOf(user).some((r) => EGRESO_ROLES.has(r))) {
    throw Object.assign(new Error("Solo backoffice comercial vincula egresos"), { status: 403, code: "FORBIDDEN_ERP_DISPATCH_LINK" });
  }
  const ids = (Array.isArray(orderIds) && orderIds.length ? orderIds : [orderId]).map(Number).filter(Boolean);
  if (!ids.length) throw badRequest("Indica el pedido");
  if (ids.length > 1 && user?.system) throw conflict("El reparto entre pedidos solo se hace a mano", "ERP_DISPATCH_SPLIT_MANUAL");
  const { doc, lines } = await loadDocWithLines(docId);
  if (doc.match_status === "linked") throw conflict("Este egreso de Silver ya esta vinculado", "ERP_DISPATCH_ALREADY_LINKED");
  if (doc.status === "AN") throw conflict("El egreso esta anulado en Silver", "ERP_DISPATCH_ANNULLED");
  const plan = await buildLinkLines(doc, lines, ids);
  const { dispatchOrder } = require("./consumableFiles.service");
  const split = ids.length > 1;
  let detail = null;
  let done = 0;
  try {
    for (const [oid, linkLines] of plan) {
      if (!linkLines.length) continue;
      detail = await dispatchOrder({
        orderId: oid,
        lines: linkLines,
        notes: `${user?.system ? "Vinculado automaticamente" : "Vinculado"} desde Silver (${doc.doc_type} ${doc.doc_number})${split ? ` · repartido entre ${ids.length} pedidos` : ""}`,
        egresoNumber: `${doc.doc_type} ${doc.doc_number}`,
        egresoDate: ecuadorDay(doc.doc_date),
        invoiceNumber: doc.invoice_number || null,
        erpDispatchId: doc.id,
        erpAppend: done > 0,
        user,
      });
      done += 1;
    }
  } catch (error) {
    // Reparto a medias: se deshace lo ya vinculado para no dejar el egreso partido.
    if (done) await detachDoc(doc.id, { status: "pending_review", reasons: [`No se pudo repartir: ${error.message}`] }).catch(() => {});
    throw error;
  }
  await notifyRequesters(doc, [...plan.keys()]).catch(() => {});
  // A mano: el pendiente del pedido cambio, se repite el cotejo de los demas egresos (el automatico ya esta en el ciclo).
  if (!user?.system) await rematchOpenDocs().catch(() => {});
  return detail;
}

// Borra los egresos que SPI creo al vincular (lineas, egreso, factura) y recalcula el estado de sus pedidos.
async function removeLinkedEgreso(client, batches, fallbackOrderId = null) {
  const { rows } = batches.length
    ? await client.query("SELECT DISTINCT consumable_order_id FROM public.consumable_dispatch_lines WHERE dispatch_batch_id = ANY($1::uuid[])", [batches])
    : { rows: [] };
  const orderIds = [...new Set([...rows.map((r) => Number(r.consumable_order_id)), Number(fallbackOrderId)].filter(Boolean))];
  await client.query("DELETE FROM public.consumable_dispatch_invoices WHERE dispatch_batch_id = ANY($1::uuid[])", [batches]);
  await client.query("DELETE FROM public.consumable_dispatch_lines WHERE dispatch_batch_id = ANY($1::uuid[])", [batches]);
  await client.query("DELETE FROM public.consumable_dispatch_shipments WHERE dispatch_batch_id = ANY($1::uuid[])", [batches]);
  await client.query(
    `UPDATE public.consumable_orders o SET status = CASE WHEN EXISTS (
            SELECT 1 FROM public.consumable_dispatch_lines dl WHERE dl.consumable_order_id = o.id AND dl.sent_units > 0)
          THEN 'partially_dispatched' ELSE 'approved' END, updated_at = NOW()
      WHERE o.id = ANY($1::bigint[]) AND o.status IN ('partially_dispatched', 'dispatched')`,
    [orderIds],
  );
  return orderIds[0] || null;
}

// Egresos de SPI de un egreso de Silver, bloqueados. shipped = alguno ya salio con logistica.
async function lockShipments(client, doc) {
  const batches = batchesOf(doc);
  const { rows } = batches.length
    ? await client.query("SELECT status, consumable_order_id FROM public.consumable_dispatch_shipments WHERE dispatch_batch_id = ANY($1::uuid[]) FOR UPDATE", [batches])
    : { rows: [] };
  return { batches, shipments: rows, shipped: rows.some((r) => r.status !== "pending") };
}

// Deshace un reparto a medias (fallo al vincular el segundo pedido).
async function detachDoc(docId, { status, reasons }) {
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows: [doc] } = await client.query("SELECT * FROM public.erp_dispatch_docs WHERE id = $1 FOR UPDATE", [docId]);
    const { batches } = await lockShipments(client, doc);
    await removeLinkedEgreso(client, batches, doc.match_order_id);
    await client.query(
      `UPDATE public.erp_dispatch_docs SET match_status = $2, dispatch_batch_id = NULL, dispatch_batch_ids = '{}', linked_by = NULL,
              linked_at = NULL, match_reasons = $3 WHERE id = $1`,
      [docId, status, JSON.stringify(reasons)],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function handleAnnulledLinked() {
  const { rows: docs } = await db.query(
    "SELECT id FROM public.erp_dispatch_docs WHERE status = 'AN' AND match_status = 'linked' AND annul_handled_at IS NULL",
  );
  const result = { unlinked: 0, alerts: 0 };
  for (const { id } of docs) {
    const client = await db.getClient();
    let event = null;
    try {
      await client.query("BEGIN");
      const { rows: [doc] } = await client.query("SELECT * FROM public.erp_dispatch_docs WHERE id = $1 FOR UPDATE", [id]);
      const { batches, shipments, shipped } = await lockShipments(client, doc);
      if (!shipped) {
        const orderId = await removeLinkedEgreso(client, batches, doc.match_order_id);
        await client.query(
          `UPDATE public.erp_dispatch_docs SET match_status = 'annulled', dispatch_batch_id = NULL, dispatch_batch_ids = '{}', linked_by = NULL, linked_at = NULL,
                  annul_handled_at = now(), match_reasons = $2 WHERE id = $1`,
          [id, JSON.stringify(["Anulado en Silver: se borro el egreso de SPI y lo pendiente volvio al pedido"])],
        );
        event = { doc, orderId, kind: "unlinked" };
        result.unlinked += 1;
      } else {
        await client.query(
          `UPDATE public.erp_dispatch_docs SET annul_alert = true, annul_handled_at = now(),
                  match_reasons = match_reasons || $2::jsonb WHERE id = $1`,
          [id, JSON.stringify(["Anulado en Silver DESPUES del despacho: revisa con logistica (devolucion o nuevo egreso)"])],
        );
        event = { doc, orderId: shipments.find((r) => r.status !== "pending")?.consumable_order_id || doc.match_order_id, kind: "alert" };
        result.alerts += 1;
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    await notifyAnnulment(event).catch(() => {});
  }
  return result;
}

// Al comercial que pidio: su pedido ya salio de bodega en Silver (solo push/SPI; el correo llega al despacharse).
async function notifyRequesters(doc, orderIds) {
  const files = require("./consumableFiles.service");
  const notificationManager = require("../notifications/notificationManager");
  const { rows } = await db.query(
    `SELECT o.id, o.order_number, o.requested_by, f.id AS file_id, f.process_name, f.status
       FROM public.consumable_orders o JOIN public.consumable_files f ON f.id = o.consumable_file_id
      WHERE o.id = ANY($1::bigint[]) AND o.requested_by IS NOT NULL`,
    [orderIds],
  );
  await Promise.all(rows.map((o) => {
    const path = files.buildWorkspacePath({ id: o.file_id, status: o.status });
    return notificationManager.sendNotification({
      userId: o.requested_by,
      customTitle: "Tu pedido de consumibles ya tiene egreso",
      customMessage: `Proceso: ${o.process_name}. Pedido #${o.order_number ?? o.id}: egreso ${doc.doc_type} ${doc.doc_number} registrado en Silver. Logistica lo despachara. Abrir: ${path}`,
      type: "info",
      source: "consumable_files_shipment",
      priority: 1,
      data: { consumable_file_id: o.file_id, consumable_order_id: Number(o.id), workspace_path: path },
      email: false,
      chat: false,
    });
  }));
}

async function notifyAnnulment({ doc, orderId, kind }) {
  const files = require("./consumableFiles.service");
  const notificationManager = require("../notifications/notificationManager");
  const { rows: [order] } = await db.query(
    `SELECT o.order_number, f.id, f.process_name, f.status FROM public.consumable_orders o
       JOIN public.consumable_files f ON f.id = o.consumable_file_id WHERE o.id = $1`, [orderId]);
  if (!order) return;
  const file = { id: order.id, process_name: order.process_name, status: order.status };
  const path = files.buildWorkspacePath(file);
  const roles = kind === "alert" ? ["backoffice_comercial", "jefe_logistica", "jefe_operaciones"] : ["backoffice_comercial", "jefe_logistica"];
  const recipients = await files.listUsersByRoles(roles);
  const egreso = `${doc.doc_type} ${doc.doc_number}`;
  await Promise.all(recipients.map((target) => notificationManager.sendNotification({
    userId: target.id,
    customTitle: kind === "alert" ? "Egreso anulado en Silver despues del despacho" : "Egreso anulado en Silver",
    customMessage: kind === "alert"
      ? `Proceso: ${order.process_name}. Pedido #${order.order_number ?? orderId}. El egreso ${egreso} se anulo en Silver pero logistica ya lo despacho: definan devolucion o nuevo egreso. Abrir: ${path}`
      : `Proceso: ${order.process_name}. Pedido #${order.order_number ?? orderId}. El egreso ${egreso} se anulo en Silver: se quito de SPI y lo pendiente volvio al pedido. Abrir: ${path}`,
    type: "warning",
    source: "consumable_files_shipment",
    priority: kind === "alert" ? 1 : 2,
    data: { consumable_file_id: order.id, consumable_order_id: Number(orderId), workspace_path: path },
    email: true,
    chat: false,
  })));
}

async function resolveAnnulAlert({ docId, resolution, user }) {
  if (!rolesOf(user).some((r) => EGRESO_ROLES.has(r))) {
    throw Object.assign(new Error("Solo backoffice comercial resuelve la alerta"), { status: 403, code: "FORBIDDEN_ERP_DISPATCH_LINK" });
  }
  const why = String(resolution || "").trim();
  if (why.length < 10) throw badRequest("Describe como se resolvio (minimo 10 caracteres)");
  const { rowCount } = await db.query(
    `UPDATE public.erp_dispatch_docs SET annul_alert = false, annul_resolution = $2, annul_resolved_by = $3, annul_resolved_at = now()
      WHERE id = $1 AND annul_alert`,
    [docId, why, user?.id ?? null],
  );
  if (!rowCount) throw conflict("Este egreso no tiene una alerta de anulacion pendiente", "ERP_DISPATCH_NO_ALERT");
  return { ok: true };
}

async function unlinkDoc({ docId, reason, user }) {
  if (!rolesOf(user).some((r) => EGRESO_ROLES.has(r))) {
    throw Object.assign(new Error("Solo backoffice comercial desvincula egresos"), { status: 403, code: "FORBIDDEN_ERP_DISPATCH_LINK" });
  }
  const why = String(reason || "").trim();
  if (why.length < 5) throw badRequest("Indica el motivo para desvincular (minimo 5 caracteres)");
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows: [doc] } = await client.query("SELECT * FROM public.erp_dispatch_docs WHERE id = $1 FOR UPDATE", [docId]);
    if (!doc || doc.match_status !== "linked" || !batchesOf(doc).length) throw conflict("El egreso no esta vinculado", "ERP_DISPATCH_NOT_LINKED");
    const { batches, shipped } = await lockShipments(client, doc);
    if (shipped) {
      throw conflict("Logistica ya despacho este egreso: no se puede desvincular", "ERP_DISPATCH_ALREADY_SHIPPED");
    }
    await removeLinkedEgreso(client, batches, doc.match_order_id);
    await client.query(
      `UPDATE public.erp_dispatch_docs SET match_status = 'pending_review', auto_blocked = true, dispatch_batch_id = NULL, dispatch_batch_ids = '{}',
              linked_by = NULL, linked_at = NULL, match_reasons = $2 WHERE id = $1`,
      [docId, JSON.stringify([`Desvinculado: ${why}`])],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  await rematchOpenDocs();
  return { ok: true };
}

async function ignoreDoc({ docId, reason, user }) {
  if (!rolesOf(user).some((r) => EGRESO_ROLES.has(r))) {
    throw Object.assign(new Error("Solo backoffice comercial marca egresos"), { status: 403, code: "FORBIDDEN_ERP_DISPATCH_LINK" });
  }
  const why = String(reason || "").trim();
  if (why.length < 5) throw badRequest("Indica por que no corresponde a SPI (minimo 5 caracteres)");
  const { rowCount } = await db.query(
    `UPDATE public.erp_dispatch_docs SET match_status = 'ignored', ignored_reason = $2, ignored_by = $3, ignored_at = now()
      WHERE id = $1 AND match_status <> 'linked'`,
    [docId, why, user?.id ?? null],
  );
  if (!rowCount) throw conflict("El egreso no existe o ya esta vinculado", "ERP_DISPATCH_NOT_IGNORABLE");
  return { ok: true };
}

// ---------- Conciliacion mensual (fase 3) ----------

// Por cliente (RUC): lo que salio en Silver en el mes frente a lo que SPI registro como egreso, por producto.
async function getReconciliation({ month, user }) {
  const roles = rolesOf(user);
  if (!roles.some((r) => VIEW_ROLES.has(r))) {
    throw Object.assign(new Error("Sin acceso a la conciliacion"), { status: 403, code: "FORBIDDEN_ERP_DISPATCHES" });
  }
  const m = /^\d{4}-\d{2}$/.test(String(month || "")) ? String(month) : new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 7);
  const from = `${m}-01`;
  const to = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 10);
  const { rows: clients } = await db.query(
    `SELECT regexp_replace(COALESCE(cr.ruc_cedula, ''), '\\D', '', 'g') AS ruc,
            MAX(COALESCE(cr.legal_person_business_name, cr.commercial_name)) AS client_name,
            json_agg(json_build_object('id', f.id, 'name', f.process_name) ORDER BY f.process_name) AS files
       FROM public.consumable_files f JOIN public.client_requests cr ON cr.id = f.client_id
      WHERE COALESCE(cr.ruc_cedula, '') <> ''
      GROUP BY 1`,
  );
  const { rows: docs } = await db.query(
    `SELECT regexp_replace(COALESCE(client_ruc, ''), '\\D', '', 'g') AS ruc, match_status, COUNT(*)::int AS n
       FROM public.erp_dispatch_docs
      WHERE status = 'VG' AND transaction_code = ANY($3::text[])
        AND (doc_date AT TIME ZONE 'America/Guayaquil')::date >= $1::date AND (doc_date AT TIME ZONE 'America/Guayaquil')::date < $2::date
      GROUP BY 1, 2`,
    [from, to, [...CLIENT_TYPES]],
  );
  const { rows: silverUnits } = await db.query(
    `SELECT regexp_replace(COALESCE(d.client_ruc, ''), '\\D', '', 'g') AS ruc, COALESCE(c.product_root_id, c.id) AS root_id,
            SUM(l.base_units)::float AS units, COUNT(*) FILTER (WHERE l.base_units IS NULL)::int AS unresolved
       FROM public.erp_dispatch_docs d JOIN public.erp_dispatch_doc_lines l ON l.doc_id = d.id
       LEFT JOIN public.catalog_consumables c ON c.id = l.catalog_consumable_id
      WHERE d.status = 'VG' AND d.transaction_code = ANY($3::text[]) AND d.match_status <> 'ignored'
        AND (d.doc_date AT TIME ZONE 'America/Guayaquil')::date >= $1::date AND (d.doc_date AT TIME ZONE 'America/Guayaquil')::date < $2::date
      GROUP BY 1, 2`,
    [from, to, [...CLIENT_TYPES]],
  );
  const { rows: spiUnits } = await db.query(
    `SELECT regexp_replace(COALESCE(cr.ruc_cedula, ''), '\\D', '', 'g') AS ruc, COALESCE(c.product_root_id, c.id) AS root_id,
            SUM(dl.sent_units)::float AS units, array_agg(DISTINCT dl.dispatch_batch_id::text) AS batches
       FROM public.consumable_dispatch_lines dl
       JOIN public.consumable_orders o ON o.id = dl.consumable_order_id
       JOIN public.consumable_files f ON f.id = o.consumable_file_id
       JOIN public.client_requests cr ON cr.id = f.client_id
       JOIN public.consumable_order_lines ol ON ol.id = dl.consumable_order_line_id
       JOIN public.consumable_file_lines fl ON fl.id = ol.consumable_file_line_id
       LEFT JOIN public.catalog_consumables c ON c.id = COALESCE(dl.catalog_consumable_id, fl.catalog_consumable_id)
      WHERE dl.sent_units > 0 AND dl.dispatch_date >= $1::date AND dl.dispatch_date < $2::date
      GROUP BY 1, 2`,
    [from, to],
  );
  const { rows: linkedBatches } = await db.query("SELECT DISTINCT unnest(dispatch_batch_ids || dispatch_batch_id)::text AS b FROM public.erp_dispatch_docs WHERE dispatch_batch_id IS NOT NULL");
  const silverBatches = new Set(linkedBatches.map((r) => r.b));
  const rootIds = [...new Set([...silverUnits, ...spiUnits].map((r) => Number(r.root_id)).filter(Boolean))];
  const { rows: names } = rootIds.length
    ? await db.query("SELECT id, name, supplier_code FROM public.catalog_consumables WHERE id = ANY($1::int[])", [rootIds])
    : { rows: [] };
  const nameOf = new Map(names.map((r) => [Number(r.id), r]));
  const items = clients.map((cl) => {
    const counts = {};
    for (const d of docs.filter((x) => x.ruc === cl.ruc)) counts[d.match_status] = (counts[d.match_status] || 0) + d.n;
    const byRoot = new Map();
    const add = (row, key) => {
      const k = Number(row.root_id) || 0;
      const acc = byRoot.get(k) || { root_id: k || null, silver_units: 0, spi_units: 0, unresolved: 0 };
      acc[key] = num(acc[key] + Number(row.units || 0));
      if (row.unresolved) acc.unresolved += row.unresolved;
      byRoot.set(k, acc);
    };
    silverUnits.filter((r) => r.ruc === cl.ruc).forEach((r) => add(r, "silver_units"));
    const spi = spiUnits.filter((r) => r.ruc === cl.ruc);
    spi.forEach((r) => add(r, "spi_units"));
    const products = [...byRoot.values()].map((p) => ({
      ...p,
      name: p.root_id ? nameOf.get(p.root_id)?.name || `Producto ${p.root_id}` : "Codigos de Silver sin catalogo",
      code: p.root_id ? nameOf.get(p.root_id)?.supplier_code || null : null,
      diff: num(p.silver_units - p.spi_units),
    })).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    const silverDocs = Object.values(counts).reduce((a, b) => a + b, 0);
    return {
      ruc: cl.ruc,
      client_name: cl.client_name,
      files: cl.files,
      silver_docs: silverDocs,
      linked: counts.linked || 0,
      pending: (counts.pending_review || 0) + (counts.auto_ready || 0),
      ignored: counts.ignored || 0,
      registered_manual: counts.registered_manual || 0,
      spi_egresos: new Set(spi.flatMap((r) => r.batches || [])).size,
      spi_manual: new Set(spi.flatMap((r) => r.batches || []).filter((b) => !silverBatches.has(b))).size,
      products,
      differences: products.filter((p) => Math.abs(p.diff) > 0.0005).length,
    };
  }).filter((c) => c.silver_docs || c.products.length);
  return { month: m, items };
}

// ---------- Bandeja ----------

async function listErpDispatches({ status = null, orderId = null, user }) {
  const roles = [user?.role, ...(user?.roles || [])].filter(Boolean).map((r) => String(r).toLowerCase());
  if (!roles.some((r) => VIEW_ROLES.has(r))) {
    throw Object.assign(new Error("Sin acceso a los egresos de Silver"), { status: 403, code: "FORBIDDEN_ERP_DISPATCHES" });
  }
  const { rows: docs } = await db.query(
    `SELECT d.*, f.process_name AS match_file_name, o.order_number AS match_order_number,
            (SELECT bool_or(sh.status <> 'pending') FROM public.consumable_dispatch_shipments sh
              WHERE sh.dispatch_batch_id = ANY(d.dispatch_batch_ids || d.dispatch_batch_id)) AS shipped,
            (SELECT json_agg(json_build_object('id', so.id, 'number', so.order_number) ORDER BY so.id) FROM public.consumable_orders so
              WHERE so.id IN (SELECT DISTINCT dl.consumable_order_id FROM public.consumable_dispatch_lines dl
                               WHERE dl.dispatch_batch_id = ANY(d.dispatch_batch_ids || d.dispatch_batch_id))) AS linked_orders,
            lu.fullname AS linked_by_name, iu.fullname AS ignored_by_name,
            (SELECT COALESCE(cr.legal_person_business_name, cr.commercial_name, TRIM(CONCAT(cr.natural_person_firstname, ' ', cr.natural_person_lastname))) FROM public.consumable_files f2 JOIN public.client_requests cr ON cr.id = f2.client_id
              WHERE regexp_replace(COALESCE(cr.ruc_cedula,''), '\\D', '', 'g') = regexp_replace(COALESCE(d.client_ruc,''), '\\D', '', 'g') LIMIT 1) AS client_name
       FROM public.erp_dispatch_docs d
       LEFT JOIN public.consumable_files f ON f.id = d.match_file_id
       LEFT JOIN public.consumable_orders o ON o.id = d.match_order_id
       LEFT JOIN public.users lu ON lu.id = d.linked_by
       LEFT JOIN public.users iu ON iu.id = d.ignored_by
      WHERE ($1::text IS NULL OR d.match_status = $1)
        AND ($2::bigint IS NULL OR (d.match_status IN ('auto_ready', 'pending_review') AND regexp_replace(COALESCE(d.client_ruc, ''), '\\D', '', 'g') = (
              SELECT regexp_replace(COALESCE(cr.ruc_cedula, ''), '\\D', '', 'g') FROM public.consumable_orders oo
                JOIN public.consumable_files ff ON ff.id = oo.consumable_file_id
                JOIN public.client_requests cr ON cr.id = ff.client_id WHERE oo.id = $2)))
      ORDER BY d.doc_date DESC
      LIMIT 500`,
    [status, orderId],
  );
  const { rows: lines } = docs.length
    ? await db.query(
      `SELECT l.doc_id, l.product_code, l.quantity, l.unit, l.lot, l.expires_at, l.base_units, c.name AS catalog_name
         FROM public.erp_dispatch_doc_lines l LEFT JOIN public.catalog_consumables c ON c.id = l.catalog_consumable_id
        WHERE l.doc_id = ANY($1::bigint[]) ORDER BY l.id`,
      [docs.map((d) => d.id)])
    : { rows: [] };
  const { rows: [state] } = await db.query("SELECT synced_at, agent, received FROM public.erp_dispatch_sync_state WHERE id = 1");
  return {
    cutoff: CUTOFF(),
    sync: state || null,
    items: docs.map((d) => ({
      id: Number(d.id),
      number: `${d.doc_type} ${d.doc_number}`,
      date: d.doc_date,
      status: d.status,
      transaction_code: d.transaction_code,
      transaction_label: TRANSACTION_LABELS[d.transaction_code] || `Tipo ${d.transaction_code || "-"}`,
      client_ruc: d.client_ruc,
      client_name: d.client_name || null,
      invoice_number: d.invoice_number,
      observation: d.observation,
      match_status: d.match_status,
      match_reasons: d.match_reasons || [],
      match_file_id: d.match_file_id,
      match_file_name: d.match_file_name || null,
      match_order_number: d.match_order_number == null ? null : Number(d.match_order_number),
      match_order_id: d.match_order_id == null ? null : Number(d.match_order_id),
      match_candidates: d.match_candidates || [],
      linked_at: d.linked_at,
      linked_auto: d.match_status === "linked" && !d.linked_by,
      linked_by_name: d.linked_by_name || null,
      can_unlink: d.match_status === "linked" && !d.shipped,
      linked_orders: d.linked_orders || [],
      ignored_reason: d.ignored_reason || null,
      annul_alert: Boolean(d.annul_alert),
      annul_resolution: d.annul_resolution || null,
      ignored_by_name: d.ignored_by_name || null,
      lines: lines.filter((l) => Number(l.doc_id) === Number(d.id)).map((l) => ({
        product_code: l.product_code, name: l.catalog_name || null, quantity: Number(l.quantity), unit: l.unit,
        lot: l.lot, expires_at: l.expires_at ? day(l.expires_at instanceof Date ? l.expires_at.toISOString() : l.expires_at) : null,
        base_units: l.base_units == null ? null : Number(l.base_units),
      })),
    })),
  };
}

module.exports = {
  syncErpDispatches, rematchOpenDocs, listErpDispatches, evaluateMatch, normalizeDispatch, linkDoc, unlinkDoc, ignoreDoc,
  handleAnnulledLinked, resolveAnnulAlert, getReconciliation, planSplit, TRANSACTION_LABELS,
};
