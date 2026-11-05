import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiAlertCircle, FiArchive, FiDollarSign, FiRefreshCw, FiTruck } from "react-icons/fi";
import { useSearchParams } from "react-router-dom";

import { useAuth } from "../../../core/auth/AuthContext";
import { listConsumableEconomics, listConsumableFilesOverview } from "../../../core/api/consumableFilesApi";
import ConsumableFilesTab from "../purchases-workspace/expediente/tabs/ConsumableFilesTab";

const normalizeRoles = (user) => {
  const raw = user?.roles ?? user?.role ?? user?.scope ?? [];
  return (Array.isArray(raw) ? raw : [raw])
    .flatMap((item) => String(item || "").split(/[,\s]+/))
    .map((item) => item.toLowerCase().trim())
    .filter(Boolean);
};

const money = (value) => Number(value || 0).toLocaleString("es-EC", { style: "currency", currency: "USD" });
const fmt = (value) => Number(value || 0).toLocaleString("es-EC", { maximumFractionDigits: 3 });

const TABS = [
  { id: "dispatch", label: "Por despachar", icon: FiTruck, match: (f) => f.orders_ready_dispatch + f.orders_partial > 0 },
  { id: "extra", label: "Excedentes por aprobar", icon: FiAlertCircle, match: (f) => f.orders_pending_extra > 0 },
  { id: "files", label: "Expedientes", icon: FiArchive, match: (f) => f.status === "registered" },
  { id: "economics", label: "Resumen economico", icon: FiDollarSign },
];

const defaultTabFor = (roles) => {
  if (roles.includes("jefe_logistica")) return "dispatch";
  if (roles.includes("jefe_operaciones")) return "extra";
  return "files";
};

