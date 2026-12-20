import React from "react";
import personFirstName from "../../../core/utils/personName";
import { FiBookOpen, FiGrid, FiUser } from "react-icons/fi";
import { useAuth } from "../../../core/auth/AuthContext";
import { MODULE_PATH_PREFIXES } from "../../../core/auth/moduleAccess";
import AttendanceWidget from "../../../core/ui/widgets/AttendanceWidget";
import { EmptyIllustrated, PageHero, QuickLinks } from "../../../core/ui/components/PageKit";

// Nombres amigables por modulo; si falta uno se usa un nombre automatico para no dejar la tarjeta vacia.
const MODULE_LABELS = {
  servicio_capacitaciones: "Capacitaciones",
  servicio_aplicaciones: "Aplicaciones técnicas",
  talento_permisos: "Permisos y vacaciones",
  finanzas_viaticos: "Viáticos",
  auditoria: "Auditoría",
  business_case: "Business Case",
  work_management: "Gestión de trabajo",
};
const TONES = ["bg-blue-50 text-blue-600", "bg-sky-50 text-sky-600", "bg-indigo-50 text-indigo-600", "bg-emerald-50 text-emerald-600", "bg-amber-50 text-amber-600"];

const humanize = (key = "") => key.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
};

// Inicio dinamico: los modulos salen de lo que TI habilita en /dashboard/ti/modulos.
export default function PasanteDashboard() {
  const { user } = useAuth();
  const name = personFirstName(user, user?.username || "");

  const enabledKeys = new Set((user?.module_access || []).filter((e) => e?.is_enabled !== false).map((e) => e?.module_key));
  const links = MODULE_PATH_PREFIXES
    .filter((item) => item.key !== "inicio" && enabledKeys.has(item.key) && item.prefixes?.[0])
    .map((item, i) => ({ label: MODULE_LABELS[item.key] || humanize(item.key), description: "Abrir módulo", icon: FiGrid, path: item.prefixes[0], tone: TONES[i % TONES.length] }));

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHero
        eyebrow="Pasante"
        title={`${greeting()}${name ? `, ${name}` : ""}`}
        subtitle="Marca tu asistencia y abre los módulos que TI te habilitó."
        icon={FiUser}
        accents={[FiBookOpen, FiGrid]}
      />

      <AttendanceWidget />

      {links.length ? (
        <QuickLinks links={links} title="Tus módulos" />
      ) : (
        <section className="rounded-3xl border border-slate-200 bg-white">
          <EmptyIllustrated icon={FiGrid} tone="sky" title="Aún no tienes módulos asignados" description="Cuando TI te habilite alguno, aparecerá aquí automáticamente." />
        </section>
      )}
    </div>
  );
}
