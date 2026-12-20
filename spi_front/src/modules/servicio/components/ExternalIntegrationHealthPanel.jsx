import React from "react";
import { motion } from "framer-motion";
import { FiActivity, FiAlertTriangle, FiCheckCircle, FiFileText, FiInbox, FiSlash, FiToggleLeft, FiToggleRight, FiXCircle } from "react-icons/fi";
import { TONE_STYLE } from "../workspace/activityModel";

// "Sin contrato" no es una falla del sistema: es un proveedor pendiente de firma comercial (estado esperado).
// Se muestra neutro, distinto del error de configuración, que sí es una falla.
const statusMeta = (status) => {
  const value = String(status || "").toLowerCase();
  if (value === "healthy_mock") return { label: "Operativo (simulado)", Icon: FiCheckCircle, tone: "success", live: true };
  if (value === "stub_ready") return { label: "Listo para conectar", Icon: FiCheckCircle, tone: "success", live: true };
  if (value === "disabled") return { label: "Deshabilitado", Icon: FiSlash, tone: "neutral" };
  if (value === "blocked_contract") return { label: "Pendiente de firma comercial", Icon: FiFileText, tone: "neutral" };
  if (value === "degraded") return { label: "Error de configuración", Icon: FiAlertTriangle, tone: "danger", live: true };
  return { label: "Sin estado", Icon: FiActivity, tone: "neutral" };
};
const TITLES = { navify: "Navify", online_support: "Online Support", rexis: "REXIS", goapp: "GoApp" };

const Chip = ({ icon: Icon, children, tone = "neutral" }) => (
  <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: TONE_STYLE[tone].soft, color: TONE_STYLE[tone].color }}>
    <Icon size={11} /> {children}
  </span>
);

/** Estado de cada integración externa: activación, contrato, cola y datos faltantes. */
const ExternalIntegrationHealthPanel = ({ providers = [] }) => {
  const list = Array.isArray(providers) ? providers : [];
  if (!list.length) return <p className="py-6 text-center text-sm" style={{ color: "var(--st-text-faint)" }}>No hay información de salud disponible.</p>;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      {list.map((provider, i) => {
        const meta = statusMeta(provider?.status);
        const tone = TONE_STYLE[meta.tone];
        const missingConfig = Array.isArray(provider?.missing_config) ? provider.missing_config : [];
        const missingContract = Array.isArray(provider?.missing_contract_data) ? provider.missing_contract_data : [];
        return (
          <motion.article
            key={provider?.provider || i}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.06 }}
            className="rounded-[var(--st-radius-md)] border p-4"
            style={{ borderColor: meta.tone === "danger" ? "var(--st-danger)" : "var(--st-border)", background: "var(--st-surface)" }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="relative flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: tone.soft, color: tone.color }}>
                  <meta.Icon size={18} />
                  {meta.live ? (
                    <motion.span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full" style={{ background: tone.color }} animate={{ opacity: [1, 0.25, 1] }} transition={{ duration: 1.6, repeat: Infinity }} />
                  ) : null}
                </span>
                <div>
                  <p className="text-sm font-semibold" style={{ color: "var(--st-text)" }}>{TITLES[provider?.provider] || provider?.provider || "Proveedor"}</p>
                  <p className="text-xs" style={{ color: tone.color }}>{meta.label}</p>
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Chip icon={provider?.enabled ? FiToggleRight : FiToggleLeft} tone={provider?.enabled ? "success" : "neutral"}>{provider?.enabled ? "Activado" : "Desactivado"}</Chip>
              <Chip icon={FiFileText} tone={provider?.contract_approved ? "success" : "neutral"}>{provider?.contract_approved ? "Contrato aprobado" : "Contrato pendiente"}</Chip>
              <Chip icon={FiInbox} tone={(provider?.pending_jobs || 0) ? "info" : "neutral"}>{provider?.pending_jobs || 0} en cola</Chip>
              <Chip icon={FiXCircle} tone={(provider?.failed_jobs || 0) ? "danger" : "neutral"}>{provider?.failed_jobs || 0} fallidos</Chip>
            </div>
            {missingConfig.length ? <p className="mt-2 text-xs" style={{ color: "var(--st-danger)" }}>Falta configurar: {missingConfig.join(", ")}</p> : null}
            {missingContract.length ? <p className="mt-2 text-xs leading-relaxed" style={{ color: "var(--st-text-muted)" }}>Datos del proveedor pendientes: {missingContract.join(" · ")}</p> : null}
          </motion.article>
        );
      })}
    </div>
  );
};

export default ExternalIntegrationHealthPanel;
