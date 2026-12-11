import React from "react";

// Las cantidades del expediente estan en la unidad base del producto: determinaciones (reactivos)
// o unidades (frascos, piezas). Estas piezas dicen que es cada numero y cuantos kits representa.
// REGLA: ninguna cantidad de inventario o producto se muestra con decimales. Las cantidades
// viajan en la unidad menor (det / u / sueltas), que es entera; lo que no cabe en cajas se
// muestra como resto en esa unidad (packText), nunca como fraccion de caja.
const clean = (value) => {
  const n = Math.round(Number(value || 0) * 1000) / 1000;
  return Number.isFinite(n) ? n : 0;
};
export const fmtQty = (value) => clean(value).toLocaleString("es-EC", { maximumFractionDigits: 0 });
const nf = fmtQty;

export const baseUnitShort = (label) => (label === "unidades" ? "u" : "det");

// "3 cajas", "2 cajas + 50 det", "50 det": cajas enteras + resto en la unidad menor.
export function packText(units, perPack, baseLabel = "det", word = ["caja", "cajas"]) {
  const n = clean(units);
  const k = Number(perPack || 0);
  const unit = baseLabel === "u" || baseLabel === "det" || baseLabel === "suelta(s)" ? baseLabel : baseUnitShort(baseLabel);
  if (!(k > 1)) return `${fmtQty(n)} ${unit}`;
  const abs = Math.abs(n);
  const packs = Math.floor(abs / k + 1e-9);
  const rest = clean(abs - packs * k);
  const parts = [];
  if (packs) parts.push(`${fmtQty(packs)} ${packs === 1 ? word[0] : word[1]}`);
  if (rest > 0 || !packs) parts.push(`${fmtQty(rest)} ${unit}`);
  return (n < 0 ? "-" : "") + parts.join(" + ");
}

// true si la cantidad son cajas completas (sin resto).
export const isWholePacks = (units, perPack) => {
  const k = Number(perPack || 0);
  return !(k > 1) || Number.isInteger(clean(Number(units || 0) / k));
};

// "2 kits", "1 kit + 3 u", "120 det" (menos de un kit). null si no aplica (sin kit o en 0).
export function kitEquivalence(units, perKit, baseLabel = "det") {
  const n = Number(units || 0);
  const k = Number(perKit || 0);
  if (!(k > 1) || !(n > 0)) return null;
  const kits = Math.floor(n / k + 1e-9);
  const rest = Math.round((n - kits * k) * 1000) / 1000;
  if (!kits) return null; // menos de un kit: el numero ya se lee solo
  const parts = [`${nf(kits)} ${kits === 1 ? "kit" : "kits"}`];
  if (rest > 0) parts.push(`${nf(rest)} ${baseUnitShort(baseLabel)}`);
  return parts.join(" + ");
}

// Linea gris bajo un numero: "= 2 kits".
export const UnitEq = ({ units, perKit, baseLabel, className = "" }) => {
  const text = kitEquivalence(units, perKit, baseLabel);
  return text ? <div className={`font-sans text-xs font-normal text-warm-ash ${className}`}>= {text}</div> : null;
};

// Rotulo del item: "Kit = 300 det" o, sin kit, "en det".
export const KitSize = ({ perKit, baseLabel, className = "" }) => {
  const k = Number(perKit || 0);
  const unit = baseUnitShort(baseLabel);
  return (
    <span className={`text-xs text-warm-ash ${className}`}>
      {k > 1 ? `Kit = ${nf(k)} ${unit}` : `Cantidades en ${unit === "u" ? "unidades" : "det"}`}
    </span>
  );
};
