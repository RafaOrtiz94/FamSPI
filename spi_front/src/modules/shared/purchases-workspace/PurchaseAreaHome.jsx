import React, { useCallback, useEffect, useMemo, useState } from "react";
import personFirstName from "../../../core/utils/personName";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { FiAlertTriangle, FiCheckCircle, FiLayers, FiPackage, FiRefreshCw, FiRepeat, FiShoppingCart, FiTruck, FiZap } from "react-icons/fi";

import { useAuth } from "../../../core/auth/AuthContext";
import { listEquipmentPurchases } from "../../../core/api/equipmentPurchasesApi";
import { listPrivatePurchases } from "../../../core/api/privatePurchasesApi";
import { listConsumableFilesOverview } from "../../../core/api/consumableFilesApi";
import { EmptyIllustrated, HeroButton, PageHero, QuickLinks, SectionCard, StatTile, fadeUp } from "../../../core/ui/components/PageKit";
import { enrichItem, normalizePrivatePurchase, normalizePublicPurchase } from "./PurchasesWorkspace";
import { normalizeRoles } from "./purchaseRoleGroups";
import { getPurchaseStatusLabel } from "./purchaseStatusLabels";
import PermisosStatusWidget from "../solicitudes/components/PermisosStatusWidget";

/*
 * Inicio de las areas que trabajan sobre expedientes de compra (Operaciones y Logistica).
 * "Te toca" usa el mismo computeNextAction del workspace y las bandejas de consumibles usan
 * los mismos criterios que Control de consumibles: una sola verdad sobre lo pendiente.
 */
const WORKSPACE = "/dashboard/purchases/workspace";
const CONSUMABLES = `${WORKSPACE}/consumibles`;

// Bandejas de consumibles por rol (mismas reglas que ConsumablesControlPage).
const TRAYS = [
  { tab: "dispatch", roles: ["jefe_logistica", "logistica"], label: "Egresos por despachar", icon: FiTruck, tone: "bg-amber-50 text-amber-600", count: (f) => f.dispatches_to_ship },
  { tab: "receipts", roles: ["jefe_logistica"], label: "Diferencias del cliente", icon: FiAlertTriangle, tone: "bg-rose-50 text-rose-600", count: (f) => f.receipts_to_resolve },
  { tab: "extra", roles: ["jefe_operaciones"], label: "Excedentes y canjes", icon: FiRepeat, tone: "bg-indigo-50 text-indigo-600", count: (f) => Number(f.orders_pending_extra || 0) + Number(f.swaps_pending || 0) },
];

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
};
const firstName = (user) => personFirstName(user, "equipo");

