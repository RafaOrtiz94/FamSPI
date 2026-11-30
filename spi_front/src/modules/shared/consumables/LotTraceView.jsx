import React, { useState } from "react";
import { FiLoader, FiSearch } from "react-icons/fi";
import { Link } from "react-router-dom";
import { searchConsumableDispatchesByLot } from "../../../core/api/consumableFilesApi";
import ConsumableEmptyState from "./ConsumableVisuals";

const fmt = (value) => Number(value || 0).toLocaleString("es-EC", { maximumFractionDigits: 3 });
const fmtDay = (value) => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("es-EC") : "—");

/** Busqueda inversa lote -> clientes/egresos (retiros de producto, reclamos de calidad). */
const LotTraceView = () => {
  const [lot, setLot] = useState("");
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const search = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      setRows(await searchConsumableDispatchesByLot(lot.trim()));
    } catch (searchError) {
      setError(searchError?.response?.data?.message || "No se pudo buscar el lote");
    } finally {
      setLoading(false);
    }
  };

  const clients = rows ? new Set(rows.map((row) => row.client_name || row.file_id)).size : 0;

  return (
    <section className="rounded-2xl border border-soft-border bg-white p-5 shadow-ambient">
      <h3 className="text-base font-semibold text-ink-slate">Trazabilidad de lotes</h3>
      <p className="mt-1 text-sm text-warm-ash">Encuentra a que clientes y en que egresos salio un lote.</p>
      <form onSubmit={search} className="mt-4 flex flex-wrap gap-2">
        <label className="relative block w-full sm:w-72">
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-warm-ash" size={14} />
          <input
            value={lot}
            onChange={(e) => setLot(e.target.value)}
            placeholder="Numero de lote (min. 3 caracteres)"
            aria-label="Numero de lote"
            className="min-h-11 w-full rounded-xl border border-slate-300 pl-9 pr-3 font-mono text-sm focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20"
          />
        </label>
        <button type="submit" disabled={loading || lot.trim().length < 3} className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white disabled:opacity-50">
          {loading && <FiLoader className="animate-spin" size={14} />} Buscar
        </button>
      </form>
      {error && <p className="mt-3 text-sm text-alert-red">{error}</p>}
      {!rows && !error && (
        <ConsumableEmptyState compact variant="search" title="Rastrea un lote" hint="Escribe el numero de lote para ver a que clientes llego, con egreso y fecha. Util ante un retiro de producto." />
      )}
      {rows && (
        <div className="mt-4">
          <p className="text-sm text-ink-slate"><strong>{rows.length}</strong> despacho(s) · <strong>{clients}</strong> cliente(s)</p>
          {rows.length === 0 && (
            <ConsumableEmptyState compact variant="search" title="Ningun despacho con ese lote" hint="Revisa que el lote este bien escrito; se busca tal como se registro al despachar." />
          )}
          {rows.length > 0 && (
            <div className="mt-2 overflow-x-auto rounded-2xl border border-soft-border">
              <table className="min-w-full text-sm">
                <thead className="bg-paper-white text-left text-warm-ash">
                  <tr>
                    {["Lote", "Vence", "Item", "Cliente / expediente", "Egreso", "Envio", "Unidades"].map((h) => (
                      <th key={h} className="px-3 py-2 font-semibold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-soft-border">
                  {rows.map((row, index) => (
                    <tr key={`${row.order_id}-${row.lot}-${index}`}>
                      <td className="px-3 py-2 font-mono">{row.lot}</td>
                      <td className="px-3 py-2">{fmtDay(row.lot_expires_at)}</td>
                      <td className="px-3 py-2">{row.item_name}</td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-ink-slate">{row.client_name || "Sin cliente"}</div>
                        <Link to={`?tab=files&file=${row.file_id}`} className="text-xs text-action-blue hover:underline">{row.process_name} · pedido #{row.order_id}</Link>
                      </td>
                      <td className="px-3 py-2 font-mono">{row.egreso_number || "—"}</td>
                      <td className="px-3 py-2">{fmtDay(row.dispatch_date)}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmt(row.sent_units)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default LotTraceView;
