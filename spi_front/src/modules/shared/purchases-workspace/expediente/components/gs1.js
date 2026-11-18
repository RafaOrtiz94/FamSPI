// Parser minimo de codigos GS1 (DataMatrix/GS1-128 de reactivos): (01) GTIN, (17) vencimiento AAMMDD,
// (10) lote, (21) serie. Acepta formato con parentesis o crudo con separador GS (\x1d) / FNC1.
const FIXED = { "01": 14, "11": 6, "17": 6 };
const VARIABLE = new Set(["10", "21"]);

const toIsoExpiry = (yymmdd) => {
  const yy = Number(yymmdd.slice(0, 2));
  const mm = Number(yymmdd.slice(2, 4));
  let dd = Number(yymmdd.slice(4, 6));
  if (!mm || mm > 12) return null;
  const year = 2000 + yy;
  if (!dd) dd = new Date(Date.UTC(year, mm, 0)).getUTCDate(); // DD=00 -> ultimo dia del mes
  return `${year}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
};

export function parseGs1(raw) {
  const original = String(raw || "").trim();
  const hasPrefix = /^\](d2|C1|Q3)/.test(original);
  const text = original.replace(/^\](d2|C1|Q3)/, "");
  if (!text) return null;
  const fields = {};
  if (text.includes("(")) {
    const re = /\((\d{2})\)([^(]*)/g;
    let match;
    while ((match = re.exec(text))) fields[match[1]] = match[2].trim();
  } else {
    // Crudo solo si es inequivoco: prefijo de simbologia, separador GS o GTIN al inicio.
    // Asi un lote escrito a mano que empiece con "10" no se reinterpreta.
    if (!(hasPrefix || text.includes("\x1d") || /^01\d{14}/.test(text))) return null;
    let i = 0;
    while (i < text.length) {
      const ai = text.slice(i, i + 2);
      i += 2;
      if (FIXED[ai]) {
        fields[ai] = text.slice(i, i + FIXED[ai]);
        i += FIXED[ai];
      } else if (VARIABLE.has(ai)) {
        const end = text.indexOf("\x1d", i);
        fields[ai] = text.slice(i, end === -1 ? undefined : end);
        i = end === -1 ? text.length : end + 1;
      } else {
        return null; // AI no soportado: no se adivina
      }
    }
  }
  if (!fields["10"] && !fields["17"] && !fields["01"]) return null;
  return {
    gtin: fields["01"] || null,
    lot: fields["10"] || null,
    expires: fields["17"] ? toIsoExpiry(fields["17"]) : null,
    serial: fields["21"] || null,
  };
}
