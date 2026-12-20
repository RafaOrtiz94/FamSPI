import React, { useEffect, useMemo, useState } from "react";
import { getStockByCatalog } from "../../../../../core/api/productInventoryApi";
import { KitSize, UnitEq, fmtQty, packText } from "../../../consumables/UnitEquivalence";
import { FiAlertTriangle, FiCheck, FiDownload, FiLoader, FiPieChart, FiSearch } from "react-icons/fi";

const fmt = fmtQty;

const STATUS = {
  ok: { label: "En rango", chip: "bg-slate-100 text-slate-600" },
  alerta: { label: "≥ 80 % del maximo", chip: "bg-amber-100 text-amber-800" },
  agotado: { label: "Maximo agotado", chip: "bg-red-100 text-red-700" },
};

const FILTERS = [
  { id: "all", label: "Todos" },
  { id: "alerta", label: "En alerta" },
  { id: "agotado", label: "Agotados" },
  { id: "pending", label: "Con pedidos sin enviar" },
  { id: "quiebre", label: "Quiebre proyectado" },
];

const fmtDay = (value) => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("es-EC") : "");

// Proyeccion con el ritmo real de despacho (backend: consumableTrace.projectConsumption).
const ForecastLine = ({ forecast }) => {
  if (!forecast) return null;
  const gap = Math.abs(Number(forecast.projected_gap_units || 0));
  return (
    <p className={`mt-2 text-[11px] ${forecast.projection === "quiebre" ? "font-semibold text-alert-red" : forecast.projection === "sobrante" ? "text-caution-amber" : "text-warm-ash"}`}>
      Ritmo {fmt(forecast.monthly_pace)}/mes · se agota aprox. {fmtDay(forecast.projected_depletion_date)}
      {forecast.projection === "quiebre" && ` · faltarian ~${fmt(gap)} antes del fin del contrato`}
      {forecast.projection === "sobrante" && ` · sobrarian ~${fmt(gap)} al fin del contrato`}
    </p>
  );
};

// Plazo del contrato: base de la proyeccion (sin inicio se usa la fecha de registro).
export const ContractTerm = ({ start, end, canEdit, onSave }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ start: start || "", end: end || "" });
  const [saving, setSaving] = useState(false);
  const invalid = draft.start && draft.end && draft.end < draft.start;
  if (!editing) {
    return (
      <p className="mt-2 text-sm text-ink-slate">
        Plazo del contrato: <strong>{start ? fmtDay(start) : "sin inicio"}</strong> – <strong>{end ? fmtDay(end) : "sin fin"}</strong>
        {canEdit && (
          <button type="button" onClick={() => { setDraft({ start: start || "", end: end || "" }); setEditing(true); }} className="ml-2 text-xs font-semibold text-action-blue hover:underline">
            Editar
          </button>
        )}
      </p>
    );
  }
  const save = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-warm-ash">Plazo:</span>
      <input type="date" aria-label="Inicio del contrato" value={draft.start} onChange={(e) => setDraft((p) => ({ ...p, start: e.target.value }))} className="min-h-9 rounded-lg border border-slate-300 px-2 text-xs" />
      <span>–</span>
      <input type="date" aria-label="Fin del contrato" value={draft.end} onChange={(e) => setDraft((p) => ({ ...p, end: e.target.value }))} className="min-h-9 rounded-lg border border-slate-300 px-2 text-xs" />
      <button type="button" disabled={saving || invalid} onClick={save} className="min-h-9 rounded-lg bg-action-blue px-3 text-xs font-semibold text-white disabled:opacity-50">Guardar</button>
      <button type="button" onClick={() => setEditing(false)} className="min-h-9 rounded-lg border border-soft-border px-3 text-xs">Cancelar</button>
      {invalid && <span className="text-xs text-alert-red">El fin no puede ser anterior al inicio</span>}
    </div>
  );
};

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
    <span className="flex w-full max-w-[8rem] items-center gap-1">
      <input
        type="number"
        min="0"
        step="0.01"
        value={value}
        placeholder="Sin precio"
        onChange={(e) => setValue(e.target.value)}
        className="h-7 w-full min-w-0 rounded-lg border border-slate-300 px-2 text-right font-mono text-xs focus:border-action-blue focus:outline-none"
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
// Existencia de bodega y lo que queda despues de enviar lo pedido de este expediente (en empaques).
const LINK_BTN = "mt-1 flex w-fit min-h-10 items-center gap-1 rounded-lg border border-sky-200 bg-white px-2 font-sans text-xs font-semibold text-action-blue hover:bg-sky-50 sm:min-h-8";

