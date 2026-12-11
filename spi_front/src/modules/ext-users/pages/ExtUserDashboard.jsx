import React, { useCallback, useEffect, useState } from "react";
import personFirstName from "../../../core/utils/personName";
import { useNavigate } from "react-router-dom";
import { FiAward, FiBell, FiCalendar, FiCheckSquare, FiDollarSign, FiPenTool, FiRefreshCw, FiTool } from "react-icons/fi";
import { useAuth } from "../../../core/auth/AuthContext";
import { listNotifications } from "../../../core/api/notificationsApi";
import { listMyPendingSignatureWorkflows } from "../../../core/api/signatureWorkflowsApi";
import { HeroButton, PageHero, QuickLinks, StatTile } from "../../../core/ui/components/PageKit";

/*
 * Inicio de usuarios externos (ing_servicio_ext / esp_app_ext), esqueleto A.
 * Solo ven firmas, capacitaciones, permisos y viaticos (mismo set que el menu).
 */
const ROLE_LABELS = {
  ing_servicio_ext: "Ingeniero de servicio",
  esp_app_ext: "Especialista de aplicaciones",
};

const LINKS = [
  { label: "Firma digital", description: "Documentos por firmar", icon: FiPenTool, path: "/dashboard/signatures/inbox", tone: "bg-blue-50 text-blue-600" },
  { label: "Capacitaciones", description: "Asignadas y en curso", icon: FiAward, path: "/dashboard/capacitaciones", tone: "bg-indigo-50 text-indigo-600" },
  { label: "Permisos", description: "Pedir y consultar", icon: FiCalendar, path: "/dashboard/talento-humano/permisos", tone: "bg-emerald-50 text-emerald-600" },
  { label: "Viáticos", description: "Salidas y gastos", icon: FiDollarSign, path: "/dashboard/finanzas/viaticos", tone: "bg-amber-50 text-amber-600" },
];

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
};

export default function ExtUserDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [unread, setUnread] = useState(0);
  const [toSign, setToSign] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    const [n, s] = await Promise.allSettled([listNotifications(), listMyPendingSignatureWorkflows()]);
    const list = n.status === "fulfilled" ? (Array.isArray(n.value) ? n.value : n.value?.data ?? []) : [];
    const pending = s.status === "fulfilled" ? (Array.isArray(s.value) ? s.value : s.value?.data ?? s.value?.items ?? []) : [];
    setUnread(list.filter((x) => !x.read_at).length);
    setToSign(Array.isArray(pending) ? pending.length : 0);
    setFailed(n.status === "rejected" || s.status === "rejected");
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const name = personFirstName(user, user?.username || "");
  const role = ROLE_LABELS[user?.role] ?? "Usuario externo";

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHero
        eyebrow={role}
        title={`${greeting()}${name ? `, ${name}` : ""}`}
        subtitle={loading ? "Revisando lo pendiente…" : toSign ? `Tienes ${toSign} documento${toSign === 1 ? "" : "s"} por firmar.` : "No tienes documentos por firmar."}
        icon={FiTool}
        accents={[FiPenTool, FiAward, FiCalendar]}
        actions={
          <>
            <HeroButton icon={FiRefreshCw} onClick={load} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>
            <HeroButton icon={FiCheckSquare} primary onClick={() => navigate("/dashboard/signatures/inbox")}>Ir a firmar</HeroButton>
          </>
        }
      />

      {failed ? (
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          Una parte del panel no se pudo cargar. Intenta con Actualizar.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <StatTile index={0} loading={loading} icon={FiPenTool} tone="bg-blue-50 text-blue-600" label="Por firmar" value={toSign} hint="Documentos de FamSign" onClick={() => navigate("/dashboard/signatures/inbox")} />
        <StatTile index={1} loading={loading} icon={FiBell} tone="bg-amber-50 text-amber-600" label="Avisos sin leer" value={unread} hint="Notificaciones" onClick={() => navigate("/dashboard/notificaciones")} />
      </div>

      <QuickLinks links={LINKS} title="Tus módulos" />
    </div>
  );
}
