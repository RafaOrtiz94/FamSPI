import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiAlertTriangle, FiChevronDown, FiChevronRight, FiDownload, FiLayers, FiRefreshCw, FiUpload, FiTrendingUp } from "react-icons/fi";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../../../core/auth/useAuth";

import {
  confirmProductInventoryImport,
  getProductInventoryStatus,
  getProductInventoryAlerts,
  listProductInventory,
  listProductInventoryImports,
  listProductInventoryGroups,
  previewProductInventoryImport,
  setProductCatalogLink,
  setProductPresentationEquivalence,
  pairProductUnitCode,
  setProductGroupExcluded,
  setProductSettings,
  downloadProductInventoryReport,
} from "../../../core/api/productInventoryApi";
import { searchConsumableCatalog } from "../../../core/api/consumableFilesApi";
import PlanningTab from "./PlanningTab";
import InventoryFreshnessBanner from "./InventoryFreshnessBanner";
import KitOpeningsCard from "./KitOpeningsCard";

const fmt = (value) => Number(value || 0).toLocaleString("es-EC", { maximumFractionDigits: 0 });
const fmtDate = (value) => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("es-EC") : "—");
const fmtDateTime = (value) => (value ? new Date(value).toLocaleString("es-EC") : "—");
const apiMessage = (error, fallback) => error?.response?.data?.message || fallback;
const presentationLabel = (kind) => ({ kit: "kits", unit: "unidades", determination: "determinaciones", other: "presentaciones" }[kind] || "presentaciones");

const readAsBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

const TABS = [
  { id: "stock", label: "Existencias", icon: FiLayers },
  { id: "alerts", label: "Alertas", icon: FiAlertTriangle },
  { id: "planning", label: "Planificacion", icon: FiTrendingUp },
  { id: "imports", label: "Cargas", icon: FiUpload },
];
const EXPIRY_OPTIONS = [30, 60, 90, 180];

const smallBtn = "h-8 rounded-lg px-3 text-xs font-semibold disabled:opacity-50";

