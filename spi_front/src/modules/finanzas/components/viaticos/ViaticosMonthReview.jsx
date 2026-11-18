import React, { useEffect, useState } from "react";
import { FiAlertTriangle, FiCheckCircle, FiClock, FiHelpCircle, FiMinusCircle } from "react-icons/fi";
import { getViaticosMonthReview } from "../../../../core/api/viaticosApi";
import { SURFACE, toMoney, fmtDate, fmtDeadline } from "./viaticosShared";

// Antes del envio semanal (domingo 23:59): resumen del mes y posibles facturas faltantes,
// sobrantes o por confirmar (backend: buildMonthReview).

const ITEM_META = {
  faltante: { icon: FiAlertTriangle, tone: "text-fam-warning", label: "Posible faltante" },
  sobrante: { icon: FiMinusCircle, tone: "text-fam-danger", label: "Posible sobrante" },
  confirmar: { icon: FiHelpCircle, tone: "text-fam-action", label: "Por confirmar" },
};

// allowanceIds: si se pasa (pestana de una semana), solo se listan los avisos de esas salidas.
export default function ViaticosMonthReview({ month, stepLabel, completionDeadline, refreshKey, allowanceIds = null }) {
  const [review, setReview] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getViaticosMonthReview(month)
      .then((data) => { if (!cancelled) setReview(data); })
      .catch(() => { if (!cancelled) setReview(null); });
    return () => { cancelled = true; };
  }, [month, refreshKey]);

  if (!review || !review.exits || !["declarar", "por_completar"].includes(stepLabel)) return null;

  const scopeIds = allowanceIds ? new Set(allowanceIds.map(String)) : null;
  const items = scopeIds ? review.items.filter((item) => scopeIds.has(String(item.allowance_id))) : review.items;
  const when = completionDeadline
    ? `Envia cada semana: el plazo vence el ${fmtDeadline(completionDeadline)} a las 23:59. Lo que no se envie a tiempo ya no se puede declarar.`
    : "Envia cada semana hasta el domingo 23:59; lo que no se envie a tiempo ya no se puede declarar.";

  return (
    <section className={`${SURFACE} overflow-hidden`}>
      <div className="flex flex-col gap-1 border-b border-fam-border px-5 py-4">
        <div className="flex items-center gap-2">
          <FiClock size={14} className="text-fam-muted" />
          <p className="text-sm font-semibold text-fam-text">Antes del envio</p>
        </div>
        <p className="text-xs text-fam-muted">{when}</p>
        <p className="mt-1 font-mono text-xs text-fam-text">
          {scopeIds ? "Mes: " : ""}{review.exits} salida(s) · {review.km_total} km = {toMoney(review.km_amount)} · {review.invoices} factura(s) por {toMoney(review.invoices_total)}
        </p>
      </div>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 px-5 py-3 text-xs text-fam-success"><FiCheckCircle size={13} /> No encontramos facturas faltantes ni sobrantes.</p>
      ) : (
        <ul className="divide-y divide-fam-border">
          {items.map((item, index) => {
            const meta = ITEM_META[item.type] || ITEM_META.confirmar;
            const Icon = meta.icon;
            return (
              <li key={`${item.type}-${item.allowance_id || "x"}-${index}`} className="flex items-start gap-2 px-5 py-2.5 text-xs">
                <Icon size={13} className={`mt-0.5 shrink-0 ${meta.tone}`} />
                <span><span className={`font-semibold ${meta.tone}`}>{meta.label}:</span> <span className="text-fam-text">{item.text}</span></span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
