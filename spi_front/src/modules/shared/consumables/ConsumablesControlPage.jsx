import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiAlertCircle, FiArchive, FiCheckCircle, FiClock, FiDollarSign, FiEdit3, FiFileText, FiPackage, FiPlus, FiRefreshCw, FiRepeat, FiSearch, FiTruck } from "react-icons/fi";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { useSearchParams } from "react-router-dom";

import { useAuth } from "../../../core/auth/AuthContext";
import { getConsumableKpis, listConsumableEconomics, listConsumableFilesOverview } from "../../../core/api/consumableFilesApi";
import ConsumableKpiStrip from "./ConsumableKpiStrip";
import ConsumableFilesTab from "../purchases-workspace/expediente/tabs/ConsumableFilesTab";
import NewConsumableFileModal from "./NewConsumableFileModal";
import LotTraceView from "./LotTraceView";
import ErpDispatchesView from "./ErpDispatchesView";
import ConsumableLeadTimesView from "./ConsumableLeadTimesView";
import SupplyShortagesView from "./SupplyShortagesView";
import ConsumableEmptyState from "./ConsumableVisuals";
import InventoryFreshnessBanner from "../product-inventory/InventoryFreshnessBanner";
import { getProductInventoryStatus } from "../../../core/api/productInventoryApi";
import { fmtQty } from "./UnitEquivalence";

const INVENTORY_ROLES = ["jefe_logistica", "logistica", "jefe_operaciones", "operaciones"];

const normalizeRoles = (user) => {
  const raw = user?.roles ?? user?.role ?? user?.scope ?? [];
  // Incluye roles extra (ej. backoffice_comercial otorgado a un financiero).
  return [...(Array.isArray(raw) ? raw : [raw]), ...(Array.isArray(user?.extra_roles) ? user.extra_roles : [])]
    .flatMap((item) => String(item || "").split(/[,\s]+/))
    .map((item) => item.toLowerCase().trim())
    .filter(Boolean);
};

const money = (value) => Number(value || 0).toLocaleString("es-EC", { style: "currency", currency: "USD" });
const fmt = fmtQty;

