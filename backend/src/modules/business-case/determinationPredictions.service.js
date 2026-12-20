/**
 * Prediccion del motor en la seccion Determinaciones.
 *
 * Los reactivos NO se predicen: salen de DET/AÑO/PROCESO del Sheet del BC. Calibradores, controles y
 * materiales del Sheet se predicen, en este orden:
 *   1. historial de entregas del propio cliente (bc_delivery_history), llevado al horizonte del Sheet;
 *   2. lo aprendido de otros BC (sheetLearning): Sheets cerrados, historial de entregas y expedientes de
 *      consumibles con despacho real;
 * Que se entrega (la mayoria de las filas del Sheet son el catalogo del equipo y quedan en 0): si el equipo
 * tiene modelo de reglas (reactivos con demanda, plazo y equipo), solo los productos que las reglas piden
 * (los mismos que simulaba el Monte Carlo, sin simular); si no, los que entregan al menos el 20 % de los
 * otros BC que tienen el codigo en su Sheet. El resto se predice 0.
 * Sin simulacion Monte Carlo: medido 2026-11-16 en 21 BC de produccion aportaba +0,3 puntos y tardaba
 * 34 s de media (hasta 153 s) dentro de esta lectura. Las diferencias con el Sheet se informan, no bloquean.
 */

const db = require("../../config/db");
const logger = require("../../config/logger");
const validations = require("./consumableRuleValidations.service");
const knowledge = require("./knowledgeMatrix");
const deliveryHistory = require("./deliveryHistory.service");
const { learnFromSheets, sheetHorizon } = require("./sheetLearning");

const PREDICTED_TYPES = new Set(["calibrador", "control", "material"]);
const MIN_REASON_LENGTH = 5;
// Justificacion opcional de una diferencia: el calculo o el criterio usado, no una palabra.
const MIN_JUSTIFICATION_LENGTH = 20;
// Diferencia con el Sheet que se considera coincidencia: ±10 % o ±1 presentacion.
const TOLERANCE_SHARE = 0.1;
// Medido 2026-11-18 en 17 BC (staging, copia de prod): con 20 % el acierto queda igual (42,7 %) y los llenados
// falsos bajan de 364 a 314; umbrales mayores bajan mas los falsos pero pierden aciertos (50 %: 30,6 %).
// Con reglas donde hay modelo y este umbral donde no (2026-11-18, 21 BC de produccion, sin usar el Sheet del
// propio BC): ±10 % 37,7 % (motor anterior 31,6 %), error total 87 % (93 %), llenados falsos 116 (110).
const MIN_DELIVERY_SHARE = 0.2;
const withinTolerance = (predicted, planned) => Math.abs(Number(predicted) - Number(planned)) <= Math.max(1, TOLERANCE_SHARE * Number(planned));
// Solo digitos, sin ceros a la izquierda (deja uno si el codigo es todo ceros). Antes era /D/g:
// quitaba la letra D en vez de los no-digitos y "0" quedaba vacio.
const normalizeCode = (value) => {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits ? digits.replace(/^0+(?=\d)/, "") : String(value ?? "").trim();
};
// El Sheet llama "consumible" a lo que el motor llama material.
const typeOf = (value) => (String(value || "").toLowerCase() === "consumible" ? "material" : String(value || "").toLowerCase());
const isMissing = (error) => ["42P01", "42703"].includes(String(error?.code || ""));

// PRODUCTO A ENTREGAR del Sheet (planned_qty) por equipo, tipo y codigo. Vacio cuenta como 0.
async function loadSheetPlanned(businessCaseId) {
  const { rows } = await db.query(
    `SELECT equipment_id, LOWER(item_type) AS item_type, item_id, MAX(name) AS item_name, MAX(equipment_name) AS equipment_name,
            SUM(COALESCE(planned_qty, 0))::float AS planned
       FROM bc_consumption_items WHERE business_case_id = $1 GROUP BY 1, 2, 3`,
    [businessCaseId],
  );
  return new Map(rows.map((row) => [productKey(row.equipment_id, typeOf(row.item_type), normalizeCode(row.item_id)), { ...row, planned: Number(row.planned) }]));
}

