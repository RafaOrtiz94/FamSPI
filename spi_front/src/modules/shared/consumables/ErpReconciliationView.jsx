import React, { useEffect, useState } from "react";
import { FiAlertCircle, FiCheckCircle, FiLoader } from "react-icons/fi";
import { Link } from "react-router-dom";
import { getErpReconciliation } from "../../../core/api/consumableFilesApi";
import { EmptyIllustrated } from "../../../core/ui/components/PageKit";
import { fmtQty } from "./UnitEquivalence";

const fmt = fmtQty;
const thisMonth = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 7);

/** Conciliacion mensual por cliente: lo que salio en Silver frente a lo registrado como egreso en SPI (ADR-005 fase 3). */
const ErpReconciliationView = () => {
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    getErpReconciliation(month)
      .then((res) => { if (alive) setData(res); })
      .catch(() => { if (alive) setError("No se pudo cargar la conciliación. Intenta de nuevo."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [month]);

  const items = data?.items || [];
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <p className="text-sm text-slate-600">Por cliente: unidades que salieron en Silver (egresos vigentes a clientes) frente a las registradas como egreso en SPI. Una diferencia positiva es material que salió en Silver y falta en SPI; negativa, egresos de SPI que Silver no respalda.</p>
        <label className="flex shrink-0 flex-col gap-1 text-xs font-medium text-slate-700">
          Mes
          <input type="month" value={month} max={thisMonth()} onChange={(e) => setMonth(e.target.value || thisMonth())}
            className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm" />
        </label>
      </div>
      <label className="inline-flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="h-4 w-4" /> Ver también los productos que cuadran
      </label>
      {error && <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-slate-600"><FiLoader className="animate-spin" size={14} /> Calculando...</p>
      ) : error ? null : !items.length ? (
        <EmptyIllustrated icon={FiCheckCircle} tone="sky" title="Sin movimientos en el mes" description="No hay egresos de Silver ni de SPI para clientes con expediente en este mes." />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((c) => {
            const rows = showAll ? c.products : c.products.filter((p) => Math.abs(p.diff) > 0.0005 || p.unresolved);
            return (
              <li key={c.ruc} className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-slate-900">{c.client_name || `RUC ${c.ruc}`}</p>
                    <p className="text-xs text-slate-600">
                      {c.files.map((f, i) => (
                        <React.Fragment key={f.id}>{i > 0 ? " · " : ""}<Link className="text-blue-700 hover:underline" to={`/dashboard/purchases/workspace/consumibles?tab=files&file=${f.id}`}>{f.name}</Link></React.Fragment>
                      ))}
                    </p>
                  </div>
                  <span className={`inline-flex w-fit items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${c.differences ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
                    {c.differences ? <FiAlertCircle size={12} aria-hidden="true" /> : <FiCheckCircle size={12} aria-hidden="true" />}
                    {c.differences ? `${c.differences} producto(s) con diferencia` : "Cuadra"}
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-700">
                  Silver: {c.silver_docs} egreso(s) · {c.linked} vinculado(s) · {c.pending} por revisar{c.ignored ? ` · ${c.ignored} no corresponden` : ""}
                  {" "}| SPI: {c.spi_egresos} egreso(s){c.spi_manual ? ` · ${c.spi_manual} a mano (sin Silver)` : ""}
                </p>
                {rows.length > 0 && (
                  <ul className="mt-3 flex flex-col divide-y divide-slate-100 rounded-xl border border-slate-100 sm:hidden">
                    {rows.map((p) => (
                      <li key={p.root_id ?? "none"} className="px-3 py-2 text-sm">
                        <p className="text-slate-800">{p.name}{p.code ? <span className="ml-1 font-mono text-xs text-slate-600">{p.code}</span> : null}</p>
                        <p className="mt-1 text-xs tabular-nums text-slate-600">
                          Silver {fmt(p.silver_units)} · SPI {fmt(p.spi_units)} ·{" "}
                          <span className={`font-semibold ${Math.abs(p.diff) > 0.0005 ? "text-amber-700" : "text-emerald-700"}`}>Diferencia {p.diff > 0 ? "+" : ""}{fmt(p.diff)}</span>
                        </p>
                        {p.unresolved ? <p className="text-xs text-amber-700">{p.unresolved} línea(s) de Silver sin equivalencia</p> : null}
                      </li>
                    ))}
                  </ul>
                )}
                {rows.length > 0 && (
                  <div className="mt-3 hidden overflow-x-auto rounded-xl border border-slate-100 sm:block">
                    <table className="w-full min-w-[320px] text-sm">
                      <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                        <tr><th className="px-2 py-2 text-left sm:px-3">Producto</th><th className="px-2 py-2 text-right sm:px-3">Silver</th><th className="px-2 py-2 text-right sm:px-3">SPI</th><th className="px-2 py-2 text-right sm:px-3">Diferencia</th></tr>
                      </thead>
                      <tbody>
                        {rows.map((p) => (
                          <tr key={p.root_id ?? "none"} className="border-t border-slate-100">
                            <td className="px-2 py-2 sm:px-3">{p.name}{p.code ? <span className="ml-1 font-mono text-xs text-slate-600">{p.code}</span> : null}{p.unresolved ? <span className="block text-xs text-amber-700">{p.unresolved} línea(s) de Silver sin equivalencia</span> : null}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right sm:px-3 tabular-nums">{fmt(p.silver_units)}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right sm:px-3 tabular-nums">{fmt(p.spi_units)}</td>
                            <td className={`whitespace-nowrap px-2 py-2 text-right sm:px-3 font-semibold tabular-nums ${Math.abs(p.diff) > 0.0005 ? "text-amber-700" : "text-emerald-700"}`}>{p.diff > 0 ? "+" : ""}{fmt(p.diff)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default ErpReconciliationView;
