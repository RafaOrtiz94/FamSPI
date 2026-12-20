import React from "react";
import { FiAlertTriangle, FiCalendar, FiClipboard, FiLayers, FiMonitor, FiPackage, FiShoppingCart, FiTruck } from "react-icons/fi";

import PurchaseAreaHome from "../shared/purchases-workspace/PurchaseAreaHome";

const LINKS = [
  { label: "Workspace de compras", description: "Llegada, despacho y actas", icon: FiShoppingCart, path: "/dashboard/purchases/workspace", tone: "bg-blue-50 text-blue-600" },
  { label: "Control de consumibles", description: "Despachar y resolver diferencias", icon: FiPackage, path: "/dashboard/purchases/workspace/consumibles", tone: "bg-amber-50 text-amber-600" },
  { label: "Inventario de producto", description: "Existencias por lote", icon: FiLayers, path: "/dashboard/inventario-producto", tone: "bg-sky-50 text-sky-600" },
  { label: "Equipos", description: "Parque y disponibilidad", icon: FiMonitor, path: "/dashboard/equipos", tone: "bg-indigo-50 text-indigo-600" },
  { label: "Permisos y vacaciones", description: "Solicitudes del equipo", icon: FiCalendar, path: "/dashboard/talento-humano/permisos", tone: "bg-emerald-50 text-emerald-600" },
  { label: "Gestión de trabajo", description: "Tareas y seguimiento", icon: FiClipboard, path: "/dashboard/work-management", tone: "bg-sky-50 text-sky-600" },
];

const DashboardLogistica = () => (
  <PurchaseAreaHome eyebrow="Logística" icon={FiTruck} accents={[FiPackage, FiAlertTriangle, FiShoppingCart]} links={LINKS} />
);

export default DashboardLogistica;