const productKey = (equipmentId, itemType, supplierCode) => `${Number(equipmentId)}::${itemType}::${supplierCode}`;

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  error.code = "BC_PREDICTION_VALIDATION_INVALID";
  return error;
}

// Entregas parciales del proceso (bc_deliveries). Sin el dato, 1: el producto a entregar es el consumo.
// Con "determinacion efectiva" el excedente de una entrega se usa en la siguiente (archivo "2da ENTREGA"
// de HGP Puyo): no hay redondeo por entrega, solo por el total del proceso.
async function loadPartialDeliveries(businessCaseId) {
  try {
    const { rows } = await db.query(`SELECT delivery_type, partial_deliveries, effective_determination FROM bc_deliveries WHERE business_case_id = $1`, [businessCaseId]);
    const row = rows[0];
    if (row?.effective_determination === true) return 1;
    return row?.delivery_type === "partial_time" && Number(row.partial_deliveries) > 1 ? Number(row.partial_deliveries) : 1;
  } catch (error) {
    if (isMissing(error)) return 1;
    throw error;
  }
}

/** Puro. Cada entrega parcial va en presentaciones completas: entregas × ROUNDUP(consumo / entregas). */
const toDeliver = (expected, deliveries) => (expected === null || expected === undefined ? null : knowledge.toDeliver(expected, deliveries));

async function loadProcessMonths(businessCaseId) {
  const { rows } = await db.query("SELECT projected_deadline_months FROM bc_requirements WHERE business_case_id = $1", [businessCaseId]);
  return Number(rows[0]?.projected_deadline_months) || null;
}

// Tipo de compra y determinaciones de reactivo (DET/AÑO/PROCESO) de este BC.
async function loadProfile(businessCaseId) {
  const { rows } = await db.query(
    `SELECT COALESCE(r.bc_purchase_type, '') LIKE 'private%' AS private,
            (SELECT SUM(c.annual_qty) FROM bc_consumption_items c
              WHERE c.business_case_id = r.id AND LOWER(c.item_type) = 'reactivo')::float AS volume
       FROM equipment_purchase_requests r WHERE r.id = $1`,
    [businessCaseId],
  );
  return { private: rows[0]?.private === true, volume: Number(rows[0]?.volume) || 0 };
}

// PRODUCTO A ENTREGAR de calibradores, controles y materiales de los OTROS BC con Sheet llenado (al menos
// un producto entregado), uno por BC y codigo. Las filas en 0 cuentan para saber si el codigo se suele entregar.
async function loadSheetCases(businessCaseId) {
  const { rows } = await db.query(
    `WITH others AS (
       SELECT r.id, COALESCE(r.bc_purchase_type, '') LIKE 'private%' AS private, q.projected_deadline_months AS months,
              (SELECT SUM(c.annual_qty) FROM bc_consumption_items c
                WHERE c.business_case_id = r.id AND LOWER(c.item_type) = 'reactivo') AS volume
         FROM equipment_purchase_requests r LEFT JOIN bc_requirements q ON q.business_case_id = r.id
        WHERE r.id <> $1
          AND EXISTS (SELECT 1 FROM bc_consumption_items x WHERE x.business_case_id = r.id AND x.planned_qty > 0
                       AND LOWER(x.item_type) IN ('calibrador', 'control', 'material', 'consumible')))
     SELECT o.id, o.private, o.months::float AS months, o.volume::float AS volume,
            CASE WHEN LOWER(c.item_type) = 'consumible' THEN 'material' ELSE LOWER(c.item_type) END AS item_type, c.item_id,
            SUM(COALESCE(c.planned_qty, 0))::float AS planned
       FROM bc_consumption_items c JOIN others o ON o.id = c.business_case_id
      WHERE LOWER(c.item_type) IN ('calibrador', 'control', 'material', 'consumible')
      GROUP BY 1, 2, 3, 4, 5, 6`,
    [businessCaseId],
  );
  return rows.map((row) => ({
    bc: row.id, itemType: row.item_type,
    code: normalizeCode(row.item_id), planned: Number(row.planned), private: row.private === true,
    months: Number(row.months) || null, volume: Number(row.volume) || 0, source: "sheet",
  }));
}