const BodegaStock = ({ row, stock, onLinkCatalog }) => {
  if (!row.catalog_consumable_id) {
    return (
      <>
        <span className="font-sans text-warm-ash" title="Se escribio a mano: sin codigo no se sabe que producto de Silver es">sin enlace</span>
        {onLinkCatalog && <button type="button" className={LINK_BTN} onClick={() => onLinkCatalog(row)}>Enlazar</button>}
      </>
    );
  }
  if (!stock) return "…";
  const onHand = Number(stock[row.catalog_consumable_id]?.stock || 0);
  // Todo en la unidad menor (det/u) para no mostrar fracciones de empaque.
  const upb = Number(row.units_per_box || 1);
  const pending = Number(row.pending_dispatch_units || 0);
  const left = onHand * upb - pending;
  const emp = (units) => (upb > 1 ? packText(units, upb, row.base_unit_label, ["emp.", "emp."]) : `${fmt(units)} emp.`);
  return (
    <>
      <span className={onHand > 0 ? "" : "text-alert-red"}>{emp(onHand * upb)}</span>
      {pending > 0 && (
        <span className={`block font-sans text-xs ${left < 0 ? "font-semibold text-alert-red" : "text-warm-ash"}`}
          title="Existencia menos lo pedido sin enviar de este expediente">
          {left < 0 ? `faltan ${emp(-left)}` : `quedan ${emp(left)} tras lo pedido`}
        </span>
      )}
    </>
  );
};

