import React, { useMemo, useState } from "react";
import { FiAlertTriangle, FiCheck, FiDownload, FiLoader, FiPieChart, FiSearch } from "react-icons/fi";

const fmt = (value) => Number(value || 0).toLocaleString("es-EC", { maximumFractionDigits: 3 });

const STATUS = {
  ok: { label: "En rango", chip: "bg-slate-100 text-slate-600" },
  alerta: { label: "≥ 80 % usado", chip: "bg-amber-100 text-amber-800" },
  agotado: { label: "Saldo agotado", chip: "bg-red-100 text-red-700" },
};

const FILTERS = [
  { id: "all", label: "Todos" },
  { id: "alerta", label: "En alerta" },
  { id: "agotado", label: "Agotados" },
  { id: "pending", label: "Por enviar" },
];

const money = (value) => Number(value || 0).toLocaleString("es-EC", { style: "currency", currency: "USD" });

// Carga de precio contractual (solo jefe_operaciones). El valor ya despachado no cambia.
const PriceEditor = ({ row, onSetPrice }) => {
  const [value, setValue] = useState(row.unit_price ?? "");
  const [saving, setSaving] = useState(false);
  const dirty = String(value) !== String(row.unit_price ?? "") && value !== "";
  const save = async () => {
    setSaving(true);
    try {
      await onSetPrice(row.file_line_id, Number(value));
    } finally {
      setSaving(false);
    }
  };
  return (
    <span className="inline-flex items-center gap-1">
      <input
        type="number"
        min="0"
        step="0.01"
        value={value}
        placeholder="Sin precio"
        onChange={(e) => setValue(e.target.value)}
        className="h-7 w-24 rounded-lg border border-slate-300 px-2 text-right font-mono text-xs focus:border-action-blue focus:outline-none"
      />
      {dirty && (
        <button type="button" onClick={save} disabled={saving} className="rounded-lg bg-action-blue p-1 text-white disabled:opacity-60" aria-label="Guardar precio">
          {saving ? <FiLoader className="animate-spin" size={12} /> : <FiCheck size={12} />}
        </button>
      )}
    </span>
  );
};

const pct = (part, total) => (total > 0 ? Math.min(100, (part / total) * 100) : 0);

/**
 * Control de consumo por item (solo lectura): maximo contratado vs pedido, enviado y saldo.
 * Reemplaza el seguimiento por colores del Sheets de Logistica.
 */