// Historial de entregas REAL de otros clientes, llevado al horizonte de su Sheet: reemplaza a lo planificado
// en su Sheet para el mismo codigo. Medido 2026-11-16: +1,1 puntos en los demas clientes.
async function loadHistoryCases(businessCaseId) {
  try {
    const { rows } = await db.query(
      `SELECT h.business_case_id AS id, COALESCE(r.bc_purchase_type, '') LIKE 'private%' AS private,
              q.projected_deadline_months::float AS months,
              (SELECT SUM(c.annual_qty) FROM bc_consumption_items c
                WHERE c.business_case_id = h.business_case_id AND LOWER(c.item_type) = 'reactivo')::float AS volume,
              LOWER(h.item_type) AS item_type, h.supplier_code, SUM(h.delivered_boxes)::float AS boxes, MAX(h.period_months)::float AS period
         FROM bc_delivery_history h
         JOIN equipment_purchase_requests r ON r.id = h.business_case_id
         LEFT JOIN bc_requirements q ON q.business_case_id = h.business_case_id
        WHERE h.business_case_id <> $1 AND h.delivered_boxes > 0 AND h.period_months > 0 AND h.supplier_code IS NOT NULL
          AND LOWER(h.item_type) IN ('calibrador', 'control', 'material')
        GROUP BY 1, 2, 3, 4, 5, 6`,
      [businessCaseId],
    );
    return rows.map((row) => {
      const profile = { private: row.private === true, months: Number(row.months) || null };
      return {
        bc: row.id, itemType: row.item_type, code: normalizeCode(row.supplier_code),
        planned: (Number(row.boxes) / Number(row.period)) * sheetHorizon(profile), ...profile,
        volume: Number(row.volume) || 0, source: "history",
      };
    });
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

// Consumo REAL de los expedientes de control de consumibles registrados: presentaciones despachadas
// por mes (unidades enviadas / unidades por caja / meses con pedidos), llevado a 12 meses. Sin
// determinaciones del laboratorio, no entra a la tasa por tamaño, solo a la mediana de pares.
async function loadDispatchCases() {
  try {
    const { rows } = await db.query(
      `WITH files AS (
         SELECT o.consumable_file_id AS id,
                (EXTRACT(YEAR FROM MAX(to_date(o.period, 'YYYY-MM'))) * 12 + EXTRACT(MONTH FROM MAX(to_date(o.period, 'YYYY-MM')))
                 - EXTRACT(YEAR FROM MIN(to_date(o.period, 'YYYY-MM'))) * 12 - EXTRACT(MONTH FROM MIN(to_date(o.period, 'YYYY-MM'))) + 1) AS months
           FROM consumable_orders o JOIN consumable_files f ON f.id = o.consumable_file_id
          WHERE f.status = 'registered' AND o.period ~ '^[0-9]{4}-[0-9]{2}$'
          GROUP BY 1)
       SELECT files.id, files.months::float AS months, l.item_type, cc.supplier_code,
              SUM(d.sent_units / NULLIF(COALESCE(l.units_per_box, 1), 0))::float AS presentations
         FROM consumable_dispatch_lines d
         JOIN consumable_order_lines ol ON ol.id = d.consumable_order_line_id
         JOIN consumable_file_lines l ON l.id = ol.consumable_file_line_id
         JOIN consumable_orders o ON o.id = d.consumable_order_id
         JOIN files ON files.id = o.consumable_file_id
         JOIN catalog_consumables cc ON cc.id = l.catalog_consumable_id
        WHERE l.item_type IN ('calibrador', 'control', 'material') AND d.sent_units > 0 AND cc.supplier_code IS NOT NULL
        GROUP BY 1, 2, 3, 4`,
    );
    // Menos de 3 meses de pedidos no es un consumo medible.
    return rows.filter((row) => Number(row.months) >= 3).map((row) => ({
      bc: null, itemType: row.item_type, code: normalizeCode(row.supplier_code),
      planned: (Number(row.presentations) / Number(row.months)) * 12, private: false, months: 12, volume: 0, source: "dispatch",
    }));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

// Casos para sheetLearning: el historial real del mismo BC y codigo reemplaza a lo planificado.
// sheetLearning solo usa los casos entregados (> 0).
function learningCases(sheetCases, historyCases, dispatchCases) {
  const byKey = new Map(sheetCases.map((entry) => [`${entry.bc}|${entry.itemType}|${entry.code}`, entry]));
  historyCases.forEach((entry) => byKey.set(`${entry.bc}|${entry.itemType}|${entry.code}`, entry));
  return [...byKey.values(), ...dispatchCases];
}

/** Puro. Fraccion de los otros BC que tienen el codigo en su Sheet y lo entregan (null si ninguno lo tiene). */
function deliveryShare(sheetCases, itemType, code) {
  const same = sheetCases.filter((entry) => entry.itemType === itemType && entry.code === code);
  return same.length ? same.filter((entry) => entry.planned > 0).length / same.length : null;
}

// Calibradores, controles y materiales que piden las reglas para los reactivos con demanda (por tipo y
// codigo). null si ningun equipo tiene modelo de reglas o si las reglas fallan: se decide por participacion.
async function loadRuleProducts(businessCaseId) {
  try {
    const preview = await require("./businessCasePricingLab.service").buildPreview(businessCaseId);
    const keys = new Set();
    (preview?.equipment || []).forEach((entry) => (entry.ruleEngine?.simulationModel?.components || [])
      .forEach((product) => keys.add(`${typeOf(product.itemType)}::${normalizeCode(product.code)}`)));
    return keys.size ? keys : null;
  } catch (error) {
    logger.warn({ businessCaseId, error: error?.message || String(error) }, "[BC][PREDICTIONS] Reglas no disponibles: se decide por participacion");
    return null;
  }
}

async function getPredictions(businessCaseId) {
  const [validationRows, sheetPlanned, deliveries, processMonths, profile, sheetCases, historyCases, dispatchCases, ruleProducts] = await Promise.all([
    validations.listForBusinessCase(businessCaseId),
    loadSheetPlanned(businessCaseId),
    loadPartialDeliveries(businessCaseId),
    loadProcessMonths(businessCaseId),
    loadProfile(businessCaseId),
    loadSheetCases(businessCaseId),
    loadHistoryCases(businessCaseId),
    loadDispatchCases(),
    loadRuleProducts(businessCaseId),
  ]);
  // PRODUCTO A ENTREGAR de una compra privada es anual; de una publica, los meses del proceso.
  const horizon = sheetHorizon({ private: profile.private, months: processMonths });
  const ownHistory = await deliveryHistory.realForProcess(businessCaseId, horizon);
  const cases = learningCases(sheetCases, historyCases, dispatchCases);
  const validationByKey = new Map(validationRows
    .filter((row) => row.origin === "expert")
    .map((row) => [productKey(row.equipment_id, row.item_type, row.supplier_code), row]));
  const items = [];
  sheetPlanned.forEach((row) => {
    const itemType = typeOf(row.item_type);
    if (!PREDICTED_TYPES.has(itemType)) return;
    const supplierCode = String(row.item_id ?? "").trim();
    const code = normalizeCode(supplierCode);
    const equipmentId = row.equipment_id === null ? null : Number(row.equipment_id);
    const target = { itemType, code, private: profile.private, months: processMonths, volume: profile.volume };
    const history = Number(ownHistory.get(`${itemType}::${code}`)) || 0;
    const share = deliveryShare(sheetCases, itemType, code);
    const notRequired = history <= 0 && ruleProducts !== null && !ruleProducts.has(`${itemType}::${code}`);
    const rarelyDelivered = history <= 0 && ruleProducts === null && share !== null && share < MIN_DELIVERY_SHARE;
    const learned = history > 0 || notRequired || rarelyDelivered ? null : learnFromSheets(cases, target);
    let basis = "no_prediction";
    let expected = null;
    let detail = "Ningun otro proceso entrega este producto";
    if (history > 0) {
      basis = "client_history";
      expected = Math.ceil(history - 1e-9);
      detail = "Entregado al cliente en su proceso anterior, llevado al horizonte del Sheet";
    } else if (learned) {
      basis = "learned_sheets";
      expected = learned.quantity;
      detail = learned.detail;
    } else if (notRequired) {
      basis = "not_required";
      expected = 0;
      detail = "Las reglas del equipo no lo piden para los reactivos con demanda de este BC";
    } else if (rarelyDelivered) {
      basis = "rarely_delivered";
      expected = 0;
      detail = `Solo ${Math.round(share * 100)} % de los procesos que lo tienen en el Sheet lo entregan`;
    }
    items.push(buildItem({
      equipmentId,
      equipmentName: row.equipment_name || null,
      itemType,
      supplierCode,
      name: row.item_name || supplierCode,
      unit: "presentacion",
      predicted: toDeliver(expected, deliveries),
      engineQuantity: null,
      learnedQuantity: learned?.quantity ?? null,
      learned: learned ? { byRate: learned.byRate, byPeers: learned.byPeers, cases: learned.cases } : null,
      basis,
      basisDetail: detail,
      expectedConsumption: expected,
      // La justificacion de una diferencia con el Sheet se evalua sobre el consumo antes del redondeo.
      justificationBase: expected,
      partialDeliveries: deliveries,
      knowledgeApplied: null,
      equipmentCode: null,
    }, row.planned, validationByKey.get(productKey(equipmentId, itemType, supplierCode)) || null));
  });
  return {
    automatic: null,
    reagentsFrom: "sheet",
    partialDeliveries: deliveries,
    processMonths,
    purchase: profile.private ? "private" : "public",
    horizonMonths: horizon,
    tolerance: TOLERANCE_SHARE,
    justificationReasons: knowledge.reasonCatalog(),
    simulatedAt: null,
    items,
  };
}

// Confiable o para revisar. Medido 2026-11-10 dejando uno fuera en 21 BC de produccion: lo aprendido
// de otros procesos con cantidad <= 3 y estimaciones (tamaño / pares) que no difieren mas de 3x acierta
// ~77 % dentro de ±10 %; cantidades mayores, solo motor o estimaciones dispares, 9-39 %.
const CONFIDENT_MAX_QUANTITY = 3;
const CONFIDENT_MAX_SPREAD = 3;
function confidenceOf(base) {
  if (base.predicted === null || base.predicted === undefined) return { level: "review", reason: "Sin prediccion: el motor no tiene datos de este producto" };
  if (["rarely_delivered", "not_required"].includes(base.basis)) return { level: "high", reason: null };
  if (!["learned_sheets", "client_history"].includes(base.basis)) return { level: "review", reason: "Solo motor, sin casos de otros procesos" };
  // Antes del redondeo por entregas parciales (que lleva todo a multiplos del numero de entregas).
  const quantity = Number(base.learnedQuantity ?? base.expectedConsumption ?? base.predicted);
  if (quantity > CONFIDENT_MAX_QUANTITY) return { level: "review", reason: `Cantidad mayor a ${CONFIDENT_MAX_QUANTITY}: varia mucho entre laboratorios` };
  const { byRate, byPeers } = base.learned || {};
  if (byRate != null && byPeers != null && Math.max(byRate, byPeers) / Math.max(1, Math.min(byRate, byPeers)) > CONFIDENT_MAX_SPREAD) {
    return { level: "review", reason: "Las estimaciones por tamaño del laboratorio y por procesos similares no coinciden" };
  }
  return { level: "high", reason: null };
}

// Compara con el Sheet y agrega la validacion del jefe a un item. Nada aqui bloquea ni exige
// justificacion: la diferencia fuera de tolerancia solo se informa (sheetDeviation).
function buildItem(base, planned, validation) {
  // Sheet en 0 (o vacio) = no se entrega: no hay diferencia aunque el motor prediga algo.
  const delivered = planned !== null && planned > 0;
  let sheetDeviation = "none";
  if (delivered) {
    if (base.predicted === null) sheetDeviation = "no_prediction";
    else sheetDeviation = withinTolerance(base.predicted, planned) ? "within_tolerance" : "out_of_tolerance";
  }
  return {
    ...base,
    confidence: confidenceOf(base),
    sheetPlanned: planned,
    sheetDifference: delivered ? Number(planned) - Number(base.predicted ?? 0) : 0,
    sheetDeviation,
    needsJustification: false,
    validation: validation ? {
      quantity: Number(validation.validated_qty),
      changed: Number(validation.validated_qty) !== Number(validation.predicted_qty),
      predictedAtValidation: validation.predicted_qty === null ? null : Number(validation.predicted_qty),
      reason: validation.notes || null,
      validatedBy: validation.validated_by || null,
      validatedAt: validation.validated_at || null,
    } : null,
  };
}

function conflict(message) {
  const error = new Error(message);
  error.status = 409;
  error.code = "BC_PREDICTION_CHANGED";
  return error;
}

const sameQuantity = (a, b) => (a === null || a === undefined || a === "" ? b === null : Number(a) === Number(b));

/**
 * Valida una o varias predicciones. La cantidad predicha se toma del servidor, no del cliente.
 * Si la cantidad cambia, el motivo es obligatorio. Si el cliente envia la prediccion que vio (predicted)
 * y el motor ya predice otra, se rechaza: el jefe debe revisar la nueva antes de aceptarla.
 */
async function validatePredictions(businessCaseId, decisions = [], user = {}) {
  const list = Array.isArray(decisions) ? decisions : [decisions];
  if (!list.length) throw badRequest("No hay predicciones para validar.");
  const current = await getPredictions(businessCaseId);
  const byKey = new Map(current.items.map((item) => [productKey(item.equipmentId, item.itemType, item.supplierCode), item]));
  const prepared = list.map((decision) => {
    const item = byKey.get(productKey(decision.equipmentId, String(decision.itemType || "").trim().toLowerCase(), String(decision.supplierCode || "").trim()));
    if (!item) throw badRequest("El producto no tiene prediccion del motor en este Business Case.");
    if (decision.predicted !== undefined && !sameQuantity(decision.predicted, item.predicted)) {
      throw conflict(`La prediccion de ${item.name} cambio a ${item.predicted ?? "sin prediccion"}: la pantalla ya muestra la nueva, revisela y vuelva a validar.`);
    }
    const empty = decision.quantity === undefined || decision.quantity === null || decision.quantity === "";
    if (empty && item.predicted === null) throw badRequest(`${item.name} no tiene prediccion: indique la cantidad.`);
    const quantity = empty ? Number(item.predicted) : Number(decision.quantity);
    if (!Number.isFinite(quantity) || quantity < 0) throw badRequest(`Cantidad no valida para ${item.name}.`);
    const changed = item.predicted === null || quantity !== Number(item.predicted);
    // Igualar lo del Sheet cuando difiere: un motivo y un dato que reproduzcan esa cantidad.
    const matchesSheet = item.sheetPlanned !== null && quantity === Number(item.sheetPlanned) && changed;
    if (matchesSheet) {
      const evaluated = knowledge.evaluateJustification(decision.justification, {
        sheetQuantity: item.sheetPlanned, expected: item.justificationBase, months: current.processMonths,
        deliveries: current.partialDeliveries, name: item.name,
      });
      return { item, quantity, reason: evaluated.summary, knowledge: evaluated };
    }
    const reason = String(decision.reason || "").trim();
    if (changed && reason.length < MIN_REASON_LENGTH) {
      throw badRequest(`Explique el motivo del cambio en ${item.name} (minimo ${MIN_REASON_LENGTH} caracteres).`);
    }
    return { item, quantity, reason: changed ? reason : null };
  });
  // Todo el lote o nada: un fallo a mitad no deja conocimiento sin su validacion.
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    for (const { item, quantity, reason, knowledge: entry } of prepared) {
      if (entry) await saveKnowledge(client, businessCaseId, item, entry, current, user);
      await validations.saveValidation(businessCaseId, {
        equipmentId: item.equipmentId,
        equipmentCode: item.equipmentCode,
        itemType: item.itemType,
        supplierCode: item.supplierCode,
        validatedQty: quantity,
        predictedQty: item.predicted,
        predictedSource: item.basis,
        notes: reason,
      }, user, client);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return { saved: prepared.length };
}

/**
 * Llena PRODUCTO A ENTREGAR del Sheet con la prediccion, SOLO en celdas vacias (no pisa lo que puso una
 * persona ni formulas), y sincroniza el Sheet a SPI en la misma llamada. Jefe de Servicio solo corrige
 * en el Sheet lo marcado "revisar".
 */
const SUBSECTION_OF_TYPE = { control: "controles", calibrador: "calibradores", material: "materiales" };

async function fillSheetWithPredictions(businessCaseId) {
  // Solo en revision tecnica y en subsecciones abiertas: en un BC cerrado una celda vacia significa
  // "no se entrega" y llenarla cambiaria la decision del especialista.
  const { rows: gateRows } = await db.query(
    "SELECT modern_bc_metadata->'determinations_gate' AS gate FROM equipment_purchase_requests WHERE id = $1",
    [businessCaseId],
  );
  const gate = gateRows[0]?.gate || {};
  const locks = gate.section_locks || {};
  if (gate.phase !== "technical_review" || gate.quantities_locked) {
    const error = new Error("El motor solo llena PRODUCTO A ENTREGAR durante la revision tecnica de determinaciones.");
    error.status = 409;
    error.code = "BC_PREDICTION_FILL_NOT_ALLOWED";
    throw error;
  }
  const openTypes = new Set(Object.keys(SUBSECTION_OF_TYPE).filter((type) => !locks[SUBSECTION_OF_TYPE[type]]));
  if (!openTypes.size) return { written: 0, filled: 0, formulas: 0, review: 0, ranges: [] };
  const { items } = await getPredictions(businessCaseId);
  const typeOf = (value) => (String(value || "").toLowerCase() === "consumible" ? "material" : String(value || "").toLowerCase());
  const quantities = new Map(items
    .filter((item) => Number(item.predicted) > 0 && openTypes.has(item.itemType))
    .map((item) => [productKey(item.equipmentId, item.itemType, normalizeCode(item.supplierCode)), Number(item.predicted)]));
  const businessCaseService = require("./businessCase.service");
  const result = await businessCaseService.syncConsumptionQuantitiesFromSheet(businessCaseId, {
    itemTypes: ["calibrador", "control", "material", "consumible"],
    plannedFill: (row) => quantities.get(productKey(row.equipment_id, typeOf(row.item_type), normalizeCode(row.item_id))) ?? null,
  });
  return {
    ...(result?.plannedFill || { written: 0, filled: 0, formulas: 0, ranges: [] }),
    review: items.filter((item) => item.confidence.level === "review" && Number(item.predicted) > 0 && openTypes.has(item.itemType)).length,
  };
}

async function saveKnowledge(client, businessCaseId, item, entry, current, user) {
  await client.query(
    `INSERT INTO bc_knowledge_matrix
       (business_case_id, equipment_id, equipment_code, item_type, supplier_code, product_name, reason, value, quantity,
        process_months, partial_deliveries, transferable, note, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())
     ON CONFLICT (business_case_id, equipment_id, item_type, supplier_code) DO UPDATE SET
       reason = EXCLUDED.reason, value = EXCLUDED.value, quantity = EXCLUDED.quantity, process_months = EXCLUDED.process_months,
       partial_deliveries = EXCLUDED.partial_deliveries, transferable = EXCLUDED.transferable, note = EXCLUDED.note,
       created_by = EXCLUDED.created_by, created_at = NOW()`,
    [businessCaseId, item.equipmentId, item.equipmentCode, item.itemType, normalizeCode(item.supplierCode), item.name, entry.reason,
      entry.value, entry.computed, current.processMonths, current.partialDeliveries, entry.transferable, entry.note, user?.email || null],
  );
}

module.exports = {
  getPredictions,
  validatePredictions,
  withinTolerance,
  fillSheetWithPredictions,
  confidenceOf,
  toDeliver,
  MIN_REASON_LENGTH,
  MIN_JUSTIFICATION_LENGTH,
  PREDICTED_TYPES,
};
