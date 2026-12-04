import React, { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiActivity, FiBriefcase, FiClipboard, FiLayers, FiMonitor, FiPackage, FiShoppingCart, FiTruck, FiUsers, FiCalendar } from "react-icons/fi";

import api from "../../core/api";
import { useAuth } from "../../core/auth/AuthContext";
import { isPendingForUser, getFlowStateBadge } from "../../core/utils/businessCaseFlowState";
import PurchaseAreaHome from "../shared/purchases-workspace/PurchaseAreaHome";
import { EmptyIllustrated, SectionCard } from "../../core/ui/components/PageKit";

const PUBLIC_TYPES = new Set(["public", "comodato_publico"]);

// Business Case factibles listos para despacho (los publicos, solo si el proceso se gano).
const isReadyForDispatch = (bc) => {
  const decision = bc?.modern_bc_metadata?.feasibility?.decision;
  if (!decision?.is_feasible || !decision?.decided_at) return false;
  if (!PUBLIC_TYPES.has(bc?.bc_purchase_type)) return true;
  return String(bc?.status || "").toLowerCase() === "ganado" || Boolean(bc?.modern_bc_metadata?.process_won);
};

const DashboardOperaciones = () => {
  const { user, role } = useAuth();
  const isChief = ["jefe_operaciones", "jefe_de_operaciones"].includes(String(user?.role || "").toLowerCase());
  const navigate = useNavigate();
  const [cases, setCases] = useState([]);
  const [ready, setReady] = useState([]);

  const loadCases = useCallback(async () => {
    try {
      const { data } = await api.get("/business-case", { params: { pageSize: 500 } });
      const items = Array.isArray(data?.items) ? data.items : [];
      setCases(items.filter((bc) => isPendingForUser(bc, role)));
      setReady(items.filter(isReadyForDispatch));
    } catch {
      setCases([]); // sin acceso a Business Case: los bloques quedan vacios
      setReady([]);
    }
  }, [role]);

  const links = [
    { label: "Workspace de compras", description: "Disponibilidad, llegada y despacho", icon: FiShoppingCart, path: "/dashboard/purchases/workspace", tone: "bg-blue-50 text-blue-600" },
    { label: "Control de consumibles", description: "Pedidos, excedentes y canjes", icon: FiPackage, path: "/dashboard/purchases/workspace/consumibles", tone: "bg-amber-50 text-amber-600" },
    { label: "Inventario de producto", description: "Existencias por lote", icon: FiLayers, path: "/dashboard/inventario-producto", tone: "bg-sky-50 text-sky-600" },
    { label: "Equipos", description: "Parque y disponibilidad", icon: FiMonitor, path: "/dashboard/equipos", tone: "bg-indigo-50 text-indigo-600" },
    { label: "Business Case", description: "Factibilidad y valores", icon: FiBriefcase, path: "/dashboard/business-case", tone: "bg-indigo-50 text-indigo-600" },
    isChief && { label: "Clientes", description: "Cartera, sedes y asesores", icon: FiUsers, path: "/dashboard/operaciones/clientes", tone: "bg-emerald-50 text-emerald-600" },
    { label: "Permisos y vacaciones", description: "Solicitudes del equipo", icon: FiCalendar, path: "/dashboard/talento-humano/permisos", tone: "bg-sky-50 text-sky-600" },
    { label: "Gestión de trabajo", description: "Tareas y seguimiento", icon: FiClipboard, path: "/dashboard/work-management", tone: "bg-sky-50 text-sky-600" },
  ].filter(Boolean);

  return (
    <PurchaseAreaHome
      eyebrow="Operaciones"
      icon={FiActivity}
      accents={[FiTruck, FiPackage, FiShoppingCart]}
      links={links}
      onRefreshExtra={loadCases}
      extraTile={isChief ? { label: "Business Case", value: cases.length, hint: "Esperan tu parte", icon: FiBriefcase, tone: "bg-indigo-50 text-indigo-600", path: "/dashboard/business-case" } : null}
      extraTasks={cases.map((bc) => ({
        key: `bc-${bc.business_case_id || bc.id}`,
        icon: FiBriefcase,
        tone: "bg-indigo-50 text-indigo-600",
        title: bc.client_name || "Cliente",
        detail: `Business Case · ${getFlowStateBadge(bc).label}`,
        path: `/dashboard/business-case/workspace/${bc.business_case_id || bc.id}`,
      }))}
    >
      <SectionCard index={3} icon={FiTruck} tone="bg-amber-50 text-amber-600" title="Listos para despacho" subtitle="Business Case factibles; abre su espacio de despacho">
        {!ready.length ? (
          <EmptyIllustrated icon={FiTruck} tone="slate" title="No hay Business Case listos para despacho" description="Aparecen aquí cuando se decide que son factibles." />
        ) : (
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {ready.map((bc) => {
              const id = bc.business_case_id || bc.id;
              return (
                <li key={id}>
                  <button type="button" onClick={() => navigate(`/dashboard/business-case/workspace/${id}?section=dispatch_workspace`)} className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50 sm:px-5">
                    <span className="min-w-0 truncate text-sm font-semibold text-slate-800">{bc.client_name || "Cliente sin nombre"}</span>
                    <span className="shrink-0 rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700">{PUBLIC_TYPES.has(bc.bc_purchase_type) ? "Pública" : "Privada"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </PurchaseAreaHome>
  );
};

export default DashboardOperaciones;
