/**
 * Motor de PRECIOS del Business Case: sugerencia por producto + validacion humana.
 *
 * Mismo patron que determinationPredictions.service.js (consumibles):
 *  - Calcula: reutiliza la matriz auditada del Sheet (businessCasePricingLab.buildPreview,
 *    proposedKitPrice por producto). No lee Google Sheets ni escribe en la oferta.
 *  - Compara: contra la ultima oferta ACEPTADA del BC; si no hay, la ultima ENVIADA
 *    (marcada). Los borradores nunca son referencia: el Sheet no es la verdad.
 *  - Valida: jefe_comercial acepta el precio o lo cambia con motivo. Cada decision es una
 *    fila nueva en bc_price_validations (historico); la vigente es la mas reciente.
 */

const db = require("../../config/db");
const pricingLab = require("./businessCasePricingLab.service");

const MIN_REASON_LENGTH = 5;
// Meta del motor: 99,9 % -> diferencia relativa maxima contra la referencia.
const MATCH_TOLERANCE = 0.001;
const REFERENCE_STATUSES = ["accepted", "sent"];

const normalizeCode = (value) => {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits ? digits.replace(/^0+(?=\d)/, "") : String(value ?? "").trim();
};
const toNumber = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
const round = (value, digits = 4) => (value === null ? null : Number(value.toFixed(digits)));

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  error.code = "BC_PRICE_VALIDATION_INVALID";
  return error;
}

async function loadReferenceOffer(businessCaseId) {
  const { rows } = await db.query(
    `SELECT version_number, status, pricing_payload->'sections' AS sections
       FROM bc_offer_versions
      WHERE business_case_id = $1 AND status = ANY($2)
      ORDER BY (status = 'accepted') DESC, version_number DESC
      LIMIT 1`,
    [businessCaseId, REFERENCE_STATUSES],
  );
  const offer = rows[0];
  if (!offer) return { source: null, byCode: new Map() };
  const byCode = new Map();
  Object.values(offer.sections || {}).forEach((rowsOfSection) => {
    (Array.isArray(rowsOfSection) ? rowsOfSection : []).forEach((row) => {
      const code = normalizeCode(row?.code);
      const kitPrice = toNumber(row?.kitPrice);
      if (!code || byCode.has(code) || kitPrice === null) return;
      byCode.set(code, { kitPrice, determinationPrice: toNumber(row?.determinationPrice), product: row?.product || null, itemType: row?.itemType || null });
    });
  });
  return { source: `offer_${offer.status}:v${offer.version_number}`, byCode };
}

async function loadValidations(businessCaseId) {
  const { rows } = await db.query(
    `SELECT id, product_code, product_name, suggested_kit_price, validated_kit_price, reference_kit_price,
            reference_source, reason, created_by, created_at
       FROM bc_price_validations
      WHERE business_case_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT 500`,
    [businessCaseId],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    code: row.product_code,
    productName: row.product_name,
    suggestedKitPrice: toNumber(row.suggested_kit_price),
    validatedKitPrice: toNumber(row.validated_kit_price),
    referenceKitPrice: toNumber(row.reference_kit_price),
    referenceSource: row.reference_source,
    reason: row.reason,
    createdBy: row.created_by,
    createdAt: row.created_at,
  }));
}

/** Precio sugerido por producto (1 fila por codigo) + equipos sin calculo y su motivo. */
function collectEngineItems(preview) {
  const byCode = new Map();
  const blocked = [];
  (preview?.equipment || []).forEach((entry) => {
    if (entry.status !== "calculated" || !entry.calculation) {
      blocked.push({
        equipmentId: entry.equipmentId,
        equipmentName: entry.equipmentName,
        reasons: (entry.blockers || []).map((blocker) => blocker.message || blocker.code),
      });
      return;
    }
    const engineVersion = `${entry.calculation.packageId || "?"}@${entry.calculation.version || "?"}`;
    (entry.calculation.items || []).forEach((item) => {
      const code = normalizeCode(item.productId);
      const kitPrice = toNumber(item.proposedKitPrice);
      if (!code || (byCode.has(code) && byCode.get(code).suggestedKitPrice !== null)) return;
      byCode.set(code, {
        code,
        equipmentId: entry.equipmentId,
        equipmentName: entry.equipmentName,
        productName: item.productName,
        section: item.section,
        testsPerKit: toNumber(item.testsPerKit),
        suggestedKitPrice: kitPrice,
        suggestedDeterminationPrice: toNumber(item.proposedDeterminationPrice),
        engineVersion,
      });
    });
  });
  return { byCode, blocked };
}

