// Estados del día libre por cumpleaños en español (vista del colaborador y de Talento Humano).
export const CUMPLE_ESTADOS = {
  sin_fecha_nacimiento: { label: "Falta fecha de nacimiento", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  qr_generated: { label: "Falta subir la coordinación", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  evidence_uploaded: { label: "Listo para elegir el día", cls: "bg-blue-50 text-blue-700 border-blue-200" },
  redeemed: { label: "Día libre registrado", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  expired: { label: "Vencido sin usar", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  cancelled: { label: "Anulado", cls: "bg-slate-100 text-slate-600 border-slate-200" },
};

export const fmtCumple = (d) => {
  if (!d) return "—";
  const date = new Date(`${String(d).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? String(d)
    : date.toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" });
};
