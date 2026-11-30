import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiArchive,
  FiBriefcase,
  FiCheckCircle,
  FiClipboard,
  FiFileText,
  FiLogOut,
  FiUserCheck,
  FiUsers,
} from "react-icons/fi";

/*
 * Recorrido unico del ciclo laboral: de la solicitud de personal hasta el cierre de la salida.
 * Las tres vistas del centro (contratacion, colaboradores, salida) son tramos del mismo camino.
 */
export const LIFECYCLE_GROUPS = [
  {
    view: "requests",
    label: "Contratación",
    phases: [
      { key: "solicitud", label: "Solicitud", icon: FiFileText },
      { key: "aprobacion", label: "Aprobación", icon: FiCheckCircle },
      { key: "seleccion", label: "Selección", icon: FiUsers },
      { key: "contratacion", label: "Contratación", icon: FiUserCheck },
    ],
  },
  {
    view: "collaborators",
    label: "Colaborador",
    phases: [
      { key: "incorporacion", label: "Incorporación", icon: FiClipboard },
      { key: "activo", label: "Activo", icon: FiBriefcase },
    ],
  },
  {
    view: "offboarding",
    label: "Salida",
    phases: [
      { key: "desvinculacion", label: "Desvinculación", icon: FiLogOut },
      { key: "cerrado", label: "Cerrado", icon: FiArchive },
    ],
  },
];

const ALL_PHASES = LIFECYCLE_GROUPS.flatMap((g) => g.phases.map((p) => p.key));

// Fase del expediente abierto segun su estado real
export const resolveRequestPhase = (request, hasApplicant) => {
  const status = String(request?.status || "").toLowerCase();
  if (status === "completada") return "contratacion";
  if (status === "pendiente" || status === "en_revision" || status === "rechazada") return "aprobacion";
  if (status === "aprobada" || status === "en_proceso") return hasApplicant ? "contratacion" : "seleccion";
  return "solicitud";
};

export default function LifecycleRail({ active, onChange, counts = {}, currentPhase = null }) {
  const reduce = useReducedMotion();
  const currentIndex = currentPhase ? ALL_PHASES.indexOf(currentPhase) : -1;

  return (
    <nav className="grid gap-2 rounded-3xl border border-slate-200 bg-white p-2 md:grid-cols-[4fr_2fr_2fr]" aria-label="Ciclo laboral">
      {LIFECYCLE_GROUPS.map((group) => {
        const isActive = group.view === active;
        const count = counts[group.view];
        return (
          <button
            key={group.view}
            type="button"
            onClick={() => onChange(group.view)}
            aria-current={isActive ? "page" : undefined}
            className="relative rounded-2xl px-3 py-3 text-left transition hover:bg-slate-50"
          >
            {isActive && (
              <motion.span
                layoutId="lifecycle-active"
                className="absolute inset-0 rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-indigo-50"
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
              />
            )}
            <span className="relative flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold uppercase tracking-[0.16em] ${isActive ? "text-sky-700" : "text-slate-400"}`}>
                {group.label}
              </span>
              {typeof count === "number" && (
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${isActive ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-500"}`}>
                  {count}
                </span>
              )}
            </span>
            <span className="relative mt-2 flex items-center">
              {group.phases.map((phase, i) => {
                const index = ALL_PHASES.indexOf(phase.key);
                const done = currentIndex > index;
                const current = currentIndex === index;
                const Icon = done ? FiCheckCircle : phase.icon;
                return (
                  <React.Fragment key={phase.key}>
                    {i > 0 && <span className={`mx-1 h-0.5 flex-1 rounded-full ${done || current ? "bg-blue-300" : "bg-slate-200"}`} />}
                    <span className="flex min-w-0 flex-col items-center gap-1">
                      <motion.span
                        className={`flex h-8 w-8 items-center justify-center rounded-full border ${
                          current
                            ? "border-blue-600 bg-blue-600 text-white shadow-md shadow-blue-200"
                            : done
                              ? "border-emerald-200 bg-emerald-50 text-emerald-600"
                              : isActive
                                ? "border-sky-200 bg-white text-sky-600"
                                : "border-slate-200 bg-white text-slate-400"
                        }`}
                        animate={current && !reduce ? { scale: [1, 1.08, 1] } : undefined}
                        transition={current ? { duration: 1.8, repeat: Infinity, ease: "easeInOut" } : undefined}
                      >
                        <Icon size={14} />
                      </motion.span>
                      <span className={`whitespace-nowrap text-[11px] ${current ? "font-semibold text-blue-700" : "text-slate-500"}`}>{phase.label}</span>
                    </span>
                  </React.Fragment>
                );
              })}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
