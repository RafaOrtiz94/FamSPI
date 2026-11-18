import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiAlertCircle, FiArchive, FiDollarSign, FiEdit3, FiPlus, FiRefreshCw, FiSearch, FiTruck } from "react-icons/fi";
import { useSearchParams } from "react-router-dom";

import { useAuth } from "../../../core/auth/AuthContext";
import { getConsumableKpis, listConsumableEconomics, listConsumableFilesOverview } from "../../../core/api/consumableFilesApi";
import ConsumableKpiStrip from "./ConsumableKpiStrip";
import ConsumableFilesTab from "../purchases-workspace/expediente/tabs/ConsumableFilesTab";
import NewConsumableFileModal from "./NewConsumableFileModal";
import LotTraceView from "./LotTraceView";
import InventoryFreshnessBanner from "../product-inventory/InventoryFreshnessBanner";
import { getProductInventoryStatus } from "../../../core/api/productInventoryApi";

const INVENTORY_ROLES = ["jefe_logistica", "logistica", "jefe_operaciones", "operaciones"];

const normalizeRoles = (user) => {
  const raw = user?.roles ?? user?.role ?? user?.scope ?? [];
  return (Array.isArray(raw) ? raw : [raw])
    .flatMap((item) => String(item || "").split(/[,\s]+/))
    .map((item) => item.toLowerCase().trim())
    .filter(Boolean);
};

const money = (value) => Number(value || 0).toLocaleString("es-EC", { style: "currency", currency: "USD" });
const fmt = (value) => Number(value || 0).toLocaleString("es-EC", { maximumFractionDigits: 3 });

// Cada rol ve solo las bandejas de su parte del flujo. Admin ve todo.
const EDITOR_ROLES = ["comercial", "asesor_comercial", "analista_comercial", "backoffice", "backoffice_comercial", "acp_comercial", "jefe_comercial"];
const GERENCIA = ["gerencia", "gerencia_general"];
const TABS = [
  { id: "drafts", label: "Borradores", icon: FiEdit3, roles: EDITOR_ROLES, match: (f) => f.status === "draft" },
  { id: "dispatch", label: "Por despachar", icon: FiTruck, roles: ["jefe_logistica", "logistica"], match: (f) => f.status === "registered" && f.orders_ready_dispatch + f.orders_partial > 0,
    // Cuenta pedidos (igual que el KPI "Pedidos por despachar"), no expedientes.
    count: (f) => f.orders_ready_dispatch + f.orders_partial },
  { id: "extra", label: "Excedentes y canjes", icon: FiAlertCircle, roles: ["jefe_operaciones"], match: (f) => f.orders_pending_extra > 0 || f.swaps_pending > 0 },
  { id: "files", label: "Expedientes", icon: FiArchive, roles: null, match: (f) => f.status === "registered" },
  { id: "lots", label: "Trazabilidad de lotes", icon: FiSearch, roles: ["jefe_operaciones", "operaciones", "jefe_logistica", "logistica", "jefe_comercial", ...GERENCIA] },
  { id: "economics", label: "Resumen economico", icon: FiDollarSign, roles: ["jefe_operaciones", "operaciones", ...GERENCIA] },
];
const isAdmin = (roles) => roles.some((r) => r === "admin" || r === "administrador");
const tabsFor = (roles) => TABS.filter((t) => !t.roles || isAdmin(roles) || t.roles.some((r) => roles.includes(r)));

