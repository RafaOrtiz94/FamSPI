import React, { useEffect, useState } from "react";
import { FiAlertCircle, FiCheckCircle, FiLink, FiLoader, FiRefreshCw } from "react-icons/fi";
import { listErpDispatches } from "../../../../../core/api/consumableFilesApi";
import { fmtQty } from "../../../consumables/UnitEquivalence";

const fmt = fmtQty;
const fmtDate = (v) => (v ? new Date(v).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" }) : "—");
const WARN = /Excedente|no esta en|sin enlace|equivalencia|Varios|no tiene|No se pudo|despues del egreso|se reparte/i;
export const SILVER_FRESH_MS = 30 * 60 * 1000;

/** Egresos de Oracle Silver del cliente del pedido, para vincular uno en vez de digitarlo (ADR-005 fase 2). */
const splitLabel = (d, orderId) => {
  const split = (d.match_candidates || []).find((c) => c.split && c.order_ids?.map(Number).includes(Number(orderId)));
  return split ? `Repartir entre los pedidos ${split.order_numbers.map((n) => `#${n}`).join(" y ")}` : null;
};

const SilverDispatchPicker = ({ orderId, busy, onLink, onSync }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setError("");
    listErpDispatches(null, orderId)
      .then((res) => {
        if (!alive) return;
        setData(res);
        onSync?.(res.sync ? Date.now() - new Date(res.sync.synced_at).getTime() < SILVER_FRESH_MS : false);
      })
      .catch(() => { if (alive) { setError("No se pudieron cargar los egresos de Silver."); onSync?.(false); } });
    return () => { alive = false; };
  }, [orderId, reload, onSync]);

  const items = (data?.items || []).slice().sort((a, b) => (Number(b.match_order_id === orderId) - Number(a.match_order_id === orderId)));

  return (
    <section className="space-y-3 rounded-2xl border border-sky-100 bg-sky-50/60 p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-900">Egresos de Silver de este cliente</p>
          <p className="text-xs text-slate-600">
            Elige el egreso que registraste en Silver: número, fecha, factura, cantidades y lotes se toman de allí.
            {data?.sync ? ` Última sincronización: ${fmtDate(data.sync.synced_at)}` : " Silver aún no sincroniza."}
          </p>
        </div>
        <button type="button" onClick={() => setReload((n) => n + 1)} className="inline-flex min-h-10 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          <FiRefreshCw size={14} /> Actualizar
        </button>
      </div>
      {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {!data && !error ? (
        <p className="flex items-center gap-2 text-sm text-slate-600"><FiLoader className="animate-spin" size={14} /> Buscando egresos en Silver...</p>
      ) : !items.length && !error ? (
        <p className="text-sm text-slate-600">No hay egresos de Silver sin vincular para este cliente. Si acabas de registrarlo, espera unos minutos (Silver sincroniza cada 5) y pulsa Actualizar.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((d) => (
            <li key={d.id} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{d.number} <span className="font-normal text-slate-600">· {fmtDate(d.date)} · {d.transaction_label}{d.invoice_number ? ` · Factura ${d.invoice_number}` : ""}</span></p>
                  {d.observation && <p className="text-xs italic text-slate-600">“{d.observation}”</p>}
                  <p className="mt-1 text-xs text-slate-700">
                    {d.lines.map((l) => `${l.name || l.product_code}: ${fmt(l.quantity)} ${l.unit || ""}${l.lot ? ` (lote ${l.lot})` : ""}`).join(" · ")}
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {(d.match_reasons || []).map((r) => (
                      <li key={r} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${WARN.test(r) ? "border-amber-200 bg-amber-50 text-amber-800" : "border-sky-100 bg-white text-slate-700"}`}>
                        {WARN.test(r) ? <FiAlertCircle size={12} aria-hidden="true" /> : <FiCheckCircle size={12} aria-hidden="true" />} {r}
                      </li>
                    ))}
                  </ul>
                </div>
                <button type="button" disabled={busy} onClick={() => onLink(d)}
                  className="inline-flex min-h-10 shrink-0 items-center gap-2 self-start rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-50">
                  {busy ? <FiLoader className="animate-spin" size={14} /> : <FiLink size={14} />} {splitLabel(d, orderId) || "Vincular este egreso"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default SilverDispatchPicker;
