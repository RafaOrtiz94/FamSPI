import React from "react";
import { useNavigate } from "react-router-dom";
import {
  FiBriefcase,
  FiCalendar,
  FiCheckCircle,
  FiClipboard,
  FiFileText,
  FiGrid,
  FiMapPin,
  FiRefreshCw,
  FiShoppingCart,
  FiTarget,
  FiUserPlus,
  FiUsers,
} from "react-icons/fi";
import { useAuth } from "../../../../core/auth/useAuth";
import { HeroButton, PageHero } from "../../../../core/ui/components/PageKit";
import BusinessCasePendingWidget from "../../../../core/ui/widgets/BusinessCasePendingWidget";
import { AgendaCard, MonthCard, QuickLinks, StatTile, firstName, greeting, todayLabel, useCommercialHome } from "./homeKit";

// Solo rutas que el rol comercial puede abrir (ver allowedRoles en AppRoutes).
const LINKS = [
  { label: "Clientes", description: "Cartera y visitas", icon: FiUsers, path: "/dashboard/comercial/clientes", tone: "bg-emerald-50 text-emerald-600" },
  { label: "Planificación", description: "Cronograma mensual", icon: FiCalendar, path: "/dashboard/comercial/planificacion", tone: "bg-indigo-50 text-indigo-600" },
  { label: "Solicitudes", description: "Historial y estado", icon: FiClipboard, path: "/dashboard/comercial/solicitudes", tone: "bg-sky-50 text-sky-600" },
  { label: "Nuevo cliente", description: "Solicitar alta", icon: FiUserPlus, path: "/dashboard/comercial/new-client-request", tone: "bg-teal-50 text-teal-600" },
  { label: "Business Case", description: "Seguimiento", icon: FiFileText, path: "/dashboard/business-case", tone: "bg-orange-50 text-orange-600" },
  { label: "Compras", description: "Públicas y privadas", icon: FiShoppingCart, path: "/dashboard/purchases/workspace", tone: "bg-blue-50 text-blue-600" },
  { label: "FamSheets", description: "Oportunidades", icon: FiGrid, path: "/dashboard/comercial/famsheets", tone: "bg-violet-50 text-violet-600" },
  { label: "CRM", description: "Leads y cuentas", icon: FiTarget, path: "/dashboard/crm-fam", tone: "bg-rose-50 text-rose-500" },
];

const ComercialView = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: home, isLoading, isFetching, refetch, isError } = useCommercialHome();
  const name = firstName(user);
  const req = home?.requests || {};

  return (
    <div className="flex flex-col gap-5">
      <PageHero
        eyebrow="Comercial"
        title={`${greeting()}${name ? `, ${name}` : ""}`}
        subtitle={`Hoy es ${todayLabel()}. Aquí tienes tu agenda, el avance de tu mes y lo que espera tu acción.`}
        icon={FiBriefcase}
        accents={[FiMapPin, FiCalendar, FiCheckCircle]}
        actions={(
          <>
            <HeroButton icon={FiRefreshCw} onClick={() => refetch()} disabled={isFetching}>
              {isFetching ? "Actualizando…" : "Actualizar"}
            </HeroButton>
            <HeroButton primary icon={FiCalendar} onClick={() => navigate("/dashboard/comercial/planificacion")}>
              Mi cronograma
            </HeroButton>
          </>
        )}
      />

      {isError && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          No se pudo cargar tu resumen. Intenta con “Actualizar”.
        </div>
      )}

      <BusinessCasePendingWidget />

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="lg:col-span-2"><MonthCard home={home} loading={isLoading} index={0} /></div>
        <div className="lg:col-span-3"><AgendaCard home={home} loading={isLoading} index={1} /></div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile index={0} loading={isLoading} icon={FiUsers} tone="bg-emerald-50 text-emerald-600" label="Mis clientes" value={home?.clients?.assigned ?? 0} hint="Asignados a tu cartera" onClick={() => navigate("/dashboard/comercial/clientes")} />
        <StatTile index={1} loading={isLoading} icon={FiClipboard} tone="bg-amber-50 text-amber-600" label="Solicitudes en curso" value={req.pending ?? 0} hint="Esperando respuesta" onClick={() => navigate("/dashboard/comercial/solicitudes")} />
        <StatTile index={2} loading={isLoading} icon={FiCheckCircle} tone="bg-sky-50 text-sky-600" label="Solicitudes aprobadas" value={req.approved ?? 0} hint={req.rejected ? `${req.rejected} rechazada(s)` : "Sin rechazos"} onClick={() => navigate("/dashboard/comercial/solicitudes")} />
      </div>

      <QuickLinks links={LINKS} />
    </div>
  );
};

export default ComercialView;
