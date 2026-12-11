import React, { useEffect, useState } from "react";
import { FiLink, FiLoader, FiSearch } from "react-icons/fi";
import Modal from "../../../../../core/ui/components/Modal";
import { searchConsumableCatalog } from "../../../../../core/api/consumableFilesApi";

const INPUT = "min-h-11 w-full rounded-xl border border-slate-300 pl-9 pr-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20";
const TYPE_LABEL = { reactivo: "Reactivo", calibrador: "Calibrador", control: "Control", material: "Material", consumible: "Consumible" };

/**
 * Enlazar con el catalogo un item escrito a mano (jefe de operaciones). Con el enlace el item muestra su codigo
 * Roche/ERP y el stock de bodega de Silver. No cambia el maximo, las unidades ni los pedidos.
 */
const LinkCatalogModal = ({ row, onClose, onLink }) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(null);

  useEffect(() => {
    if (!row) return;
    setQuery(row.item_name || "");
    setError("");
    setSaving(null);
  }, [row]);

  useEffect(() => {
    if (!row) return undefined;
    const term = query.trim();
    if (term.length < 2) { setResults([]); return undefined; }
    let alive = true;
    setResults(null);
    const timer = setTimeout(() => {
      searchConsumableCatalog({ q: term, limit: 30 })
        .then((data) => alive && setResults(data))
        .catch(() => alive && (setResults([]), setError("No se pudo buscar en el catalogo. Intenta de nuevo.")));
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, row]);

  const choose = async (item) => {
    setSaving(item.id);
    setError("");
    try {
      await onLink(row, item);
      onClose();
    } catch (linkError) {
      setError(linkError?.response?.data?.message || "No se pudo enlazar el item. Intenta de nuevo.");
      setSaving(null);
    }
  };

  return (
    <Modal open={!!row} onClose={onClose} title={row ? `Enlazar con el catalogo · ${row.item_name}` : ""} maxWidth="max-w-2xl">
      {row && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Este item se escribio a mano y no tiene codigo. Elige el producto del catalogo que corresponde: desde ahi se
            muestra su codigo Roche/ERP y el stock de bodega. El maximo, las unidades y los pedidos no cambian.
          </p>
          <label className="relative block">
            <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-warm-ash" size={14} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por nombre o codigo" className={INPUT} autoFocus />
          </label>
          {error && <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
          <ul className="max-h-[50vh] divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200">
            {results === null && [0, 1, 2].map((i) => <li key={i} className="m-3 h-10 animate-pulse rounded-xl bg-slate-100" />)}
            {results?.length === 0 && (
              <li className="px-4 py-6 text-center text-sm text-slate-600">
                {query.trim().length < 2 ? "Escribe al menos 2 letras." : "Sin coincidencias. Prueba con otra palabra o con el codigo; si el producto no existe, primero hay que crearlo en el catalogo."}
              </li>
            )}
            {results?.map((item) => (
              <li key={item.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink-slate">{item.name}</p>
                  <p className="text-xs text-slate-600">
                    {item.supplier_code ? <span className="font-mono">{item.supplier_code}</span> : "sin codigo"} · {TYPE_LABEL[item.type] || item.type}
                    {item.units_per_kit ? ` · ${item.units_per_kit} por kit` : ""}
                  </p>
                </div>
                <button type="button" disabled={saving !== null} onClick={() => choose(item)}
                  className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-50 sm:min-h-9">
                  {saving === item.id ? <FiLoader className="animate-spin" size={14} /> : <FiLink size={14} />}
                  {saving === item.id ? "Enlazando…" : "Enlazar"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
};

export default LinkCatalogModal;