const ConsumableControlPanel = ({ control = [], onExport, canEditPrice = false, onSetPrice }) => {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [exporting, setExporting] = useState(false);

  const counts = useMemo(() => ({
    all: control.length,
    alerta: control.filter((row) => row.status === "alerta").length,
    agotado: control.filter((row) => row.status === "agotado").length,
    pending: control.filter((row) => row.pending_dispatch_units > 0).length,
    noPrice: control.filter((row) => row.price_status !== "con_precio" && row.dispatched_units > 0).length,
  }), [control]);
  const totalValue = useMemo(() => control.reduce((sum, row) => sum + Number(row.dispatched_value || 0), 0), [control]);

  const groups = useMemo(() => {
    const term = query.trim().toLowerCase();
    const visible = control.filter((row) => {
      if (filter === "pending" && !(row.pending_dispatch_units > 0)) return false;
      if (["alerta", "agotado"].includes(filter) && row.status !== filter) return false;
      return !term || String(row.item_name || "").toLowerCase().includes(term);
    });
    const map = new Map();
    visible.forEach((row) => {
      const key = row.section_label || "Sin area";
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    });
    return Array.from(map.entries());
  }, [control, filter, query]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await onExport();
    } finally {
      setExporting(false);
    }
  };

  if (!control.length) return null;

  return (
    <section className="rounded-2xl border border-soft-border bg-white p-5 shadow-ambient">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <FiPieChart className="text-action-blue" size={16} />
            <h4 className="text-base font-semibold text-ink-slate">Control de consumo</h4>
          </div>
          <p className="mt-1 text-sm text-warm-ash">Maximo contratado frente a lo pedido, enviado y saldo libre por item.</p>
          <p className="mt-2 text-sm text-ink-slate">
            Valor enviado: <strong className="font-mono">{money(totalValue)}</strong>
            {counts.noPrice > 0 && <span className="ml-2 text-xs text-caution-amber">{counts.noPrice} item(s) enviados sin precio</span>}
          </p>
        </div>
        <button
          type="button"
          onClick={handleExport}
          disabled={exporting}
          className="inline-flex min-h-10 items-center gap-2 rounded-2xl border border-soft-border px-4 text-xs font-semibold text-ink-slate hover:bg-paper-white disabled:opacity-60"
        >
          {exporting ? <FiLoader className="animate-spin" size={13} /> : <FiDownload size={13} />}
          Exportar Excel
        </button>
      </div>

      {(counts.alerta > 0 || counts.agotado > 0) && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <FiAlertTriangle className="mt-0.5 shrink-0" size={14} />
          <span>
            {counts.agotado > 0 && <><strong>{counts.agotado}</strong> item(s) sin saldo. </>}
            {counts.alerta > 0 && <><strong>{counts.alerta}</strong> item(s) sobre el 80 % del maximo.</>}
          </span>
        </div>
      )}

      <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`min-h-9 rounded-full px-3 text-xs font-semibold transition ${filter === item.id ? "bg-action-blue text-white" : "bg-paper-white text-ink-slate hover:bg-slate-100"}`}
            >
              {item.label} <span className="opacity-70">{counts[item.id]}</span>
            </button>
          ))}
        </div>
        <label className="relative block lg:w-64">
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-warm-ash" size={14} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar item"
            className="min-h-10 w-full rounded-xl border border-slate-300 pl-9 pr-3 text-sm focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20"
          />
        </label>
      </div>

      <div className="mt-3 flex flex-wrap gap-4 text-[11px] text-warm-ash">
        <span className="flex items-center gap-1"><i className="h-2 w-3 rounded-sm bg-teal-500" /> Enviado</span>
        <span className="flex items-center gap-1"><i className="h-2 w-3 rounded-sm bg-amber-400" /> Pedido por enviar</span>
        <span className="flex items-center gap-1"><i className="h-2 w-3 rounded-sm bg-slate-200" /> Saldo libre</span>
      </div>

      <div className="mt-4 space-y-5">
        {!groups.length && <p className="text-sm text-warm-ash">Ningun item coincide con el filtro.</p>}
        {groups.map(([area, rows]) => (
          <div key={area}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-warm-ash">{area}</p>
            <ul className="divide-y divide-soft-border rounded-2xl border border-soft-border">
              {rows.map((row) => {
                const base = Math.max(row.max_units, row.ordered_units, 1);
                const sentPct = pct(row.dispatched_units, base);
                const pendingPct = pct(Math.max(0, row.ordered_units - row.dispatched_units), base);
                const status = STATUS[row.status] || STATUS.ok;
                return (
                  <li key={row.file_line_id} className="px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink-slate">{row.item_name}</p>
                        <p className="text-xs text-warm-ash">{row.item_type}</p>
                      </div>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.chip}`}>
                        {status.label} · {fmt(row.usage_pct)} %
                      </span>
                    </div>
                    <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-slate-200" title={`Enviado ${fmt(row.dispatched_units)} / Pedido ${fmt(row.ordered_units)} / Maximo ${fmt(row.max_units)}`}>
                      <div className="bg-teal-500" style={{ width: `${sentPct}%` }} />
                      <div className="bg-amber-400" style={{ width: `${pendingPct}%` }} />
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-7">
                      <div><dt className="text-warm-ash">Maximo</dt><dd className="font-mono text-ink-slate">{fmt(row.max_units)}</dd></div>
                      <div><dt className="text-warm-ash">Pedido</dt><dd className="font-mono text-ink-slate">{fmt(row.ordered_units)}{row.extra_units > 0 && <span className="text-alert-red"> (+{fmt(row.extra_units)} extra)</span>}</dd></div>
                      <div><dt className="text-warm-ash">Enviado</dt><dd className="font-mono text-teal-700">{fmt(row.dispatched_units)}</dd></div>
                      <div><dt className="text-warm-ash">Por enviar</dt><dd className="font-mono text-caution-amber">{fmt(row.pending_dispatch_units)}</dd></div>
                      <div><dt className="text-warm-ash">Saldo libre</dt><dd className={`font-mono ${row.available_units > 0 ? "text-operative-green" : "text-alert-red"}`}>{fmt(row.available_units)}</dd></div>
                      <div>
                        <dt className="text-warm-ash">Precio unit.</dt>
                        <dd className="font-mono text-ink-slate">
                          {canEditPrice ? <PriceEditor row={row} onSetPrice={onSetPrice} /> : (row.unit_price !== null ? money(row.unit_price) : <span className="text-caution-amber">Sin precio</span>)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-warm-ash">Valor enviado</dt>
                        <dd className="font-mono text-ink-slate">
                          {money(row.dispatched_value)}
                          {row.unpriced_dispatched_units > 0 && <span className="block text-[10px] text-caution-amber">{fmt(row.unpriced_dispatched_units)} ud sin precio</span>}
                        </dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
};

export default ConsumableControlPanel;
