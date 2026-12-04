import React, { useCallback, useEffect, useState } from "react";
import personFirstName from "../../core/utils/personName";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiBarChart2,
  FiBookOpen,
  FiBriefcase,
  FiCheckCircle,
  FiClipboard,
  FiCreditCard,
  FiDollarSign,
  FiFileText,
  FiPackage,
  FiPieChart,
  FiRefreshCw,
  FiSend,
  FiShield,
  FiTrendingUp,
  FiUserPlus,
  FiZap,
} from "react-icons/fi";
import api from "../../core/api";
import { getRequests } from "../../core/api/requestsApi";
import { listViaticosFinanceReview } from "../../core/api/viaticosApi";
import { useAuth } from "../../core/auth/AuthContext";
import { isPendingForUser, getFlowStateBadge } from "../../core/utils/businessCaseFlowState";
import { EmptyIllustrated, HeroButton, PageHero, QuickLinks, SectionCard, StatTile, fadeUp } from "../../core/ui/components/PageKit";
import PermisosStatusWidget from "../shared/solicitudes/components/PermisosStatusWidget";
import { getSegmentByType, segmentAwaitingApproval } from "./components/viaticos/viaticosShared";
import { getClientLabel, getSuggestedAmount, isCreditPending } from "../comercial/components/solicitudes/creditUtils";

/*
 * Inicio de Finanzas (skill diseno-ui-spi, esqueleto A). Mismos bloques para todo el area;
 * lo que cambia por rol sale de los guards reales del backend:
 *  - credito F.VE-02: solo jefe_financiero decide (requests /:id/credit-decision)
 *  - pago en efectivo de viaticos: jefe_financiero / jefe_finanzas
 *  - cola de revision de viaticos: finanzas, financiero, jefe_financiero, jefe_finanzas
 */