const CatalogLinkEditor = ({ product, run }) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const search = async () => {
    if (query.trim().length < 2) return;
    setSearching(true);
    try {
      setResults(await searchConsumableCatalog({ q: query.trim(), limit: 10 }));
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };
  const link = (catalogId) => run(() => setProductCatalogLink(product.code, catalogId))
    .then(() => setResults([]))
    .catch(() => {}); // el mensaje de error ya lo muestra el panel
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span>Catalogo:</span>
        {product.catalog_consumable_id ? (
          <span className="font-semibold">{product.catalog_name}</span>
        ) : (
          <span className="text-caution-amber">sin enlace (no cruza con expedientes ni despachos)</span>
        )}
        {product.link_source && (
          <span className={`rounded-full px-2 text-[10px] font-semibold ${product.link_source === "manual" ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-600"}`}>
            {product.link_source === "manual" ? "manual" : "automatico por codigo"}
          </span>
        )}
        {product.link_source === "manual" && (
          <button type="button" onClick={() => link(null)} className={`${smallBtn} ring-1 ring-soft-border`}>Quitar enlace manual</button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") search(); }}
          placeholder="Buscar item del catalogo para enlazar"
          className="h-8 w-72 rounded-lg border border-slate-300 px-2"
        />
        <button type="button" disabled={searching} onClick={search} className={`${smallBtn} ring-1 ring-soft-border`}>{searching ? "..." : "Buscar"}</button>
      </div>
      {results.length > 0 && (
        <ul className="max-w-xl divide-y divide-soft-border rounded-lg border border-soft-border bg-white">
          {results.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2 px-2 py-1">
              <span className="min-w-0 truncate">{item.name} <span className="text-warm-ash">{item.supplier_code || ""} · {item.type}</span></span>
              <button type="button" onClick={() => link(item.id)} className={`${smallBtn} bg-action-blue text-white`}>Enlazar</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const PairUnitSuggestion = ({ product, run }) => {
  const suggestion = product.pair_suggestion;
  const [pieces, setPieces] = useState(suggestion?.units_per_kit || "");
  if (!suggestion) return null;
  const confirm = () => run(() => pairProductUnitCode(product.code, { kit_code: suggestion.kit_code, units_per_kit: Number(pieces) })).catch(() => {});
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
      <p className="w-full font-semibold">Parece la unidad suelta del kit {suggestion.kit_code} ({suggestion.kit_name}). Confirma solo si es asi.</p>
      <label className="text-xs">Unidades por kit
        <input type="number" min="2" step="1" value={pieces} onChange={(e) => setPieces(e.target.value)} className="ml-1 h-8 w-20 rounded-lg border border-amber-300 bg-white px-2" />
      </label>
      <button type="button" disabled={!(Number(pieces) >= 2)} onClick={confirm} className={`${smallBtn} bg-action-blue text-white`}>Confirmar como unidad suelta</button>
    </div>
  );
};

const PresentationEditor = ({ product, run }) => {
  const [factor, setFactor] = useState(product.base_units_per_erp_unit ?? "");
  const [kind, setKind] = useState(product.presentation_kind || "kit");
  const [notes, setNotes] = useState(product.presentation_notes || "");
  const save = () => run(() => setProductPresentationEquivalence(product.code, {
    catalog_consumable_id: product.catalog_consumable_id,
    base_units_per_erp_unit: Number(factor), presentation_kind: kind, notes,
  })).catch(() => {});
  if (!product.catalog_consumable_id) return product.pair_suggestion ? null : <p className="text-xs text-caution-amber">Primero enlaza una presentacion del catalogo. No se adivinan equivalencias por el codigo ERP.</p>;
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg border border-sky-100 bg-sky-50/50 p-2">
      <p className="w-full text-xs font-semibold text-ink-slate">Equivalencia revisada</p>
      <label className="text-xs text-warm-ash">Tipo
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="ml-1 h-8 rounded-lg border border-slate-300 bg-white px-2">
          <option value="kit">Kit</option><option value="unit">Unidad</option><option value="determination">Determinacion</option><option value="other">Otro</option>
        </select>
      </label>
      <label className="text-xs text-warm-ash">Unidades por presentacion
        <input type="number" min="1" step="1" value={factor} onChange={(e) => setFactor(e.target.value)} className="ml-1 h-8 w-24 rounded-lg border border-slate-300 bg-white px-2" />
      </label>
      <label className="text-xs text-warm-ash">Nota
        <input value={notes} onChange={(e) => setNotes(e.target.value)} className="ml-1 h-8 w-40 rounded-lg border border-slate-300 bg-white px-2" />
      </label>
      <button type="button" disabled={!factor} onClick={save} className={`${smallBtn} bg-action-blue text-white`}>Confirmar equivalencia</button>
      <p className="w-full text-[11px] text-warm-ash">Debe coincidir con las unidades por kit de la presentacion elegida. Si no existe, crea primero su version.</p>
    </div>
  );
};

const ProductSettingsPanel = ({ product, onSaved }) => {
  const [minValue, setMinValue] = useState(product.min_stock ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const run = async (action) => {
    setBusy(true); setMessage("");
    try {
      await action();
      setMessage("Guardado");
      onSaved();
    } catch (saveError) {
      setMessage(apiMessage(saveError, "No se pudo guardar"));
      throw saveError;
    } finally {
      setBusy(false);
    }
  };
  const safeRun = (action) => run(action).catch(() => {});
  return (
    <div className="mb-3 space-y-2 rounded-xl border border-soft-border bg-white p-3 text-xs text-ink-slate">
      <div className="flex flex-wrap items-center gap-2">
        <span>Existencia minima</span>
        <input
          type="number"
          min="0"
          step="any"
          value={minValue}
          onChange={(e) => setMinValue(e.target.value)}
          placeholder="Sin minimo"
          className="h-8 w-28 rounded-lg border border-slate-300 px-2"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => safeRun(() => setProductSettings(product.code, { min_stock: minValue === "" ? null : Number(minValue) }))}
          className={`${smallBtn} bg-action-blue text-white`}
        >
          Guardar minimo
        </button>
        <label className="ml-4 inline-flex items-center gap-2">
          <input
            type="checkbox"
            disabled={busy}
            checked={Boolean(product.ignore_alerts)}
            onChange={(e) => safeRun(() => setProductSettings(product.code, { ignore_alerts: e.target.checked }))}
          />
          Ignorar en alertas
        </label>
        {message && <span className="text-warm-ash">{message}</span>}
      </div>
      <CatalogLinkEditor product={product} run={run} />
      <PairUnitSuggestion product={product} run={run} />
      <PresentationEditor key={`${product.code}-${product.presentation_kind || ""}-${product.base_units_per_erp_unit || ""}`} product={product} run={run} />
    </div>
  );
};

const RelatedPresentations = ({ product }) => {
  const all = product.related_presentations || [];
  const related = all.filter((presentation) => presentation.code !== product.code);
  if (!related.length) return null;
  // Resumen del producto: kits completos + unidades sueltas, sin mezclar los codigos (cada uno sale por su cuenta).
  const kits = all.filter((p) => p.kind === "kit").reduce((sum, p) => sum + Number(p.stock || 0), 0);
  const units = all.filter((p) => p.kind === "unit").reduce((sum, p) => sum + Number(p.stock || 0), 0);
  const base = all.reduce((sum, p) => sum + Number(p.stock || 0) * Number(p.units_per_presentation || 0), 0);
  return (
    <div className="mb-3 rounded-xl border border-sky-100 bg-sky-50/60 p-3 text-xs text-ink-slate">
      <p className="font-semibold">Producto: {fmt(kits)} kit(s) completos{units > 0 || all.some((p) => p.kind === "unit") ? ` + ${fmt(units)} unidad(es) sueltas` : ""} (= {fmt(base)} unidades base)</p>
      <p className="mt-1 text-xs text-warm-ash">Cada codigo sale por separado en el egreso. Las unidades sueltas aparecen al convertir un kit en el ERP.</p>
      <ul className="mt-2 space-y-1 border-t border-sky-100 pt-2">
        {related.map((presentation) => (
          <li key={presentation.code} className="flex flex-wrap justify-between gap-x-3">
            <span><span className="font-mono">{presentation.code}</span> {presentation.name}</span>
            <span className="font-mono">{fmt(presentation.stock)} {presentationLabel(presentation.kind)} · {fmt(presentation.units_per_presentation)} u. por presentacion</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

const AlertSection = ({ title, detail, count, tone, children }) => (
  <section className={`${card} p-5`}>
    <div className="flex items-baseline justify-between gap-3">
      <p className={`text-sm font-semibold ${tone}`}>{title} · {count}</p>
      {detail && <p className="text-xs text-warm-ash">{detail}</p>}
    </div>
    {count > 0 ? <div className="mt-3 max-h-80 overflow-y-auto">{children}</div> : <p className="mt-2 text-sm text-warm-ash">Sin alertas.</p>}
  </section>
);

const ExcludedGroups = ({ onChanged }) => {
  const [groups, setGroups] = useState([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => listProductInventoryGroups().then(setGroups).catch(() => setGroups([])), []);
  useEffect(() => { load(); }, [load]);
  const toggle = async (group, excluded) => {
    setBusy(true);
    try {
      await setProductGroupExcluded(group, excluded);
      await load();
      onChanged();
    } finally {
      setBusy(false);
    }
  };
  if (!groups.length) return null;
  return (
    <details className={`${card} p-5`}>
      <summary className="cursor-pointer text-sm font-semibold text-ink-slate">
        Grupos que generan alertas <span className="font-normal text-warm-ash">({groups.filter((g) => g.excluded).length} excluidos: alquileres y servicios por defecto)</span>
      </summary>
      <div className="mt-3 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map((g) => (
          <label key={g.group_name} className="inline-flex items-center gap-2 text-sm text-ink-slate">
            <input type="checkbox" disabled={busy} checked={!g.excluded} onChange={(e) => toggle(g.group_name, !e.target.checked).catch(() => {})} />
            {g.group_name} <span className="text-xs text-warm-ash">({g.products})</span>
          </label>
        ))}
      </div>
      <p className="mt-2 text-xs text-warm-ash">Un producto puntual se excluye con "Ignorar en alertas" en Existencias. Los pedidos sin existencia se alertan siempre.</p>
    </details>
  );
};

const AlertsTab = ({ alerts, days, onDays, loading, onChanged, readOnly = false }) => {
  if (!alerts) return <p className="text-sm text-warm-ash">{loading ? "Cargando alertas..." : "Sin datos."}</p>;
  const { expiring, stock, shortages, changes } = alerts;
  const row = "flex justify-between gap-3 border-b border-soft-border/60 py-1.5 text-sm last:border-0";
  return (
    <div className="space-y-5">
      {!readOnly && <ExcludedGroups onChanged={onChanged} />}
      <AlertSection
        title="Lotes por vencer"
        tone="text-caution-amber"
        count={expiring.length}
        detail={(
          <span className="inline-flex items-center gap-2">
            Proximos
            <select value={days} onChange={(e) => onDays(Number(e.target.value))} className="h-8 rounded-lg border border-slate-300 px-2 text-xs">
              {EXPIRY_OPTIONS.map((d) => <option key={d} value={d}>{d} dias</option>)}
            </select>
          </span>
        )}
      >
        {expiring.map((lot) => (
          <div key={`${lot.code}-${lot.lot}-${lot.expires_at}`} className={row}>
            <span className="min-w-0 truncate"><span className="font-mono text-xs text-warm-ash">{lot.code}</span> {lot.name} · lote {lot.lot || "s/l"}</span>
            <span className="shrink-0 text-right">
              <span className="font-mono">{fmt(lot.stock)}</span>{" "}
              <span className={`ml-2 rounded-full px-2 text-xs font-semibold ${lot.days_left < 0 ? "bg-red-100 text-red-700" : lot.days_left <= 30 ? "bg-orange-100 text-orange-800" : "bg-amber-50 text-amber-800"}`}>
                {lot.days_left < 0 ? `Vencido ${fmtDate(lot.expires_at)}` : `${fmtDate(lot.expires_at)} · ${lot.days_left} d`}
              </span>
            </span>
          </div>
        ))}
      </AlertSection>

      <AlertSection title="Sin existencia o bajo el minimo" tone="text-red-600" count={stock.length} detail="El minimo se configura en Existencias, abriendo el producto.">
        {stock.map((p) => (
          <div key={p.code} className={row}>
            <span className="min-w-0 truncate"><span className="font-mono text-xs text-warm-ash">{p.code}</span> {p.name}</span>
            <span className="shrink-0 font-mono">{fmt(p.stock)}{p.min_stock !== null && <span className="text-warm-ash"> / min {fmt(p.min_stock)}</span>}</span>
          </div>
        ))}
      </AlertSection>

      <AlertSection title="Pedidos de consumibles sin existencia suficiente" tone="text-red-600" count={shortages.length} detail="Pendiente de pedidos aprobados convertido a empaques del ERP (unidades / unidades por caja del expediente).">
        {shortages.map((s) => (
          <div key={s.catalog_consumable_id} className={row}>
            <span className="min-w-0 truncate">
              {s.catalog_name}
              <span className="text-xs text-warm-ash"> · {s.code ? `ERP ${s.code}` : "sin producto en el ERP"} · {s.orders} pedido(s)</span>
            </span>
            <span className="shrink-0 text-right font-mono">
              pendiente {fmt(s.pending_packages)} emp. · bodega {fmt(s.stock)}
              {Math.abs(s.pending_units - s.pending_packages) > 0.001 && (
                <span className="block text-[11px] text-warm-ash">= {fmt(s.pending_units)} unidades del expediente</span>
              )}
            </span>
          </div>
        ))}
      </AlertSection>

      {changes ? (
        <section className={`${card} p-5`}>
          <p className="text-sm font-semibold text-ink-slate">Cambios contra la carga anterior <span className="font-normal text-warm-ash">({fmtDateTime(changes.previous_uploaded_at)})</span></p>
          <div className="mt-3 grid gap-3 lg:grid-cols-3">
            <DiffList title="Cambian de existencia" tone="text-action-blue" items={changes.changed} render={(i) => `${fmt(i.previous_stock)} → ${fmt(i.stock)}`} />
            <DiffList title="Nuevos" tone="text-emerald-700" items={changes.added} render={(i) => fmt(i.stock)} />
            <DiffList title="Ya no aparecen" tone="text-red-600" items={changes.removed} render={(i) => fmt(i.stock)} />
          </div>
        </section>
      ) : (
        <p className="text-sm text-warm-ash">Los cambios entre cargas aparecen desde la segunda carga.</p>
      )}
    </div>
  );
};

const card = "rounded-2xl border border-soft-border bg-white shadow-ambient";
const input = "min-h-10 rounded-xl border border-slate-300 px-3 text-sm";

const StockTab = ({ products, loading, onSaved, readOnly = false }) => {
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [onlyZero, setOnlyZero] = useState(false);
  const [onlyUnlinked, setOnlyUnlinked] = useState(false);
  const [open, setOpen] = useState(null);
  // Paginacion incremental: el ERP trae cientos de productos y la tabla completa no se puede recorrer.
  const PAGE = 50;
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [search, group, onlyZero, onlyUnlinked]);

  const groups = useMemo(() => Array.from(new Set(products.map((p) => p.group_name).filter(Boolean))).sort(), [products]);
  const term = search.trim().toLowerCase();
  const rows = products.filter((p) => (!group || p.group_name === group)
    && (!onlyZero || p.stock <= 0)
    && (!onlyUnlinked || !p.catalog_consumable_id)
    && (!term || p.name.toLowerCase().includes(term) || p.code.toLowerCase().includes(term)));

  return (
    <section className={`${card} p-5`}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por codigo o nombre"
          className={`${input} min-w-[240px] flex-1`}
        />
        <select value={group} onChange={(e) => setGroup(e.target.value)} className={input}>
          <option value="">Todos los grupos</option>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <label className="inline-flex items-center gap-2 text-sm text-ink-slate">
          <input type="checkbox" checked={onlyZero} onChange={(e) => setOnlyZero(e.target.checked)} />
          Solo sin existencia
        </label>
        <label className="inline-flex items-center gap-2 text-sm text-ink-slate">
          <input type="checkbox" checked={onlyUnlinked} onChange={(e) => setOnlyUnlinked(e.target.checked)} />
          Sin enlace al catalogo ({products.filter((p) => !p.catalog_consumable_id).length})
        </label>
        <span className="ml-auto text-xs text-warm-ash">{rows.length} de {products.length} productos</span>
      </div>

      {!loading && !products.length ? (
        <p className="mt-4 rounded-2xl border border-dashed border-soft-border px-4 py-10 text-center text-sm text-warm-ash">
          Todavia no hay inventario cargado. Sube el CSV del ERP en la pestaña Cargas.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-[0.06em] text-warm-ash">
              <tr className="border-b border-soft-border">
                <th className="w-8 py-2" />
                <th className="py-2 pr-3">Codigo</th>
                <th className="py-2 pr-3">Producto</th>
                <th className="py-2 pr-3">Grupo</th>
                <th className="py-2 pr-3 text-right">Existencia</th>
                <th className="py-2 pr-3 text-right">Lotes</th>
                <th className="py-2">Prox. vencimiento</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((p) => {
                const expanded = open === p.code;
                return (
                  <React.Fragment key={p.code}>
                    <tr
                      className="cursor-pointer border-b border-soft-border/60 hover:bg-paper-white"
                      onClick={() => setOpen(expanded ? null : p.code)}
                    >
                      <td className="py-2 text-warm-ash">{expanded ? <FiChevronDown /> : <FiChevronRight />}</td>
                      <td className="py-2 pr-3 font-mono text-xs">{p.code}</td>
                      <td className="py-2 pr-3 text-ink-slate">{p.name}</td>
                      <td className="py-2 pr-3 text-xs text-warm-ash">{p.group_name || "—"}</td>
                      <td className={`py-2 pr-3 text-right font-mono font-semibold ${p.stock <= 0 ? "text-red-600" : "text-ink-slate"}`}>
                        {fmt(p.stock)} <span className="text-[11px] font-normal text-warm-ash">{p.unit || ""}</span>
                        {p.equivalence_status === "reviewed" && <span className="ml-1 block text-[10px] font-normal text-sky-700">{fmt(p.stock)} {presentationLabel(p.presentation_kind)} = {fmt(Number(p.stock) * Number(p.base_units_per_erp_unit))} unidades base</span>}
                        {p.equivalence_status === "unreviewed" && <span className="ml-1 block text-[10px] font-normal text-caution-amber">equivalencia pendiente</span>}
                        {p.min_stock !== null && p.stock > 0 && p.stock < p.min_stock && (
                          <span className="ml-1 rounded-full bg-red-100 px-1.5 text-[10px] font-semibold text-red-700">bajo min</span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-right">{p.lots.length}</td>
                      <td className="py-2">{fmtDate(p.next_expiry)}</td>
                    </tr>
                    {expanded && (
                      <tr className="bg-paper-white/70">
                        <td />
                        <td colSpan={6} className="py-2 pr-3">
                          <RelatedPresentations product={p} />
                          {!readOnly && <ProductSettingsPanel key={`${p.code}-${p.min_stock}`} product={p} onSaved={onSaved} />}
                          <table className="w-full text-xs">
                            <thead className="text-warm-ash">
                              <tr><th className="py-1 text-left">Lote</th><th className="text-right">Existencia</th><th className="text-left pl-4">Vence</th><th className="text-left">Seccion</th><th className="text-left">Stand</th><th className="text-left">Bodega</th></tr>
                            </thead>
                            <tbody>
                              {p.lots.map((lot, index) => (
                                <tr key={`${lot.lot || "sin-lote"}-${index}`}>
                                  <td className="py-1 font-mono">{lot.lot || "Sin lote"}</td>
                                  <td className="text-right font-mono">{fmt(lot.stock)}</td>
                                  <td className="pl-4">{fmtDate(lot.expires_at)}</td>
                                  <td>{lot.section || "—"}</td>
                                  <td>{lot.stand || "—"}</td>
                                  <td>{lot.warehouse || "—"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          {rows.length > limit && (
            <div className="mt-3 flex items-center justify-center gap-3 text-xs text-warm-ash">
              Mostrando {limit} de {rows.length}
              <button type="button" onClick={() => setLimit((value) => value + PAGE)}
                className="inline-flex min-h-9 items-center rounded-xl border border-soft-border px-4 font-semibold text-ink-slate hover:bg-paper-white">
                Mostrar {Math.min(PAGE, rows.length - limit)} mas
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

const DiffList = ({ title, items, tone, render }) => (
  <div className="rounded-2xl border border-soft-border p-4">
    <p className={`text-sm font-semibold ${tone}`}>{title} · {items.length}</p>
    {items.length > 0 && (
      <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-xs text-ink-slate">
        {items.map((item) => (
          <li key={item.code} className="flex justify-between gap-3">
            <span className="min-w-0 truncate"><span className="font-mono text-warm-ash">{item.code}</span> {item.name}</span>
            <span className="shrink-0 font-mono">{render(item)}</span>
          </li>
        ))}
      </ul>
    )}
  </div>
);

// Carga del CSV de existencias del ERP. Se reutiliza en el egreso de consumibles (backoffice debe cargarlo antes).
export const InventoryUploadCard = ({ onImported, title = "Actualizar desde el ERP", hint = "El CSV reemplaza las existencias vigentes. Revisa las diferencias antes de confirmar." }) => {
  const [file, setFile] = useState(null);
  const [fileBase64, setFileBase64] = useState("");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);

  const reset = () => { setFile(null); setFileBase64(""); setPreview(null); setAcknowledged(false); };

  const onPick = async (event) => {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (!picked) return;
    setError(""); setDone(""); setPreview(null); setAcknowledged(false); setBusy(true);
    try {
      const base64 = await readAsBase64(picked);
      setFile(picked); setFileBase64(base64);
      setPreview(await previewProductInventoryImport({ fileBase64: base64 }));
    } catch (pickError) {
      reset();
      setError(apiMessage(pickError, "No se pudo leer el archivo"));
    } finally {
      setBusy(false);
    }
  };

  const onConfirm = async () => {
    setBusy(true); setError("");
    try {
      const result = await confirmProductInventoryImport({ fileBase64, fileName: file?.name, acknowledgeWarnings: acknowledged });
      setDone(`Carga registrada: ${result.import.product_count} productos, ${result.import.row_count} lotes.`);
      reset();
      onImported();
    } catch (confirmError) {
      setError(apiMessage(confirmError, "No se pudo registrar la carga"));
    } finally {
      setBusy(false);
    }
  };

  const diff = preview?.diff;
  const warnings = preview?.warnings || [];
  return (
    <section className={`${card} p-5`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-ink-slate">Actualizar desde el ERP</p>
          <p className="text-xs text-warm-ash">El CSV reemplaza las existencias vigentes. Revisa las diferencias antes de confirmar.</p>
        </div>
        <label className={`inline-flex min-h-10 cursor-pointer items-center gap-2 self-start rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white ${busy ? "pointer-events-none opacity-60" : ""}`}>
          <FiUpload size={14} />
          {busy && !preview ? "Leyendo..." : "Seleccionar CSV"}
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={onPick} />
        </label>
      </div>

      {error && <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {done && <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{done}</p>}

      {preview && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink-slate">
            <span><b>{file?.name}</b></span>
            <span>{preview.product_count} productos</span>
            <span>{preview.row_count} lotes</span>
            <span>{preview.catalog_matched} enlazados al catalogo</span>
          </div>
          {preview.error_count > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <p className="font-semibold">{preview.error_count} linea(s) no reconocidas. No se puede confirmar hasta corregir el archivo.</p>
              <ul className="mt-1 space-y-0.5 font-mono text-[11px]">
                {preview.errors.map((e) => <li key={e.line}>Linea {e.line}: {e.text}</li>)}
              </ul>
            </div>
          )}
          {warnings.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <p className="font-semibold">Revisa antes de confirmar: el archivo podria no ser el correcto.</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {warnings.map((w) => <li key={w.code}>{w.message}</li>)}
              </ul>
              <label className="mt-2 flex items-start gap-2">
                <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} className="mt-1" />
                <span>Revise el archivo y confirmo que es el reporte completo y actual del ERP.</span>
              </label>
            </div>
          )}
          {!preview.has_previous ? (
            <p className="text-sm text-warm-ash">Es la primera carga: todos los productos entran como nuevos.</p>
          ) : (
            <div className="grid gap-3 lg:grid-cols-3">
              <DiffList title="Cambian de existencia" tone="text-action-blue" items={diff.changed} render={(i) => `${fmt(i.previous_stock)} → ${fmt(i.stock)}`} />
              <DiffList title="Nuevos" tone="text-emerald-700" items={diff.added} render={(i) => fmt(i.stock)} />
              <DiffList title="Ya no aparecen" tone="text-red-600" items={diff.removed} render={(i) => fmt(i.stock)} />
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || preview.error_count > 0 || (warnings.length > 0 && !acknowledged)}
              onClick={onConfirm}
              className="min-h-10 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? "Registrando..." : "Confirmar carga"}
            </button>
            <button type="button" disabled={busy} onClick={reset} className="min-h-10 rounded-2xl px-4 text-sm font-semibold text-ink-slate ring-1 ring-soft-border">
              Descartar
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

const ImportsTab = ({ imports, onImported, readOnly = false }) => (
    <div className="space-y-5">
      {!readOnly && <InventoryUploadCard onImported={onImported} />}

      <section className={`${card} p-5`}>
        <p className="text-sm font-semibold text-ink-slate">Historial de cargas</p>
        {!imports.length ? (
          <p className="mt-3 text-sm text-warm-ash">Sin cargas registradas.</p>
        ) : (
          <ul className="mt-3 divide-y divide-soft-border">
            {imports.map((imp) => (
              <li key={imp.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate text-ink-slate">{imp.file_name || "Sin nombre"}</span>
                  <span className="text-xs text-warm-ash">{fmtDateTime(imp.uploaded_at)} · {imp.uploaded_by_name || "—"}</span>
                </span>
                <span className="flex items-center gap-3 text-xs text-warm-ash">
                  {imp.product_count} productos · {imp.row_count} lotes
                  {imp.is_current && <span className="rounded-full bg-emerald-100 px-2 font-semibold text-emerald-800">Vigente</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
);

/** Inventario de producto: foto de existencias por lote cargada desde el CSV del ERP. */
// Gerencia consulta en solo lectura: sin carga de CSV ni ajustes (igual que el backend).
const READ_ONLY_ROLES = new Set(["gerencia", "gerencia_general", "gerente_general", "director", "gerente"]);

const ProductInventoryPage = () => {
  const { user } = useAuth();
  const readOnly = READ_ONLY_ROLES.has(String(user?.role || "").toLowerCase());
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState(null);
  // Si el inventario está viejo se abre en Cargas para subirlo; gerencia (solo lectura) siempre en Existencias.
  const tab = TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : (status?.stale && !readOnly ? "imports" : "stock");
  const [products, setProducts] = useState([]);
  const [imports, setImports] = useState([]);
  const [alerts, setAlerts] = useState(null);
  const [days, setDays] = useState(90);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const exportExcel = async () => {
    setExporting(true); setError("");
    try {
      await downloadProductInventoryReport({ report: tab, days });
    } catch (exportError) {
      setError(apiMessage(exportError, "No se pudo generar el Excel"));
    } finally {
      setExporting(false);
    }
  };

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [stock, history, alertData, statusData] = await Promise.all([
        listProductInventory(), listProductInventoryImports(), getProductInventoryAlerts({ days }), getProductInventoryStatus(),
      ]);
      setProducts(stock); setImports(history); setAlerts(alertData); setStatus(statusData);
    } catch (loadError) {
      setError(apiMessage(loadError, "No se pudo cargar el inventario"));
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => { load(); }, [load]);

  // Desactualizado: se fija la pestana de cargas para no saltar a Existencias al confirmar.
  useEffect(() => {
    if (status?.stale && !params.get("tab")) setParams({ tab: "imports" }, { replace: true });
  }, [status, params, setParams]);

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink-slate">Inventario de producto</h1>
          <p className="text-sm text-warm-ash">Existencias por lote según el ERP. {status?.source === "oracle_sync" ? "Se sincroniza solo desde Silver cada pocos minutos." : "Se actualiza subiendo el CSV del día."}</p>
        </div>
        <div className="flex flex-wrap gap-2 self-start">
          {tab !== "imports" && (
            <button
              type="button"
              onClick={exportExcel}
              disabled={exporting}
              title={tab === "alerts" ? `Alertas con vencimientos a ${days} dias` : undefined}
              className="inline-flex min-h-10 items-center gap-2 rounded-2xl border border-soft-border bg-white px-4 text-sm font-semibold text-ink-slate hover:bg-paper-white disabled:cursor-wait disabled:opacity-60"
            >
              <FiDownload size={14} className={exporting ? "animate-pulse" : ""} />
              Exportar Excel
            </button>
          )}
          <button
            type="button"
            onClick={load}
            className="inline-flex min-h-10 items-center gap-2 rounded-2xl border border-soft-border bg-white px-4 text-sm font-semibold text-ink-slate hover:bg-paper-white"
          >
            <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Actualizar
          </button>
        </div>
      </header>

      <InventoryFreshnessBanner status={status} readOnly={readOnly} onUpload={tab !== "imports" && !readOnly ? () => setParams({ tab: "imports" }) : undefined} />

      <nav className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = t.id === tab;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setParams({ tab: t.id })}
              className={`inline-flex min-h-10 items-center gap-2 rounded-2xl px-4 text-sm font-semibold transition ${active ? "bg-action-blue text-white" : "bg-white text-ink-slate ring-1 ring-soft-border hover:bg-paper-white"}`}
            >
              <Icon size={14} />
              {t.label}
              {t.id === "alerts" && alerts && (
                <span className={`rounded-full px-2 text-xs ${active ? "bg-white/20" : "bg-red-100 text-red-700"}`}>
                  {alerts.expiring.length + alerts.stock.length + alerts.shortages.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      {readOnly && (
        <p className="rounded-xl border border-sky-100 bg-sky-50 px-4 py-2 text-xs text-sky-800">Vista de consulta: la carga del inventario y los ajustes los hacen Logística y Operaciones.</p>
      )}
      {tab === "stock" && <KitOpeningsCard />}
      {tab === "stock" && <StockTab products={products} loading={loading} onSaved={load} readOnly={readOnly} />}
      {tab === "alerts" && <AlertsTab alerts={alerts} days={days} onDays={setDays} loading={loading} onChanged={load} readOnly={readOnly} />}
      {tab === "planning" && <PlanningTab />}
      {tab === "imports" && <ImportsTab imports={imports} onImported={load} readOnly={readOnly} />}
    </div>
  );
};

export default ProductInventoryPage;
