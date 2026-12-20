import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  FiAlertTriangle, FiCheckCircle, FiClipboard, FiClock, FiPlus, FiX, FiDownload, FiEdit2, FiLock, FiMapPin, FiPlay, FiRefreshCw, FiSearch, FiTrash2, FiLayers,
} from "react-icons/fi";
import { AnimatedTabs, EmptyIllustrated, HeroButton, KpiTile, PageHero, SectionCard } from "../../../core/ui/components/PageKit";
import { useConfirmDialog } from "../../../core/ui/components/ReasonModal";
import { useAuth } from "../../../core/auth/AuthContext";
import {
  addInventoryCountLine, closeInventoryCount, deleteInventoryCountLine, downloadInventoryCountReport, getInventoryCountDifferences,
  getInventoryCountWorkspace, listInventoryCounts, openInventoryCount, updateInventoryCountLine,
} from "../../../core/api/productInventoryApi";

// Toma física de inventario: cuenta toda el área Finance & Business Operations (a ciegas, sin ver el stock);
// la pestaña Diferencias (jefes de finanzas, operaciones y logística) se actualiza en vivo y deja fuera lo que ya cuadra.
const LOCATIONS = [{ id: "ambiente", label: "Ambiente" }, { id: "cuarto_frio", label: "Cuarto frío" }];
const LOCATION_LABEL = Object.fromEntries(LOCATIONS.map((l) => [l.id, l.label]));
const PAGE = 40;
const LIVE_MS = 5000;
const fmt = (v) => Number(v || 0).toLocaleString("es-EC", { maximumFractionDigits: 2 });
const apiMessage = (e, fallback) => e?.response?.data?.message || fallback;
const field = "min-h-[40px] w-full rounded-xl border border-slate-200 bg-white text-sm text-slate-800 focus:border-blue-400 focus:outline-none sm:min-h-[36px]";
const input = `${field} px-3`;
const EMPTY_FORM = { quantity: "", lot: "", coordinate: "", location: "", code: "", name: "" };
const normLot = (v) => String(v || "").trim().toUpperCase();
// Se cuenta por zonas: la última ubicación usada queda elegida en todas las filas.
const LOCATION_KEY = "inventoryCount.lastLocation";
const readLocation = () => { try { return localStorage.getItem(LOCATION_KEY) || ""; } catch { return ""; } };
const fmtDate = (d) => (d ? new Date(d).toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" }) : "—");

function ProductRow({ product, lines, disabled, onSaved, onError, defaultLocation, confirm }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const location = form.location || defaultLocation;
  const extra = Boolean(product.extra);

  const save = async () => {
    const qty = Number(form.quantity);
    if (form.quantity === "" || !Number.isInteger(qty) || qty < 0) return setError("Cantidad entera de 0 o más");
    if (!location) return setError("Elige la ubicación");
    if (extra && (!form.code.trim() || !form.name.trim())) return setError("Escribe el código y el nombre del producto");
    // Doble conteo: ya hay una línea del mismo lote en la misma ubicación (otra persona o yo).
    const dup = !editing && lines.find((l) => normLot(l.lot) === normLot(form.lot) && l.location === location);
    if (dup && !(await confirm({
      title: "Ese lote ya está contado aquí",
      description: `Ya hay ${fmt(dup.quantity)} und del lote ${dup.lot || "sin lote"} en ${LOCATION_LABEL[dup.location]} (${dup.updated_by_name || dup.counted_by_name || "otra persona"}). Si son otras cajas, suma otra línea. Si es lo mismo, cancela y corrige esa línea.`,
      confirmLabel: "Sumar otra línea",
    }))) {
      setEditing(dup);
      setForm((f) => ({ ...f, location: dup.location }));
      setHint(`Corrigiendo la línea existente: al guardar, su cantidad pasa a ${qty} und.`);
      return undefined;
    }
    setBusy(true);
    setError("");
    try {
      const payload = { ...form, location, quantity: qty, product_code: extra ? form.code.trim() : product.code };
      if (extra) payload.product_name = form.name.trim();
      if (editing) await updateInventoryCountLine(editing.id, { ...payload, version: editing.updated_at || editing.counted_at });
      else await addInventoryCountLine(payload);
      setForm(EMPTY_FORM);
      setEditing(null);
      setHint("");
      onSaved(location);
    } catch (e) {
      if (e?.response?.status === 409) {
        // Otra persona la cambió: se recarga y se suelta la edición para no pisar su valor.
        setEditing(null);
        setHint("");
        setForm(EMPTY_FORM);
        onSaved();
      }
      setError(apiMessage(e, "No se pudo guardar"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (l) => {
    if (!(await confirm({
      title: "Quitar línea del conteo",
      description: `${product.name}: ${fmt(l.quantity)} und, lote ${l.lot || "sin lote"}, ${LOCATION_LABEL[l.location] || l.location}. Se borra el conteo y no se puede deshacer.`,
      confirmLabel: "Quitar línea",
      destructive: true,
    }))) return;
    try {
      await deleteInventoryCountLine(l.id);
      onSaved();
    } catch (e) {
      onError(apiMessage(e, "No se pudo quitar la línea"));
    }
  };

  return (
    <div className="border-t border-slate-100 px-4 py-3 first:border-t-0">
      <div className="grid gap-2 lg:grid-cols-[110px_minmax(0,1fr)_110px_130px_120px_140px_110px] lg:items-center">
        {extra ? (
          <>
            <input className={input} placeholder="Código" aria-label="Código del producto" value={form.code} onChange={set("code")} disabled={disabled} />
            <input className={input} placeholder="Nombre del producto" aria-label="Nombre del producto" value={form.name} onChange={set("name")} disabled={disabled} />
          </>
        ) : (
          <>
            <span className="whitespace-nowrap font-mono text-xs font-semibold text-slate-700">{product.code}</span>
            <span className="text-sm text-slate-800">
              {product.name}
              {product.notInSystem && <span className="ml-2 whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">No está en sistema</span>}
            </span>
          </>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:contents">
          <input className={input} inputMode="numeric" placeholder="Cantidad" aria-label="Cantidad contada" value={form.quantity} onChange={set("quantity")} disabled={disabled} />
          <input className={input} placeholder="Lote" aria-label="Lote contado" value={form.lot} onChange={set("lot")} disabled={disabled} />
          <input className={input} placeholder="Coordenada" aria-label="Coordenada" value={form.coordinate} onChange={set("coordinate")} disabled={disabled} />
          <select className={input} aria-label="Ubicación" value={location} onChange={set("location")} disabled={disabled}>
            <option value="">Ubicación…</option>
            {LOCATIONS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </div>
        <button type="button" onClick={save} disabled={disabled || busy}
          className="min-h-[40px] rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60 sm:min-h-[36px]">
          {busy ? "Guardando…" : editing ? "Guardar cambio" : "Agregar"}
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-rose-700">{error}</p>}
      {hint && !error && <p className="mt-1 text-xs text-sky-800">{hint}</p>}
      {lines.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1.5">
          {lines.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-sky-50/60 px-3 py-1.5 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">{fmt(l.quantity)} und</span>
              <span>Lote: {l.lot || "sin lote"}</span>
              {l.coordinate && <span className="inline-flex items-center gap-1"><FiMapPin size={12} aria-hidden="true" />{l.coordinate}</span>}
              <span>{LOCATION_LABEL[l.location] || l.location}</span>
              <span className="text-slate-600">{l.updated_by_name ? `recontó ${l.updated_by_name}` : l.counted_by_name}</span>
              {!disabled && (
                <span className="ml-auto flex gap-1">
                  <button type="button" title="Editar" aria-label="Editar línea" className="rounded-lg p-2.5 text-slate-600 hover:bg-white sm:p-1.5"
                    onClick={() => { setEditing(l); setHint(""); setForm({ ...EMPTY_FORM, quantity: String(l.quantity), lot: l.lot || "", coordinate: l.coordinate || "", location: l.location }); }}>
                    <FiEdit2 size={14} />
                  </button>
                  <button type="button" title="Quitar" aria-label="Quitar línea" className="rounded-lg p-2.5 text-rose-700 hover:bg-white sm:p-1.5" onClick={() => remove(l)}>
                    <FiTrash2 size={14} />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const diffText = (c, v) => (c.num ? `${c.key === "difference" && v > 0 ? "+" : ""}${fmt(v)}` : v || "—");
const diffTone = (v) => (v > 0 ? "text-amber-700" : "text-rose-700");

function DiffTable({ columns, rows, onRecount, actionLabel = "Recontar" }) {
  const detail = columns.filter((c) => !["code", "name"].includes(c.key));
  return (
    <>
      {/* Celular: una tarjeta por fila (más de 4 columnas no caben). */}
      <ul className="flex flex-col gap-2 sm:hidden">
        {rows.map((r, i) => (
          <li key={`${r.code}-${r.lot || ""}-${i}`} className="rounded-2xl border border-slate-200 bg-white p-3">
            <p className="font-mono text-xs font-semibold text-slate-700">{r.code}</p>
            <p className="text-sm text-slate-800">{r.name}</p>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              {detail.map((c) => (
                <div key={c.key} className="flex flex-col">
                  <dt className="text-slate-600">{c.label}</dt>
                  <dd className={`font-semibold ${c.key === "difference" ? diffTone(r[c.key]) : "text-slate-800"}`}>{diffText(c, r[c.key])}</dd>
                </div>
              ))}
            </dl>
            {onRecount && (
              <button type="button" onClick={() => onRecount(r.code)} className="mt-3 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50">
                {actionLabel}
              </button>
            )}
          </li>
        ))}
      </ul>
    <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white sm:block">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
          <tr>
            {columns.map((c) => <th key={c.key} className={`px-3 py-2 ${c.num ? "text-right" : "text-left"}`}>{c.label}</th>)}
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.code}-${r.lot || ""}-${i}`} className="border-t border-slate-100 hover:bg-slate-50">
              {columns.map((c) => {
                const v = r[c.key];
                const tone = c.key === "difference" ? diffTone(v) : "text-slate-700";
                return (
                  <td key={c.key} className={`px-3 py-2 ${c.num ? `text-right tabular-nums ${tone}` : "text-slate-700"} ${c.key === "code" ? "whitespace-nowrap font-mono text-xs" : ""}`}>
                    {diffText(c, v)}
                  </td>
                );
              })}
              <td className="px-3 py-2 text-right">
                {onRecount && (
                  <button type="button" onClick={() => onRecount(r.code)} className="whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    {actionLabel}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

const QTY_COLUMNS = [
  { key: "code", label: "Código" }, { key: "name", label: "Material" }, { key: "system", label: "Sistema", num: true },
  { key: "counted", label: "Contado", num: true }, { key: "difference", label: "Diferencia", num: true },
  { key: "coordinates", label: "Coordenada" }, { key: "locations", label: "Ubicación" }, { key: "note", label: "Observación" },
];
const UNCOUNTED_COLUMNS = [
  { key: "code", label: "Código" }, { key: "name", label: "Material" }, { key: "system", label: "Stock sistema", num: true },
];
const LOT_COLUMNS = [
  { key: "code", label: "Código" }, { key: "name", label: "Material" }, { key: "lot", label: "Lote" }, { key: "kind", label: "Tipo" },
  { key: "system", label: "Sistema", num: true }, { key: "counted", label: "Contado", num: true }, { key: "difference", label: "Diferencia", num: true },
  { key: "note", label: "Observación" },
];

export default function InventoryCountPage() {
  const [ws, setWs] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("count");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(PAGE);
  const [diff, setDiff] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirmDialog();
  const [lastLocation, setLastLocation] = useState(readLocation);
  const [showUncounted, setShowUncounted] = useState(false);
  const [uncountedLimit, setUncountedLimit] = useState(PAGE);
  const [history, setHistory] = useState(null);
  const [showExtra, setShowExtra] = useState(false);
  const { user } = useAuth();
  const me = Number(user?.id);

  const load = useCallback(async () => {
    try {
      setWs(await getInventoryCountWorkspace());
      setError("");
    } catch (e) {
      setError(e?.response?.status === 403 ? "forbidden" : apiMessage(e, "No se pudo cargar la toma. Intenta con Actualizar."));
    } finally {
      setLoading(false);
    }
  }, []);

  const countId = ws?.count?.id;
  const canReview = Boolean(ws?.access?.can_review);

  const loadDiff = useCallback(async () => {
    if (!countId || !canReview) return;
    try {
      setDiff(await getInventoryCountDifferences(countId));
    } catch (e) {
      setError(apiMessage(e, "No se pudieron calcular las diferencias"));
    }
  }, [countId, canReview]);

  useEffect(() => { load(); }, [load]);

  const canReviewNow = Boolean(ws?.access?.can_review);
  const openId = ws?.count?.id;
  // Tomas anteriores (solo quien revisa); se recarga al abrir o cerrar una toma.
  useEffect(() => {
    if (!canReviewNow) return;
    listInventoryCounts().then(setHistory).catch(() => setHistory([]));
  }, [canReviewNow, openId]);

  const onSaved = useCallback((loc) => {
    if (loc) {
      setLastLocation(loc);
      try { localStorage.setItem(LOCATION_KEY, loc); } catch { /* sin almacenamiento */ }
    }
    load();
  }, [load]);
  // En vivo: la pestaña abierta se refresca sola (los demás también están contando).
  useEffect(() => {
    const id = setInterval(() => (tab === "diff" ? loadDiff() : load()), tab === "diff" ? LIVE_MS : LIVE_MS * 4);
    if (tab === "diff") loadDiff();
    return () => clearInterval(id);
  }, [tab, load, loadDiff]);

  const linesByCode = useMemo(() => {
    const map = new Map();
    (ws?.lines || []).forEach((l) => map.set(l.product_code, [...(map.get(l.product_code) || []), l]));
    return map;
  }, [ws?.lines]);

  // Productos del sistema + los contados que el sistema no tiene (fuera de la lista).
  const products = useMemo(() => {
    const list = ws?.products || [];
    const known = new Set(list.map((p) => p.code));
    const extras = new Map();
    (ws?.lines || []).forEach((l) => {
      if (!known.has(l.product_code)) extras.set(l.product_code, { code: l.product_code, name: l.product_name, notInSystem: true });
    });
    return [...extras.values(), ...list];
  }, [ws?.products, ws?.lines]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (q && !p.code.toLowerCase().includes(q) && !String(p.name || "").toLowerCase().includes(q)) return false;
      if (filter === "pending") return !linesByCode.has(p.code);
      if (filter === "done") return linesByCode.has(p.code);
      if (filter === "mine") return (linesByCode.get(p.code) || []).some((l) => Number(l.counted_by) === me || Number(l.updated_by) === me);
      return true;
    });
  }, [products, search, filter, linesByCode, me]);

  const startCount = async () => {
    setBusy(true);
    try { await openInventoryCount(); await load(); } catch (e) { setError(apiMessage(e, "No se pudo abrir la toma")); } finally { setBusy(false); }
  };
  const closeCount = async () => {
    if (!(await confirm({ title: "Cerrar toma física", description: "Nadie podrá agregar ni corregir conteos. Descarga antes el reporte de descuadres.", confirmLabel: "Cerrar toma", destructive: true }))) return;
    setBusy(true);
    try { await closeInventoryCount(countId); setDiff(null); setTab("count"); await load(); } catch (e) { setError(apiMessage(e, "No se pudo cerrar la toma")); } finally { setBusy(false); }
  };
  const download = async (id = countId) => {
    setBusy(true);
    try { await downloadInventoryCountReport(id); } catch (e) { setError("No se pudo descargar el reporte"); } finally { setBusy(false); }
  };
  const recount = (code) => { setSearch(code); setFilter("all"); setTab("count"); };

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <div className="h-28 animate-pulse rounded-3xl bg-slate-100" />
        <div className="h-96 animate-pulse rounded-3xl bg-slate-100" />
      </div>
    );
  }

  if (error === "forbidden") {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <EmptyIllustrated icon={FiLock} tone="slate" title="Pantalla del área Finance & Business Operations"
          description="Tu rol no participa en la toma física de inventario. Si deberías tener acceso, pide a TI que revise tu rol." />
      </div>
    );
  }

  const count = ws?.count;
  const counted = linesByCode.size;
  const total = ws?.products?.length || 0;
  const tabs = [
    { key: "count", label: "Conteo", icon: FiClipboard, count: counted },
    ...(canReview ? [{ key: "diff", label: "Diferencias", icon: FiAlertTriangle, count: diff?.summary?.with_differences, disabled: !count }] : []),
  ];

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 pb-24">
      {confirmDialog}
      <PageHero
        eyebrow="Finance & Business Operations"
        title="Toma física de inventario"
        subtitle={count
          ? `${count.title}. Registra lo que ves en bodega: cantidad, lote, coordenada y ubicación. Si un producto tiene varios lotes, agrega una línea por lote.`
          : "No hay una toma abierta. Cuando se abra, aquí aparecerán todos los productos para contar."}
        icon={FiClipboard}
        accents={[FiLayers, FiMapPin]}
        chips={[count && { label: `${counted} de ${total} productos contados`, icon: FiCheckCircle }]}
        actions={
          <>
            <HeroButton icon={FiRefreshCw} onClick={() => (tab === "diff" ? loadDiff() : load())}>Actualizar</HeroButton>
            {canReview && count && <HeroButton icon={FiDownload} onClick={() => download()} disabled={busy}>Descargar descuadres</HeroButton>}
            {canReview && count && <HeroButton icon={FiLock} onClick={closeCount} disabled={busy}>Cerrar toma</HeroButton>}
            {canReview && !count && <HeroButton icon={FiPlay} primary onClick={startCount} disabled={busy}>Abrir toma física</HeroButton>}
          </>
        }
      />

      {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      {!count ? (
        <EmptyIllustrated icon={FiClipboard} tone="sky" title="Sin toma abierta"
          description={canReview ? "Abre una toma física con el botón de arriba para que el equipo empiece a contar." : "Un responsable del área abre la toma; luego podrás registrar tu conteo aquí."}
          />
      ) : (
        <>
          <AnimatedTabs tabs={tabs} active={tab} onChange={setTab} layoutId="inventory-count-tabs" />

          {tab === "count" && (
            <SectionCard icon={FiClipboard} tone="bg-blue-50 text-blue-600" title="Productos a contar"
              subtitle="Código y material vienen del sistema; completa los demás datos. No se muestra el stock para no condicionar el conteo.">
              <div className="p-4 sm:p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <label className="relative flex-1">
                  <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} aria-hidden="true" />
                  <input className={`${field} pl-9 pr-3`} placeholder="Buscar por código o material" value={search}
                    onChange={(e) => { setSearch(e.target.value); setLimit(PAGE); }} />
                </label>
                <select className={`${input} sm:w-48`} value={filter} onChange={(e) => { setFilter(e.target.value); setLimit(PAGE); }} aria-label="Filtrar">
                  <option value="all">Todos</option>
                  <option value="pending">Sin contar</option>
                  <option value="done">Ya contados</option>
                  <option value="mine">Contados por mí</option>
                </select>
                {count.status === "open" && (
                  <button type="button" onClick={() => setShowExtra((v) => !v)} aria-expanded={showExtra}
                    className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:min-h-[36px]">
                    {showExtra ? <FiX size={14} aria-hidden="true" /> : <FiPlus size={14} aria-hidden="true" />} Producto fuera de la lista
                  </button>
                )}
              </div>
              {showExtra && count.status === "open" && (
                <div className="mt-3 overflow-hidden rounded-2xl border border-amber-200 bg-amber-50/40">
                  <p className="px-4 pt-3 text-xs text-amber-800">
                    Para lo que está en bodega pero no sale en la lista. Escribe el código y el nombre como aparecen en la caja; saldrá en Diferencias como «No está en sistema».
                  </p>
                  <ProductRow key="__extra" product={{ code: "", name: "", extra: true }} lines={[]} disabled={false} onSaved={onSaved} onError={setError}
                    defaultLocation={lastLocation} confirm={confirm} />
                </div>
              )}
              <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="hidden bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600 lg:grid lg:grid-cols-[110px_minmax(0,1fr)_110px_130px_120px_140px_110px] lg:gap-2">
                  <span>Código</span><span>Material</span><span>Cantidad</span><span>Lote</span><span>Coordenada</span><span>Ubicación</span><span />
                </div>
                {filtered.length === 0 ? (
                  <div className="p-4">
                    <EmptyIllustrated icon={FiSearch} tone="slate" title="Sin productos"
                      description={search || filter !== "all" ? "Quita filtros o cambia la búsqueda. Si el producto está en bodega pero no en la lista, usa «Producto fuera de la lista»." : "No hay inventario vigente cargado."} />
                  </div>
                ) : (
                  filtered.slice(0, limit).map((p) => (
                    <ProductRow key={p.code} product={p} lines={linesByCode.get(p.code) || []} disabled={count.status !== "open"} onSaved={onSaved} onError={setError}
                      defaultLocation={lastLocation} confirm={confirm} />
                  ))
                )}
              </div>
              {filtered.length > limit && (
                <button type="button" onClick={() => setLimit((l) => l + PAGE)}
                  className="mt-3 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  Ver más ({filtered.length - limit} restantes)
                </button>
              )}
              </div>
            </SectionCard>
          )}

          {tab === "diff" && canReview && (
            !diff ? <div className="h-64 animate-pulse rounded-3xl bg-slate-100" /> : (
              <>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <KpiTile icon={FiClipboard} tone="bg-sky-50 text-sky-600" label="Contados" value={diff.summary.counted} index={0} />
                  <KpiTile icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Cuadrados" value={diff.summary.squared} hint="Salen del reconteo" index={1} />
                  <KpiTile icon={FiAlertTriangle} tone="bg-rose-50 text-rose-600" label="Con diferencia" value={diff.summary.with_differences} hint="Para reconteo" index={2} />
                  <KpiTile icon={FiSearch} tone="bg-amber-50 text-amber-600" label="Sin contar" value={diff.summary.uncounted}
                    hint={showUncounted ? "Toca para ocultar la lista" : "Toca para ver cuáles"} active={showUncounted}
                    onClick={() => setShowUncounted((v) => !v)} index={3} />
                </div>
                {showUncounted && (
                  <SectionCard icon={FiSearch} tone="bg-amber-50 text-amber-600" title={`Sin contar (${diff.uncounted.length})`}
                    subtitle="Tienen stock en el sistema y nadie los ha contado todavía." index={1}>
                    <div className="p-4 sm:p-5">
                      {diff.uncounted.length
                        ? (
                          <>
                            <DiffTable columns={UNCOUNTED_COLUMNS} rows={diff.uncounted.slice(0, uncountedLimit)} onRecount={recount} actionLabel="Contar" />
                            {diff.uncounted.length > uncountedLimit && (
                              <button type="button" onClick={() => setUncountedLimit((l) => l + PAGE)}
                                className="mt-3 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50">
                                Ver más ({diff.uncounted.length - uncountedLimit} restantes)
                              </button>
                            )}
                          </>
                        )
                        : <EmptyIllustrated icon={FiCheckCircle} tone="emerald" title="Todo contado" description="Cada producto con stock tiene al menos una línea." />}
                    </div>
                  </SectionCard>
                )}
                <p className="text-xs text-slate-600">Se actualiza solo cada 5 segundos. Al recontar y cuadrar, el producto pasa a Cuadrados y deja de salir aquí y en el reporte.</p>
                <SectionCard icon={FiLayers} tone="bg-rose-50 text-rose-600" title="Diferencias en cantidades" subtitle="Total contado del producto contra el stock del sistema." index={1}>
                  {diff.quantity.length ? <div className="p-4 sm:p-5"><DiffTable columns={QTY_COLUMNS} rows={diff.quantity} onRecount={recount} /></div>
                    : <div className="p-4 sm:p-5"><EmptyIllustrated icon={FiCheckCircle} tone="emerald" title="Sin diferencias de cantidad" description="Todo lo contado coincide en total con el sistema." /></div>}
                </SectionCard>
                <SectionCard icon={FiClipboard} tone="bg-amber-50 text-amber-600" title="Diferencias en lotes" subtitle="Lotes que no están en sistema, que no se encontraron o cuya cantidad no coincide." index={2}>
                  {diff.lots.length ? <div className="p-4 sm:p-5"><DiffTable columns={LOT_COLUMNS} rows={diff.lots} onRecount={recount} /></div>
                    : <div className="p-4 sm:p-5"><EmptyIllustrated icon={FiCheckCircle} tone="emerald" title="Sin diferencias de lote" description="Cada lote contado coincide con el sistema." /></div>}
                </SectionCard>
                <SectionCard icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" title={`Cuadrados (${diff.squared.length})`} subtitle="Ya coinciden en cantidad y lotes; no forman parte del reconteo ni del informe final." index={3}>
                  {diff.squared.length ? <div className="p-4 sm:p-5"><DiffTable columns={QTY_COLUMNS.filter((c) => !["difference", "note"].includes(c.key))} rows={diff.squared} /></div>
                    : <div className="p-4 sm:p-5"><EmptyIllustrated icon={FiClipboard} tone="slate" title="Aún nada cuadrado" description="Cuando un producto contado coincida con el sistema aparecerá aquí." /></div>}
                </SectionCard>
              </>
            )
          )}
        </>
      )}

      {canReview && history?.some((h) => h.status === "closed") && (
        <SectionCard icon={FiClock} tone="bg-indigo-50 text-indigo-600" title="Tomas anteriores"
          subtitle="Descarga el reporte de descuadres de cualquier toma cerrada.">
          <ul className="divide-y divide-slate-100">
            {history.filter((h) => h.status === "closed").map((h) => (
              <li key={h.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-800">{h.title}</p>
                  <p className="text-xs text-slate-600">{fmtDate(h.opened_at)} → {fmtDate(h.closed_at)} · {h.lines} {h.lines === 1 ? "línea" : "líneas"}</p>
                </div>
                <button type="button" disabled={busy} onClick={() => download(h.id)}
                  className="inline-flex min-h-[40px] flex-none items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 sm:min-h-[36px]">
                  <FiDownload size={14} aria-hidden="true" /> Descuadres
                </button>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
    </div>
  );
}