const ConsumableControlPanel = ({ control = [], onExport, canEditPrice = false, showMoney = false, onSetPrice, contractStart = null, contractEnd = null, canEditTerm = false, onSaveTerm, onApplyBcPrices = null, onImportPrices = null, showStock = false, onVersions = null, onLinkCatalog = null }) => {
  const [stock, setStock] = useState(null);
  const catalogKey = showStock ? [...new Set(control.map((row) => row.catalog_consumable_id).filter(Boolean))].sort().join(",") : "";
  useEffect(() => {
    if (!catalogKey) return undefined;
    let alive = true;
    getStockByCatalog(catalogKey.split(",").map(Number)).then((data) => alive && setStock(data)).catch(() => alive && setStock({}));
    return () => { alive = false; };
  }, [catalogKey]);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [exporting, setExporting] = useState(false);

  const counts = useMemo(() => ({
    all: control.length,
    alerta: control.filter((row) => row.status === "alerta").length,
    agotado: control.filter((row) => row.status === "agotado").length,
    pending: control.filter((row) => row.pending_dispatch_units > 0).length,
    quiebre: control.filter((row) => row.forecast?.projection === "quiebre").length,
    noPrice: control.filter((row) => row.price_status !== "con_precio" && row.dispatched_units > 0).length,
  }), [control]);
  const totalValue = useMemo(() => control.reduce((sum, row) => sum + Number(row.dispatched_value || 0), 0), [control]);

  const groups = useMemo(() => {
    const term = query.trim().toLowerCase();
    const visible = control.filter((row) => {
      if (filter === "pending" && !(row.pending_dispatch_units > 0)) return false;
      if (["alerta", "agotado"].includes(filter) && row.status !== filter) return false;
      if (filter === "quiebre" && row.forecast?.projection !== "quiebre") return false;
      return !term || `${row.item_name || ""} ${row.product_code || ""}`.toLowerCase().includes(term);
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
          <p className="mt-1 text-sm text-warm-ash">Todo el contrato por item: maximo, lo pedido y enviado en todos los pedidos, y el saldo que aun se puede pedir.</p>
          <ContractTerm key={`${contractStart}-${contractEnd}`} start={contractStart} end={contractEnd} canEdit={canEditTerm} onSave={onSaveTerm} />
          {showMoney && <p className="mt-2 text-sm text-ink-slate">
            Valor enviado: <strong className="font-mono">{money(totalValue)}</strong>
            {counts.noPrice > 0 && <span className="ml-2 text-xs text-caution-amber">{counts.noPrice} item(s) enviados sin precio</span>}
          </p>}
        </div>
        <div className="flex flex-wrap gap-2">
        {canEditPrice && onImportPrices && control.some((row) => row.unit_price === null || row.unit_price === undefined) && (
          <label
            title="Excel o CSV con columnas CODIGO o DESCRIPCION y PRECIO (por caja/kit). Solo completa los items sin precio."
            className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-2xl border border-soft-border px-4 text-xs font-semibold text-ink-slate hover:bg-paper-white"
          >
            Cargar lista de precios
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden"
              onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onImportPrices(file); }} />
          </label>
        )}
        {canEditPrice && onApplyBcPrices && control.some((row) => row.unit_price === null || row.unit_price === undefined) && (
          <button
            type="button"
            onClick={onApplyBcPrices}
            title="Completa los items sin precio con el precio por kit de la oferta del business case"
            className="inline-flex min-h-10 items-center gap-2 rounded-2xl border border-soft-border px-4 text-xs font-semibold text-ink-slate hover:bg-paper-white"
          >
            Tomar precios del BC
          </button>
        )}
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
      </div>

      {(counts.alerta > 0 || counts.agotado > 0 || counts.quiebre > 0) && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <FiAlertTriangle className="mt-0.5 shrink-0" size={14} />
          <span>
            {counts.agotado > 0 && <><strong>{counts.agotado}</strong> item(s) con el maximo agotado. </>}
            {counts.alerta > 0 && <><strong>{counts.alerta}</strong> item(s) sobre el 80 % del maximo. </>}
            {counts.quiebre > 0 && <><strong>{counts.quiebre}</strong> item(s) se agotarian antes del fin del contrato.</>}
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
            placeholder="Buscar item o código"
            className="min-h-10 w-full rounded-xl border border-slate-300 pl-9 pr-3 text-sm focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20"
          />
        </label>
      </div>

      <div className="mt-3 flex flex-wrap gap-4 text-xs text-warm-ash">
        <span className="flex items-center gap-1"><i className="h-2 w-3 rounded-sm bg-teal-500" /> Enviado</span>
        <span className="flex items-center gap-1"><i className="h-2 w-3 rounded-sm bg-amber-400" /> Pedido sin enviar</span>
        <span className="flex items-center gap-1"><i className="h-2 w-3 rounded-sm bg-slate-200" /> Saldo del contrato</span>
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
                        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-medium text-ink-slate">
                          <span className="truncate">{row.item_name}</span>
                          {row.product_code && (
                            <span className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs font-normal text-slate-600" title="Codigo Roche/ERP (el mismo de Silver)">
                              {row.product_code}
                            </span>
                          )}
                          {!row.product_code && (
                            <span className="whitespace-nowrap rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-normal text-amber-800" title="Sin enlace al catalogo: usa Enlazar en Bodega para ver su codigo y su stock">
                              sin código
                            </span>
                          )}
                        </p>
                        <KitSize perKit={row.units_per_box} baseLabel={row.base_unit_label} />
                        <p className="text-xs text-warm-ash">{row.item_type}</p>
                      </div>
                      <span className="flex items-center gap-2">
                        {onVersions && row.catalog_consumable_id && (
                          <button type="button" onClick={() => onVersions(row)} className="text-[11px] font-semibold text-action-blue hover:underline">
                            Versiones
                          </button>
                        )}
                        {row.extra_units > 0 && (
                          // Excedente aprobado acumulado: no descuenta del maximo, pero se vigila contra el contrato.
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${row.extra_pct > 10 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}
                            title="Unidades aprobadas como excedente sobre el maximo del contrato">
                            Excedente +{fmt(row.extra_units)} · {fmt(row.extra_pct)} % del maximo
                          </span>
                        )}
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.chip}`}>
                          {status.label} · {fmt(row.usage_pct)} %
                        </span>
                      </span>
                    </div>
                    <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-slate-200" title={`Enviado ${fmt(row.dispatched_units)} / Pedido ${fmt(row.ordered_units)} / Maximo ${fmt(row.max_units)}`}>
                      <div className="bg-teal-500" style={{ width: `${sentPct}%` }} />
                      <div className="bg-amber-400" style={{ width: `${pendingPct}%` }} />
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4 lg:grid-cols-8">
                      <div><dt className="text-warm-ash">Maximo del contrato</dt><dd className="font-mono text-ink-slate">{fmt(row.max_units)}<UnitEq units={row.max_units} perKit={row.units_per_box} baseLabel={row.base_unit_label} /></dd></div>
                      <div><dt className="text-warm-ash">Pedido (total)</dt><dd className="font-mono text-ink-slate">{fmt(row.ordered_units)}{row.extra_units > 0 && <span className="text-alert-red"> (+{fmt(row.extra_units)} extra)</span>}<UnitEq units={row.ordered_units} perKit={row.units_per_box} baseLabel={row.base_unit_label} /></dd></div>
                      <div><dt className="text-warm-ash">Enviado (total)</dt><dd className="font-mono text-teal-700">{fmt(row.dispatched_units)}<UnitEq units={row.dispatched_units} perKit={row.units_per_box} baseLabel={row.base_unit_label} /></dd></div>
                      <div><dt className="text-warm-ash">Pedido sin enviar</dt><dd className="font-mono text-caution-amber">{fmt(row.pending_dispatch_units)}<UnitEq units={row.pending_dispatch_units} perKit={row.units_per_box} baseLabel={row.base_unit_label} /></dd></div>
                      <div><dt className="text-warm-ash" title="Lo que aun se puede pedir dentro del maximo">Saldo del contrato</dt><dd className={`font-mono ${row.available_units > 0 ? "text-operative-green" : "text-alert-red"}`}>{fmt(row.available_units)}<UnitEq units={row.available_units} perKit={row.units_per_box} baseLabel={row.base_unit_label} /></dd></div>
                      {showStock && <div>
                        <dt className="text-warm-ash" title="Existencia actual en bodega (inventario en vivo de Silver), en empaques">Bodega</dt>
                        <dd className="font-mono text-ink-slate">
                          <BodegaStock row={row} stock={stock} onLinkCatalog={onLinkCatalog} />
                          {onLinkCatalog && row.linked_manually && (
                            <button type="button" className={LINK_BTN} onClick={() => onLinkCatalog(row)} title="Enlazado a mano: corrige el producto si no es el correcto">Cambiar enlace</button>
                          )}
                        </dd>
                      </div>}
                      {showMoney && <div>
                        <dt className="text-warm-ash">Precio unit.</dt>
                        <dd className="font-mono text-ink-slate">
                          {canEditPrice ? <PriceEditor row={row} onSetPrice={onSetPrice} /> : (row.unit_price !== null ? money(row.unit_price) : <span className="text-caution-amber">Sin precio</span>)}
                        </dd>
                      </div>}
                      {showMoney && <div>
                        <dt className="text-warm-ash">Valor enviado</dt>
                        <dd className="font-mono text-ink-slate">
                          {money(row.dispatched_value)}
                          {row.unpriced_dispatched_units > 0 && <span className="block text-[10px] text-caution-amber">{fmt(row.unpriced_dispatched_units)} ud sin precio</span>}
                        </dd>
                      </div>}
                    </dl>
                    <ForecastLine forecast={row.forecast} />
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