/** Bandejas de Control de Consumibles por rol + resumen economico. */
const ConsumablesControlPage = () => {
  const { user } = useAuth();
  const roles = useMemo(() => normalizeRoles(user), [user]);
  const [params, setParams] = useSearchParams();
  const visibleTabs = useMemo(() => tabsFor(roles), [roles]);
  // Solo comercial inicia expedientes (el backend rechaza a los demas roles).
  const canCreate = isAdmin(roles) || roles.includes("comercial");
  const canSeeEconomics = visibleTabs.some((t) => t.id === "economics");
  const [createOpen, setCreateOpen] = useState(false);
  // Quien carga el inventario del ERP ve el aviso si la carga no es de hoy.
  const canUploadInventory = INVENTORY_ROLES.some((r) => roles.includes(r));
  const [inventoryStatus, setInventoryStatus] = useState(null);
  useEffect(() => {
    if (!canUploadInventory) return;
    getProductInventoryStatus().then(setInventoryStatus).catch(() => {});
  }, [canUploadInventory]);
  const tab = params.get("tab") || visibleTabs[0].id;
  const selectedFileId = params.get("file");

  const [overview, setOverview] = useState({ items: [] });
  const [economics, setEconomics] = useState([]);
  const [period, setPeriod] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [kpis, setKpis] = useState(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [ov, eco, kpiData] = await Promise.all([
        listConsumableFilesOverview(),
        canSeeEconomics ? listConsumableEconomics() : Promise.resolve([]),
        getConsumableKpis().catch(() => null), // informativo
      ]);
      setOverview(ov || { items: [] });
      setKpis(kpiData);
      setEconomics(eco || []);
    } catch (loadError) {
      setError(loadError?.response?.data?.message || "No se pudo cargar el control de consumibles");
    } finally {
      setLoading(false);
    }
  }, [canSeeEconomics]);

  useEffect(() => { load(); }, [load]);

  const setQuery = (next) => setParams((prev) => {
    const merged = new URLSearchParams(prev);
    Object.entries(next).forEach(([key, value]) => (value ? merged.set(key, value) : merged.delete(key)));
    return merged;
  });

  const items = overview.items || [];
  // Un borrador recien registrado pasa a la bandeja de expedientes.
  const selectedStatus = items.find((f) => String(f.id) === String(params.get("file")))?.status;
  useEffect(() => {
    if (tab === "drafts" && selectedStatus && selectedStatus !== "draft") setQuery({ tab: "files" });
  }, [tab, selectedStatus]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = Object.fromEntries(visibleTabs.filter((t) => t.match).map((t) => [t.id, t.count ? items.filter(t.match).reduce((sum, f) => sum + t.count(f), 0) : items.filter(t.match).length]));
  const activeTab = visibleTabs.find((t) => t.id === tab) || visibleTabs[0];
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
          <p className="text-sm text-warm-ash">Expedientes, pedidos mensuales, despachos con egreso y saldos contra el maximo contratado.</p>
        </div>
        <div className="flex gap-2 self-start">
        {canCreate && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex min-h-10 items-center gap-2 rounded-2xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            <FiPlus size={14} />
            Nuevo expediente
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

      <InventoryFreshnessBanner status={inventoryStatus} uploadHref="/dashboard/inventario-producto?tab=imports" compact />

      <ConsumableKpiStrip kpis={kpis} />

      <NewConsumableFileModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(file) => {
          setCreateOpen(false);
          load();
          setQuery({ tab: "drafts", file: file.id });
        }}
      />

      <nav className="flex flex-wrap gap-2">
        {visibleTabs.map((t) => {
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

      {activeTab.id === "lots" ? <LotTraceView /> : activeTab.id === "economics" ? (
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
                      <span className="block break-words text-sm font-medium text-ink-slate">{row.process_name}</span>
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
                  <p className="break-words text-sm font-semibold text-ink-slate">{file.process_name}</p>
                  {file.advisor_name && (
                    <p className="break-words text-xs text-ink-slate">
                      Responsable: <strong className="font-semibold">{file.advisor_name}</strong>
                    </p>
                  )}
                  <p className="text-xs text-warm-ash">
                    {file.latest_order_period ? `Ultimo pedido ${file.latest_order_period}` : "Sin pedidos"} · {file.total_lines} items
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1 text-[11px] font-semibold">
                    {file.orders_ready_dispatch > 0 && <span className="rounded-full bg-sky-100 px-2 text-sky-800">{file.orders_ready_dispatch} listo(s)</span>}
                    {file.orders_partial > 0 && <span className="rounded-full bg-orange-100 px-2 text-orange-800">{file.orders_partial} parcial(es)</span>}
                    {file.orders_pending_extra > 0 && <span className="rounded-full bg-amber-100 px-2 text-amber-800">{file.orders_pending_extra} excedente(s)</span>}
                    {file.swaps_pending > 0 && <span className="rounded-full bg-violet-100 px-2 text-violet-800">{file.swaps_pending} canje(s)</span>}
                  </div>
                </button>
              );
            })}
          </aside>
          <main className="min-w-0">
            {selectedFileId ? (
              <ConsumableFilesTab key={selectedFileId} fileId={selectedFileId} type="standalone" userRoles={roles} onChanged={load} />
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