// Cada rol ve solo las bandejas de su parte del flujo. Admin ve todo.
const EDITOR_ROLES = ["comercial", "asesor_comercial", "analista_comercial", "backoffice", "acp_comercial", "jefe_comercial"];
// Flujo 2026-11-25: comercial pide -> backoffice_comercial carga inventario y registra egreso + factura -> jefe_logistica despacha.
// "Por facturar" queda solo para egresos anteriores al cambio que siguen sin factura.
const toInvoice = (f) => f.dispatches_to_invoice > 0;
const GERENCIA = ["gerencia", "gerencia_general"];
const TABS = [
  { id: "drafts", label: "Borradores", icon: FiEdit3, roles: EDITOR_ROLES, match: (f) => f.status === "draft" },
  { id: "egress", label: "Por egresar", icon: FiFileText, roles: ["backoffice_comercial"], match: (f) => f.status === "registered" && f.orders_to_egress > 0,
    count: (f) => f.orders_to_egress },
  { id: "dispatch", label: "Por despachar", icon: FiTruck, roles: ["jefe_logistica", "logistica"], match: (f) => f.dispatches_to_ship > 0,
    // Cuenta egresos (igual que el KPI "Egresos por despachar"), no expedientes.
    count: (f) => f.dispatches_to_ship },
  { id: "receipts", label: "Diferencias", icon: FiAlertCircle, roles: ["jefe_logistica"], match: (f) => f.receipts_to_resolve > 0, count: (f) => f.receipts_to_resolve, hideEmpty: true },
  { id: "billing", label: "Por facturar", icon: FiFileText, roles: ["backoffice_comercial"], match: toInvoice, count: (f) => f.dispatches_to_invoice, hideEmpty: true },
  { id: "extra", label: "Excedentes y canjes", icon: FiAlertCircle, roles: ["jefe_operaciones"], match: (f) => f.orders_pending_extra > 0 || f.swaps_pending > 0 },
  { id: "files", label: "Expedientes", icon: FiArchive, roles: null, match: (f) => f.status === "registered" },
  { id: "silver", label: "Egresos de Silver", icon: FiRepeat, roles: ["backoffice_comercial", "jefe_operaciones", "operaciones", ...GERENCIA] },
  { id: "lots", label: "Trazabilidad de lotes", icon: FiSearch, roles: ["jefe_operaciones", "operaciones", "jefe_financiero", "jefe_logistica", "logistica", "jefe_comercial", ...GERENCIA] },
  { id: "shortage", label: "Sin stock", icon: FiPackage, roles: ["jefe_operaciones", "operaciones", "backoffice_comercial", ...GERENCIA] },
  { id: "times", label: "Tiempos", icon: FiClock, roles: ["jefe_operaciones", ...GERENCIA] },
  { id: "economics", label: "Resumen economico", icon: FiDollarSign, roles: ["jefe_operaciones", "operaciones", "jefe_financiero", ...GERENCIA] },
];
const EMPTY_TRAY = {
  drafts: { variant: "inbox", title: "No tienes borradores", hint: "Usa Nuevo expediente para empezar el control de un contrato." },
  egress: { variant: "done", title: "Nada por egresar", hint: "Cada pedido aprobado aparecera aqui hasta que subas el inventario del ERP y registres su egreso y factura." },
  receipts: { variant: "done", title: "Sin diferencias por resolver", hint: "Cuando un cliente reporte una diferencia en su recepcion aparecera aqui para reponer o cerrar con motivo." },
  dispatch: { variant: "done", title: "Todo despachado", hint: "No hay egresos registrados por backoffice esperando salida de bodega." },
  billing: { variant: "done", title: "Nada por facturar", hint: "Egresos anteriores al cambio de flujo que siguen sin factura." },
  extra: { variant: "done", title: "Sin pendientes de revision", hint: "No hay excedentes ni canjes esperando tu decision." },
  files: { variant: "inbox", title: "Aun no hay expedientes registrados", hint: "Los expedientes aparecen aqui cuando el asesor los registra." },
};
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
  const tab = params.get("tab") || "";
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
  // Sin pestaña elegida se abre la primera bandeja con trabajo pendiente (o Expedientes), nunca una vacia.
  const activeTab = visibleTabs.find((t) => t.id === tab)
    || visibleTabs.find((t) => t.match && counts[t.id] > 0)
    || visibleTabs.find((t) => t.id === "files")
    || visibleTabs[0];
  const listed = activeTab.match ? items.filter(activeTab.match) : [];

  const periods = useMemo(() => Array.from(new Set(economics.map((row) => row.period))).sort().reverse(), [economics]);
  const ecoRows = economics.filter((row) => !period || row.period === period);
  const ecoTotal = ecoRows.reduce((acc, row) => ({
    value: acc.value + row.sent_value,
    units: acc.units + row.sent_units,
    unpriced: acc.unpriced + row.unpriced_units,
  }), { value: 0, units: 0, unpriced: 0 });

  return (
    <MotionConfig reducedMotion="user">
    <div className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink-slate">Control de Consumibles</h1>
          <p className="text-sm text-warm-ash">Expedientes, pedidos, despachos con egreso y saldos contra el maximo contratado.</p>
        </div>
        <div className="flex flex-wrap gap-2 self-start">
        {canCreate && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex min-h-10 items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white shadow-ambient transition hover:bg-blue-700 active:scale-[0.97]"
          >
            <FiPlus size={14} />
            Nuevo expediente
          </button>
        )}
        <button
          type="button"
          onClick={load}
          className="inline-flex min-h-10 items-center gap-2 rounded-2xl border border-soft-border bg-white px-4 text-sm font-semibold text-ink-slate transition hover:bg-paper-white active:scale-[0.97]"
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
        {visibleTabs.filter((t) => !t.hideEmpty || counts[t.id] > 0 || t.id === activeTab.id).map((t) => {
          const Icon = t.icon;
          const active = t.id === activeTab.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setQuery({ tab: t.id, file: null })}
              aria-current={active ? "page" : undefined}
              className={`relative inline-flex min-h-10 items-center gap-2 rounded-2xl px-4 text-sm font-semibold transition-colors ${active ? "text-white" : "bg-white text-ink-slate ring-1 ring-soft-border hover:bg-paper-white"}`}
            >
              {active && <motion.span layoutId="consumables-tab-pill" className="absolute inset-0 rounded-2xl bg-action-blue shadow-ambient" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
              <span className="relative inline-flex items-center gap-2">
                <Icon size={14} />
                {t.label}
                {counts[t.id] !== undefined && (
                  <span className={`rounded-full px-2 text-xs tabular-nums ${active ? "bg-white/20" : "bg-slate-100"}`}>{counts[t.id]}</span>
                )}
              </span>
            </button>
          );
        })}
      </nav>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      {activeTab.id === "silver" ? <ErpDispatchesView /> : activeTab.id === "times" ? <ConsumableLeadTimesView /> : activeTab.id === "shortage" ? <SupplyShortagesView /> : activeTab.id === "lots" ? <LotTraceView /> : activeTab.id === "economics" ? (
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
            <ConsumableEmptyState compact variant="dispatch" title="Todavia no hay despachos registrados" hint="El valor enviado se calcula con cada despacho y el precio del contrato." />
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
            {loading && !listed.length && [0, 1, 2].map((i) => (
              <div key={i} className="h-[86px] animate-pulse rounded-2xl border border-soft-border bg-white" aria-hidden="true" />
            ))}
            {!loading && !listed.length && (
              <ConsumableEmptyState
                {...(EMPTY_TRAY[activeTab.id] || EMPTY_TRAY.files)}
                action={activeTab.id === "drafts" && canCreate ? (
                  <button type="button" onClick={() => setCreateOpen(true)} className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-action-blue px-3 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97]">
                    <FiPlus size={13} /> Nuevo expediente
                  </button>
                ) : null}
              />
            )}
            {listed.map((file, index) => {
              const active = String(file.id) === String(selectedFileId);
              return (
                <motion.button
                  key={file.id}
                  type="button"
                  layout="position"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: Math.min(index, 8) * 0.03, ease: "easeOut" }}
                  onClick={() => setQuery({ file: file.id })}
                  aria-current={active ? "true" : undefined}
                  className={`w-full rounded-2xl border px-4 py-3 text-left transition-[background-color,border-color,box-shadow,transform] duration-150 ${active ? "border-action-blue bg-blue-50/60 shadow-ambient" : "border-soft-border bg-white hover:-translate-y-0.5 hover:shadow-hover"}`}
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
                  <div className="mt-2 flex flex-wrap gap-1 text-xs font-semibold">
                    {file.orders_ready_dispatch > 0 && !roles.includes("backoffice_comercial") && <span title="Aprobados, esperan el egreso de backoffice" className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-sky-800"><FiCheckCircle size={11} aria-hidden="true" />{file.orders_ready_dispatch} pedido(s) esperando egreso</span>}
                    {file.orders_partial > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-orange-800"><FiTruck size={11} aria-hidden="true" />{file.orders_partial} pedido(s) a medio enviar</span>}
                    {file.orders_pending_extra > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-amber-800"><FiAlertCircle size={11} aria-hidden="true" />{file.orders_pending_extra} excedente(s) por aprobar</span>}
                    {roles.includes("backoffice_comercial") && file.orders_to_egress > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-action-blue"><FiFileText size={11} aria-hidden="true" />{file.orders_to_egress} por egresar</span>}
                    {file.dispatches_to_ship > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-amber-800"><FiTruck size={11} aria-hidden="true" />{file.dispatches_to_ship} egreso(s) por despachar</span>}
                    {roles.includes("backoffice_comercial") && file.dispatches_to_invoice > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-action-blue"><FiFileText size={11} aria-hidden="true" />{file.dispatches_to_invoice} por facturar</span>}
                    {file.swaps_pending > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-violet-800"><FiRepeat size={11} aria-hidden="true" />{file.swaps_pending} canje(s) por revisar</span>}
                  </div>
                </motion.button>
              );
            })}
          </aside>
          <main className="min-w-0">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={selectedFileId || "empty"}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
              >
                {selectedFileId ? (
                  <ConsumableFilesTab fileId={selectedFileId} type="standalone" userRoles={roles} onChanged={load} />
                ) : (
                  <div>
                    <ConsumableEmptyState variant="select" title="Selecciona un expediente" hint="Elige uno de la lista para ver su control de consumo, pedidos y despachos." />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      )}
    </div>
    </MotionConfig>
  );
};

export default ConsumablesControlPage;