const VIATICOS = "/dashboard/finanzas/viaticos";
const CREDITS = "/dashboard/finanzas/creditos";
const REVIEWERS = ["finanzas", "financiero", "jefe_financiero", "jefe_finanzas", "admin", "administrador"];
const CHIEFS = ["jefe_financiero", "jefe_finanzas"];
const CREDIT_DECIDERS = ["jefe_financiero", "admin", "administrador"];

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
};
const firstName = (user) => personFirstName(user, "equipo");
const money = (v) => Number(v || 0).toLocaleString("es-EC", { style: "currency", currency: "USD" });
const shortDate = (v) => {
  const d = new Date(`${String(v || "").slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-EC", { day: "2-digit", month: "short" });
};
const isoDay = (d) => d.toISOString().slice(0, 10);

const DashboardFinanzas = () => {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const { user, role } = useAuth();

  const roles = [user?.role, ...(Array.isArray(user?.extra_roles) ? user.extra_roles : [])].map((r) => String(r || "").toLowerCase());
  const has = (list) => roles.some((r) => list.includes(r));
  const canReview = has(REVIEWERS);
  const isChief = has(CHIEFS);
  const decidesCredit = has(CREDIT_DECIDERS);
  const canReviewClients = has(["backoffice_comercial"]);

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [viaticos, setViaticos] = useState([]);
  const [credits, setCredits] = useState([]);
  const [cases, setCases] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    const today = new Date();
    const from = new Date(today.getFullYear(), today.getMonth() - 5, 1);
    const results = await Promise.allSettled([
      canReview ? listViaticosFinanceReview({ start_date: isoDay(from), end_date: isoDay(today) }) : Promise.resolve([]),
      decidesCredit ? getRequests({ type: "F.VE-02", pageSize: 200 }) : Promise.resolve({ rows: [] }),
      isChief ? api.get("/business-case", { params: { pageSize: 500 } }) : Promise.resolve({ data: { items: [] } }),
    ]);
    const value = (i, fallback) => (results[i].status === "fulfilled" ? results[i].value : fallback);
    const vRows = value(0, []);
    setViaticos(Array.isArray(vRows) ? vRows : []);
    setCredits(value(1, {})?.rows || []);
    const bcItems = value(2, {})?.data?.items;
    setCases((Array.isArray(bcItems) ? bcItems : []).filter((bc) => isPendingForUser(bc, role)));
    setFailed(results.some((r) => r.status === "rejected"));
    setLoading(false);
  }, [canReview, decidesCredit, isChief, role]);

  useEffect(() => {
    load();
  }, [load]);

  const toApprove = viaticos.filter((a) => segmentAwaitingApproval(a, "with_card"));
  const toPay = isChief
    ? viaticos.filter((a) => String(getSegmentByType(a, "without_card")?.workflow_status || "").toLowerCase() === "aprobado")
    : [];
  const pendingCredits = credits.filter(isCreditPending);

  const tasks = [
    ...pendingCredits.map((c) => ({
      key: `c${c.id}`,
      icon: FiCreditCard,
      tone: "bg-blue-50 text-blue-600",
      title: getClientLabel(c),
      detail: `Crédito por decidir · cupo sugerido ${getSuggestedAmount(c)}`,
      path: CREDITS,
    })),
    ...cases.map((bc) => ({
      key: `b${bc.business_case_id || bc.id}`,
      icon: FiBriefcase,
      tone: "bg-indigo-50 text-indigo-600",
      title: bc.client_name || "Cliente",
      detail: `Business Case · ${getFlowStateBadge(bc).label}`,
      path: `/dashboard/business-case/workspace/${bc.business_case_id || bc.id}`,
    })),
    ...toApprove.map((v) => ({
      key: `a${v.id}`,
      icon: FiDollarSign,
      tone: "bg-amber-50 text-amber-600",
      title: v.requester_name || v.requester_email || "Colaborador",
      detail: `Viático por aprobar${v.city ? ` · ${v.city}` : ""} · ${shortDate(v.visit_date)} · ${money(v.amount)}`,
      path: VIATICOS,
    })),
    ...toPay.map((v) => ({
      key: `p${v.id}`,
      icon: FiSend,
      tone: "bg-emerald-50 text-emerald-600",
      title: v.requester_name || v.requester_email || "Colaborador",
      detail: `Viático listo para pagar${v.city ? ` · ${v.city}` : ""} · ${shortDate(v.visit_date)}`,
      path: VIATICOS,
    })),
  ];
  const visible = tasks.slice(0, 8);

  const tiles = [
    decidesCredit && { label: "Créditos por decidir", value: pendingCredits.length, hint: "Solicitudes de cupo", icon: FiCreditCard, tone: "bg-blue-50 text-blue-600", path: CREDITS },
    canReview && { label: "Viáticos por aprobar", value: toApprove.length, hint: "Gastos con tarjeta", icon: FiDollarSign, tone: "bg-amber-50 text-amber-600", path: VIATICOS },
    isChief && { label: "Listos para pagar", value: toPay.length, hint: "Reembolsos aprobados", icon: FiSend, tone: "bg-emerald-50 text-emerald-600", path: VIATICOS },
    isChief && { label: "Business Case", value: cases.length, hint: "Esperan tus valores", icon: FiBriefcase, tone: "bg-indigo-50 text-indigo-600", path: "/dashboard/business-case" },
  ].filter(Boolean);

  const links = [
    { label: "Viáticos", description: "Revisión, pagos y ATS", icon: FiDollarSign, path: VIATICOS, tone: "bg-blue-50 text-blue-600" },
    decidesCredit && { label: "Créditos", description: "Cupo y plazo de clientes", icon: FiCreditCard, path: CREDITS, tone: "bg-sky-50 text-sky-600" },
    isChief && { label: "Business Case", description: "Valores de inversión", icon: FiBriefcase, path: "/dashboard/business-case", tone: "bg-indigo-50 text-indigo-600" },
    has(["jefe_financiero"]) && { label: "Control de consumibles", description: "Control económico", icon: FiPackage, path: "/dashboard/purchases/workspace/consumibles", tone: "bg-amber-50 text-amber-600" },
    { label: "Activos tecnológicos", description: "Valor y depreciación", icon: FiBarChart2, path: "/dashboard/ti/activos", tone: "bg-indigo-50 text-indigo-600" },
    { label: "Entregas y retiros", description: "Actas de equipos", icon: FiFileText, path: "/dashboard/ti/actas", tone: "bg-sky-50 text-sky-600" },
    { label: "Reportes de asistencia", description: "Control del personal", icon: FiPieChart, path: "/dashboard/talento-humano/asistencia-reportes", tone: "bg-emerald-50 text-emerald-600" },
    { label: "Permisos y vacaciones", description: "Solicitudes del equipo", icon: FiClipboard, path: "/dashboard/talento-humano/permisos", tone: "bg-indigo-50 text-indigo-600" },
    canReviewClients && { label: "Solicitudes de clientes", description: "Aprobar clientes nuevos", icon: FiUserPlus, path: "/dashboard/backoffice/clientes?tab=solicitudes", tone: "bg-blue-50 text-blue-600" },
    { label: "Preparación de auditoría", description: "Documentos para auditores", icon: FiShield, path: "/dashboard/auditoria/preparacion", tone: "bg-amber-50 text-amber-600" },
    { label: "Links de interés", description: "Recursos del área", icon: FiBookOpen, path: "/dashboard/links-interes", tone: "bg-sky-50 text-sky-600" },
  ].filter(Boolean);

  const today = new Date().toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <PageHero
        eyebrow="Finanzas"
        title={`${greeting()}, ${firstName(user)}`}
        subtitle={`Hoy es ${today}. ${loading ? "Revisando lo pendiente…" : tasks.length ? `Tienes ${tasks.length} pendiente${tasks.length === 1 ? "" : "s"}.` : "No tienes pendientes por ahora."}`}
        icon={FiTrendingUp}
        accents={[FiDollarSign, FiCreditCard, FiPieChart]}
        chips={[
          !loading && pendingCredits.length ? { icon: FiCreditCard, label: `${pendingCredits.length} crédito${pendingCredits.length === 1 ? "" : "s"} por decidir` } : null,
          !loading && toApprove.length ? { icon: FiDollarSign, label: `${toApprove.length} viático${toApprove.length === 1 ? "" : "s"} por aprobar` } : null,
        ]}
        actions={
          <>
            <HeroButton icon={FiRefreshCw} onClick={load} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>
            <HeroButton icon={FiDollarSign} primary onClick={() => navigate(VIATICOS)}>Abrir viáticos</HeroButton>
          </>
        }
      />

      {failed ? (
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          Una parte del panel no se pudo cargar. Intenta con Actualizar.
        </div>
      ) : null}

      {tiles.length ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((t, i) => (
            <StatTile key={t.label} index={i} loading={loading} icon={t.icon} tone={t.tone} label={t.label} value={t.value} hint={t.hint} onClick={() => navigate(t.path)} />
          ))}
        </div>
      ) : null}

      <SectionCard index={2} icon={FiZap} tone="bg-blue-50 text-blue-600" title="Te toca" subtitle="Lo que espera tu decisión en finanzas">
        {loading ? (
          <div className="space-y-2 p-4" aria-busy="true">
            {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />)}
          </div>
        ) : !tasks.length ? (
          <EmptyIllustrated icon={FiCheckCircle} accents={[FiDollarSign]} tone="emerald" title="Todo al día" description="Cuando llegue un viático, un crédito o un Business Case para ti, aparecerá aquí." />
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

      <QuickLinks links={links} />

      <PermisosStatusWidget />
    </div>
  );
};

export default DashboardFinanzas;