export default function PurchaseAreaHome({ eyebrow, icon, accents, links, extraTasks = [], extraTile = null, onRefreshExtra, children }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const roles = useMemo(() => normalizeRoles(user), [user]);
  const rawRoles = useMemo(
    () => [user?.role, ...(Array.isArray(user?.extra_roles) ? user.extra_roles : [])].map((r) => String(r || "").toLowerCase()),
    [user],
  );
  const trays = TRAYS.filter((t) => t.roles.some((r) => rawRoles.includes(r)));

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [purchases, setPurchases] = useState([]);
  const [files, setFiles] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    onRefreshExtra?.();
    const [pub, priv, overview] = await Promise.allSettled([listEquipmentPurchases(), listPrivatePurchases({ limit: 200 }), listConsumableFilesOverview()]);
    const rows = (res) => (res.status === "fulfilled" && Array.isArray(res.value) ? res.value : []);
    setPurchases([...rows(pub).map(normalizePublicPurchase), ...rows(priv).map(normalizePrivatePurchase)]);
    setFiles(overview.status === "fulfilled" ? overview.value?.items || [] : []);
    setFailed([pub, priv, overview].some((r) => r.status === "rejected"));
    setLoading(false);
  }, [onRefreshExtra]);

  useEffect(() => {
    load();
  }, [load]);

  const items = useMemo(() => purchases.map((p) => enrichItem(p, roles)), [purchases, roles]);
  const active = items.filter((i) => !i.closed);
  const mine = active.filter((i) => i.myTurn);

  const trayTasks = trays.flatMap((tray) =>
    files
      .filter((f) => Number(tray.count(f) || 0) > 0)
      .map((f) => ({
        key: `${tray.tab}-${f.id}`,
        icon: tray.icon,
        tone: tray.tone,
        title: f.client_name || f.process_name || `Expediente de consumibles ${f.id}`,
        detail: `${tray.label}: ${tray.count(f)}`,
        path: `${CONSUMABLES}?tab=${tray.tab}&file=${f.id}`,
      })),
  );
  const purchaseTasks = mine.map((i) => ({
    key: `${i.type}-${i.id}`,
    icon: FiShoppingCart,
    tone: "bg-blue-50 text-blue-600",
    title: i.title,
    detail: i.myTurn.description || getPurchaseStatusLabel(i.status),
    path: `${WORKSPACE}?requestId=${i.id}&requestType=${i.type}`,
  }));
  const tasks = [...purchaseTasks, ...trayTasks, ...extraTasks];
  const visible = tasks.slice(0, 8);

  const tiles = [
    { label: "Expedientes que te tocan", value: mine.length, hint: "Compras esperando tu paso", icon: FiZap, tone: "bg-blue-50 text-blue-600", path: WORKSPACE },
    ...trays.map((t) => ({
      label: t.label,
      value: files.reduce((sum, f) => sum + Number(t.count(f) || 0), 0),
      hint: "Control de consumibles",
      icon: t.icon,
      tone: t.tone,
      path: `${CONSUMABLES}?tab=${t.tab}`,
    })),
    extraTile,
    { label: "Compras en curso", value: active.length, hint: `${items.length} expedientes en total`, icon: FiLayers, tone: "bg-sky-50 text-sky-600", path: WORKSPACE },
    { label: "Expedientes de consumibles", value: files.filter((f) => f.status === "registered").length, hint: "Registrados", icon: FiPackage, tone: "bg-emerald-50 text-emerald-600", path: CONSUMABLES },
  ].filter(Boolean).slice(0, 4);

  const today = new Date().toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <PageHero
        eyebrow={eyebrow}
        title={`${greeting()}, ${firstName(user)}`}
        subtitle={`Hoy es ${today}. ${loading ? "Revisando lo pendiente…" : tasks.length ? `Tienes ${tasks.length} pendiente${tasks.length === 1 ? "" : "s"}.` : "No tienes pendientes por ahora."}`}
        icon={icon}
        accents={accents}
        chips={[
          !loading && mine.length ? { icon: FiZap, label: `${mine.length} expediente${mine.length === 1 ? "" : "s"} te toca${mine.length === 1 ? "" : "n"}` } : null,
        ]}
        actions={
          <>
            <HeroButton icon={FiRefreshCw} onClick={load} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>
            <HeroButton icon={FiShoppingCart} primary onClick={() => navigate(WORKSPACE)}>Abrir compras</HeroButton>
          </>
        }
      />

      {failed ? (
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          Una parte del panel no se pudo cargar. Intenta con Actualizar.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t, i) => (
          <StatTile key={t.label} index={i} loading={loading} icon={t.icon} tone={t.tone} label={t.label} value={t.value} hint={t.hint} onClick={() => navigate(t.path)} />
        ))}
      </div>

      <SectionCard index={2} icon={FiZap} tone="bg-blue-50 text-blue-600" title="Te toca" subtitle="Lo que espera tu paso, con enlace directo">
        {loading ? (
          <div className="space-y-2 p-4" aria-busy="true">
            {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />)}
          </div>
        ) : !tasks.length ? (
          <EmptyIllustrated icon={FiCheckCircle} accents={[FiShoppingCart]} tone="emerald" title="Todo al día" description="Cuando un expediente o un despacho espere tu paso, aparecerá aquí." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible.map((t, i) => (
              <motion.li key={t.key} {...fadeUp(reduce, i)}>
                <button type="button" onClick={() => navigate(t.path)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50 sm:px-5">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${t.tone}`}><t.icon size={18} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-800">{t.title}</span>
                    <span className="block text-xs text-slate-600 sm:truncate">{t.detail}</span>
                  </span>
                </button>
              </motion.li>
            ))}
          </ul>
        )}
        {!loading && tasks.length > visible.length ? (
          <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600">Y {tasks.length - visible.length} más. Abre cada módulo desde los indicadores.</p>
        ) : null}
      </SectionCard>

      {children}

      <QuickLinks links={links} />

      <PermisosStatusWidget />
    </div>
  );
}