/** Bandejas de Control de Consumibles por rol + resumen economico. */
const ConsumablesControlPage = () => {
  const { user } = useAuth();
  const roles = useMemo(() => normalizeRoles(user), [user]);
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || defaultTabFor(roles);
  const selectedFileId = params.get("file");

  const [overview, setOverview] = useState({ items: [] });
  const [economics, setEconomics] = useState([]);
  const [period, setPeriod] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [ov, eco] = await Promise.all([listConsumableFilesOverview(), listConsumableEconomics()]);
      setOverview(ov || { items: [] });
      setEconomics(eco || []);
    } catch (loadError) {
      setError(loadError?.response?.data?.message || "No se pudo cargar el control de consumibles");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const setQuery = (next) => setParams((prev) => {
    const merged = new URLSearchParams(prev);
    Object.entries(next).forEach(([key, value]) => (value ? merged.set(key, value) : merged.delete(key)));
    return merged;
  });

  const items = overview.items || [];
  const counts = Object.fromEntries(TABS.filter((t) => t.match).map((t) => [t.id, items.filter(t.match).length]));
  const activeTab = TABS.find((t) => t.id === tab) || TABS[2];
  const listed = activeTab.match ? items.filter(activeTab.match) : [];

  const periods = useMemo(() => Array.from(new Set(economics.map((row) => row.period))).sort().reverse(), [economics]);
  const ecoRows = economics.filter((row) => !period || row.period === period);
  const ecoTotal = ecoRows.reduce((acc, row) => ({
    value: acc.value + row.sent_value,
    units: acc.units + row.sent_units,
    unpriced: acc.unpriced + row.unpriced_units,
  }), { value: 0, units: 0, unpriced: 0 });

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink-slate">Control de Consumibles</h1>
          <p className="text-sm text-warm-ash">Pedidos, despachos con egreso, saldos contra el maximo contratado y valor enviado.</p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex min-h-10 items-center gap-2 self-start rounded-2xl border border-soft-border bg-white px-4 text-sm font-semibold text-ink-slate hover:bg-paper-white"
        >
          <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Actualizar
        </button>
      </header>

      <nav className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = t.id === activeTab.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setQuery({ tab: t.id, file: null })}
              className={`inline-flex min-h-10 items-center gap-2 rounded-2xl px-4 text-sm font-semibold transition ${active ? "bg-action-blue text-white" : "bg-white text-ink-slate ring-1 ring-soft-border hover:bg-paper-white"}`}
            >
              <Icon size={14} />
              {t.label}
              {counts[t.id] !== undefined && (
                <span className={`rounded-full px-2 text-xs ${active ? "bg-white/20" : "bg-slate-100"}`}>{counts[t.id]}</span>
              )}
            </button>
          );
        })}
      </nav>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      {activeTab.id === "economics" ? (
        <section className="rounded-2xl border border-soft-border bg-white p-5 shadow-ambient">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.08em] text-warm-ash">Valor enviado{period ? ` · ${period}` : " · todos los periodos"}</p>
              <p className="mt-1 text-2xl font-semibold text-ink-slate">{money(ecoTotal.value)}</p>
              <p className="text-xs text-warm-ash">
                {fmt(ecoTotal.units)} unidades enviadas
                {ecoTotal.unpriced > 0 && <span className="text-caution-amber"> · {fmt(ecoTotal.unpriced)} sin precio (no suman al valor)</span>}
              </p>
            </div>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="min-h-10 rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="">Todos los periodos</option>
              {periods.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          {!ecoRows.length ? (
            <p className="mt-4 text-sm text-warm-ash">Todavia no hay despachos registrados.</p>
          ) : (
            <ul className="mt-4 divide-y divide-soft-border rounded-2xl border border-soft-border">
              {ecoRows.map((row) => (
                <li key={`${row.file_id}:${row.period}`}>
                  <button
                    type="button"
                    onClick={() => setQuery({ tab: "files", file: row.file_id })}
                    className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-paper-white"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink-slate">{row.process_name}</span>
                      <span className="text-xs text-warm-ash">Periodo {row.period} · {fmt(row.sent_units)} ud</span>
                    </span>
                    <span className="text-right">
                      <span className="block font-mono text-sm font-semibold text-ink-slate">{money(row.sent_value)}</span>
                      {row.unpriced_units > 0 && <span className="text-[11px] text-caution-amber">{fmt(row.unpriced_units)} ud sin precio</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
          <aside className="space-y-2">
            {!loading && !listed.length && (
              <p className="rounded-2xl border border-dashed border-soft-border bg-white px-4 py-6 text-center text-sm text-warm-ash">
                No hay expedientes en esta bandeja.
              </p>
            )}
            {listed.map((file) => {
              const active = String(file.id) === String(selectedFileId);
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setQuery({ file: file.id })}
                  className={`w-full rounded-2xl border px-4 py-3 text-left transition ${active ? "border-action-blue bg-blue-50/60" : "border-soft-border bg-white hover:bg-paper-white"}`}
                >
                  <p className="truncate text-sm font-semibold text-ink-slate">{file.process_name}</p>
                  <p className="text-xs text-warm-ash">
                    {file.latest_order_period ? `Ultimo pedido ${file.latest_order_period}` : "Sin pedidos"} · {file.total_lines} items
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1 text-[11px] font-semibold">
                    {file.orders_ready_dispatch > 0 && <span className="rounded-full bg-sky-100 px-2 text-sky-800">{file.orders_ready_dispatch} listo(s)</span>}
                    {file.orders_partial > 0 && <span className="rounded-full bg-orange-100 px-2 text-orange-800">{file.orders_partial} parcial(es)</span>}
                    {file.orders_pending_extra > 0 && <span className="rounded-full bg-amber-100 px-2 text-amber-800">{file.orders_pending_extra} excedente(s)</span>}
                  </div>
                </button>
              );
            })}
          </aside>
          <main className="min-w-0">
            {selectedFileId ? (
              <ConsumableFilesTab key={selectedFileId} fileId={selectedFileId} type="standalone" userRoles={roles} />
            ) : (
              <div className="rounded-2xl border border-dashed border-soft-border bg-white px-6 py-16 text-center text-sm text-warm-ash">
                Selecciona un expediente para ver su control, pedidos y despachos.
              </div>
            )}
          </main>
        </div>
      )}
    </div>
  );
};

export default ConsumablesControlPage;
