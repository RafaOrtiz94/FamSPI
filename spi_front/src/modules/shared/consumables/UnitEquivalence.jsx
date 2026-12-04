import React from "react";

// Las cantidades del expediente estan en la unidad base del producto: determinaciones (reactivos)
// o unidades (frascos, piezas). Estas piezas dicen que es cada numero y cuantos kits representa.
const nf = (value) => Number(value || 0).toLocaleString("es-EC", { maximumFractionDigits: 2 });

export const baseUnitShort = (label) => (label === "unidades" ? "u" : "det");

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