async function getSuggestions(businessCaseId) {
  const [preview, reference, history] = await Promise.all([
    pricingLab.buildPreview(businessCaseId, { pricesOnly: true }),
    loadReferenceOffer(businessCaseId),
    loadValidations(businessCaseId),
  ]);
  const { byCode, blocked } = collectEngineItems(preview);
  const currentByCode = new Map();
  history.forEach((row) => { if (!currentByCode.has(row.code)) currentByCode.set(row.code, row); });

  // Productos ofertados que el motor no calculo tambien se listan: sin sugerencia, sin ocultarlos.
  reference.byCode.forEach((ref, code) => {
    if (!byCode.has(code)) {
      byCode.set(code, {
        code, equipmentId: null, equipmentName: null, productName: ref.product, section: ref.itemType,
        testsPerKit: null, suggestedKitPrice: null, suggestedDeterminationPrice: null, engineVersion: null,
      });
    }
  });

  const items = [...byCode.values()].map((item) => {
    const ref = reference.byCode.get(item.code) || null;
    const referenceKitPrice = ref?.kitPrice ?? null;
    const diffRatio = item.suggestedKitPrice !== null && referenceKitPrice
      ? (item.suggestedKitPrice - referenceKitPrice) / referenceKitPrice
      : null;
    return {
      ...item,
      referenceKitPrice,
      referenceDeterminationPrice: ref?.determinationPrice ?? null,
      diffPercent: diffRatio === null ? null : round(diffRatio * 100, 3),
      matchesReference: diffRatio === null ? null : Math.abs(diffRatio) <= MATCH_TOLERANCE,
      validation: currentByCode.get(item.code) || null,
    };
  });

  const compared = items.filter((item) => item.matchesReference !== null);
  const matched = compared.filter((item) => item.matchesReference).length;
  return {
    referenceSource: reference.source,
    items,
    blockedEquipment: blocked,
    history,
    summary: {
      products: items.length,
      withSuggestion: items.filter((item) => item.suggestedKitPrice !== null).length,
      compared: compared.length,
      matched,
      accuracyPercent: compared.length ? round((matched / compared.length) * 100, 2) : null,
      targetAccuracyPercent: 99.9,
      validated: items.filter((item) => item.validation).length,
    },
    offerWriteEnabled: false,
  };
}

async function validateSuggestions(businessCaseId, decisions = [], user = {}) {
  const list = Array.isArray(decisions) ? decisions : [decisions];
  if (!list.length) throw badRequest("No hay precios para validar.");
  const current = await getSuggestions(businessCaseId);
  const byCode = new Map(current.items.map((item) => [item.code, item]));
  const prepared = list.map((decision) => {
    const item = byCode.get(normalizeCode(decision?.code));
    if (!item) throw badRequest("El producto no tiene precio sugerido ni ofertado en este Business Case.");
    const kitPrice = toNumber(decision.kitPrice) ?? item.suggestedKitPrice;
    if (kitPrice === null || kitPrice < 0) throw badRequest(`Indique un precio valido para ${item.productName || item.code}.`);
    const changed = item.suggestedKitPrice === null || Math.abs(kitPrice - item.suggestedKitPrice) > 1e-6;
    const reason = String(decision.reason || "").trim();
    if (changed && reason.length < MIN_REASON_LENGTH) {
      throw badRequest(`Explique el motivo del precio de ${item.productName || item.code} (minimo ${MIN_REASON_LENGTH} caracteres).`);
    }
    return { item, kitPrice, reason: changed ? reason : null };
  });
  for (const { item, kitPrice, reason } of prepared) {
    await db.query(
      `INSERT INTO bc_price_validations
         (business_case_id, equipment_id, product_code, product_name, tests_per_kit, suggested_kit_price,
          validated_kit_price, reference_kit_price, reference_source, engine_version, reason, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [businessCaseId, item.equipmentId, item.code, item.productName, item.testsPerKit, item.suggestedKitPrice,
        kitPrice, item.referenceKitPrice, current.referenceSource, item.engineVersion, reason, user?.email || null],
    );
  }
  return { saved: prepared.length };
}

module.exports = {
  getSuggestions,
  validateSuggestions,
  MIN_REASON_LENGTH,
  __testables: { normalizeCode, collectEngineItems, MATCH_TOLERANCE },
};
