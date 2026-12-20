/**
 * Aprendizaje desde los Sheets de otros Business Case. Archivo puro.
 *
 * La cantidad final de PRODUCTO A ENTREGAR de cada BC es la decision del especialista: se toma como
 * caso validado sin pedirle nada a jefe_servicio. Dos estimaciones por producto (mismo codigo):
 *   - tasa: entregado / determinaciones de reactivo del BC (DET/AÑO/PROCESO, mismo horizonte que el
 *     Sheet), multiplicada por las determinaciones de este BC: escala con el tamaño del laboratorio;
 *   - mediana: lo entregado en BC del mismo tipo de compra, llevado al horizonte de este BC.
 * Con las dos, la tasa acotada a [mitad, doble] de la mediana. Tambien entran los expedientes de control
 * de consumibles (consumo real despachado). Medido 2026-11-10 dejando uno fuera en 21 BC de produccion:
 * cobertura 99 %, ±10 % en 42 % de los productos (motor anterior 9 %), sesgo -6 % (antes +388 %).
 */

const ceil = (value) => Math.ceil(Number(value) - 1e-9);
const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** Meses que cubre PRODUCTO A ENTREGAR: privada = anual (promedio mensual × 12), publica = el proceso. */
const sheetHorizon = ({ private: isPrivate, months }) => (isPrivate ? 12 : Number(months) || 12);

/**
 * @param cases [{ itemType, code, planned, private, months, volume }] de OTROS BC
 * @param target { itemType, code, private, months, volume }
 * @returns {{ quantity, cases, detail } | null}
 */
function learnFromSheets(cases, target) {
  const same = cases.filter((entry) => entry.itemType === target.itemType && entry.code === target.code && entry.planned > 0);
  if (!same.length) return null;
  const volume = Number(target.volume) || 0;
  const rates = same.filter((entry) => Number(entry.volume) > 0).map((entry) => entry.planned / entry.volume);
  const byRate = volume > 0 && rates.length ? Math.max(1, ceil(median(rates) * volume)) : null;
  const horizon = sheetHorizon(target);
  const sameType = same.filter((entry) => entry.private === target.private);
  const monthly = median(sameType.map((entry) => entry.planned / sheetHorizon(entry)));
  const byPeers = monthly === null ? null : Math.max(1, ceil(monthly * horizon));
  // La tasa escala con el laboratorio pero un BC atipico la dispara: se acota a [mitad, doble] de los pares.
  const quantity = byRate !== null && byPeers !== null
    ? Math.min(Math.max(byRate, Math.max(1, Math.floor(byPeers / 2))), 2 * byPeers)
    : byRate ?? byPeers;
  if (quantity === null) return null;
  const parts = [
    byRate !== null ? `${byRate} por tamaño del laboratorio (${rates.length} BC)` : null,
    byPeers !== null ? `${byPeers} en procesos ${target.private ? "privados" : "publicos"} (${sameType.length})` : null,
  ].filter(Boolean);
  const dispatched = same.filter((entry) => entry.source === "dispatch").length;
  const origin = dispatched ? `${same.length - dispatched} Sheet(s) y ${dispatched} expediente(s) con consumo real` : `${same.length} Sheet(s)`;
  return { quantity, cases: same.length, byRate, byPeers, detail: `Aprendido de ${origin}: ${parts.join(" · ")}` };
}

module.exports = { learnFromSheets, sheetHorizon, median };
