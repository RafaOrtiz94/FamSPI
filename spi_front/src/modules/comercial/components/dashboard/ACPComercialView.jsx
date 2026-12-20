import React from "react";
import { useNavigate } from "react-router-dom";
import {
  FiActivity,
  FiCheckCircle,
  FiClipboard,
  FiFileText,
  FiHeadphones,
  FiRefreshCw,
  FiShoppingCart,
  FiTarget,
  FiUserCheck,
  FiUsers,
} from "react-icons/fi";
import { useAuth } from "../../../../core/auth/useAuth";
import { HeroButton, PageHero } from "../../../../core/ui/components/PageKit";
import BusinessCasePendingWidget from "../../../../core/ui/widgets/BusinessCasePendingWidget";
import { QuickLinks, StatTile, firstName, greeting, todayLabel, useCommercialHome } from "./homeKit";

// ACP no tiene acceso a Clientes/Solicitudes/Planificacion (allowedRoles en AppRoutes):
// antes estos accesos llevaban a "no autorizado" y "Prospectos" a una ruta inexistente.
const LINKS = [
  { label: "Centro de compras", description: "Públicas y privadas", icon: FiShoppingCart, path: "/dashboard/purchases/workspace", tone: "bg-blue-50 text-blue-600" },
  { label: "Business Case", description: "Seguimiento", icon: FiFileText, path: "/dashboard/business-case", tone: "bg-orange-50 text-orange-600" },
  { label: "Leads", description: "Validación de prospectos", icon: FiUserCheck, path: "/dashboard/crm-fam/leads", tone: "bg-lime-50 text-lime-700" },
  { label: "Cuentas", description: "Clientes en el CRM", icon: FiUsers, path: "/dashboard/crm-fam/accounts", tone: "bg-emerald-50 text-emerald-600" },
  { label: "Actividades", description: "Seguimiento y contacto", icon: FiActivity, path: "/dashboard/crm-fam/activities", tone: "bg-sky-50 text-sky-600" },
  { label: "CRM", description: "Panel general", icon: FiTarget, path: "/dashboard/crm-fam", tone: "bg-rose-50 text-rose-500" },
];

const ACPComercialView = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: home, isLoading, isFetching, refetch } = useCommercialHome();
  const name = firstName(user);
  const req = home?.requests || {};

  return (
    <div className="flex flex-col gap-5">
      <PageHero
        eyebrow="Atención al cliente comercial"
        title={`${greeting()}${name ? `, ${name}` : ""}`}
        subtitle={`Hoy es ${todayLabel()}. Compras, Business Case y seguimiento de prospectos en un solo lugar.`}
        icon={FiHeadphones}
        accents={[FiShoppingCart, FiUserCheck, FiFileText]}
        actions={(
          <>
            <HeroButton icon={FiRefreshCw} onClick={() => refetch()} disabled={isFetching}>
              {isFetching ? "Actualizando…" : "Actualizar"}
            </HeroButton>
            <HeroButton primary icon={FiShoppingCart} onClick={() => navigate("/dashboard/purchases/workspace")}>
              Centro de compras
            </HeroButton>
          </>
        )}
      />

      <BusinessCasePendingWidget />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile index={0} loading={isLoading} icon={FiClipboard} tone="bg-amber-50 text-amber-600" label="Mis solicitudes en curso" value={req.pending ?? 0} hint="Esperando respuesta" />
        <StatTile index={1} loading={isLoading} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Aprobadas" value={req.approved ?? 0} hint={req.rejected ? `${req.rejected} rechazada(s)` : "Sin rechazos"} />
        <StatTile index={2} loading={isLoading} icon={FiUsers} tone="bg-sky-50 text-sky-600" label="Clientes asignados" value={home?.clients?.assigned ?? 0} hint="En tu cartera" />
      </div>

      <QuickLinks links={LINKS} />
    </div>
  );
};

export default ACPComercialView;
