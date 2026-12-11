import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FiCheck, FiCheckCircle, FiEdit3, FiNavigation, FiSend } from "react-icons/fi";

/*
 * Cumplimiento del cronograma por CLIENTE del mes (mismo criterio que el backend,
 * schedules/scheduleCoverage.sql.js): si la misma ciudad se planifica en varias
 * semanas, el cliente cuenta una sola vez y queda visitado con una visita en el mes.
 */

export const visitTargetKey = (visit) => {
  if (visit?.client_request_id) return `C${visit.client_request_id}`;
  if (visit?.lead_id) return `L${visit.lead_id}`;
  const name = String(visit?.prospect_name || "").trim().toLowerCase();
  return name ? `P${name}` : `V${visit?.id}`;
};

export const getVisitDisplayName = (visit) =>
  visit?.client_name
  || visit?.prospect_name
  || (visit?.client_request_id ? `Cliente #${visit.client_request_id}` : "Visita sin nombre");

const day = (value) => String(value || "").slice(0, 10);

// Una fila por cliente/prospecto con todas sus fechas planificadas y su visita real.
export const groupVisitsByTarget = (visits = []) => {
  const map = new Map();
  visits.forEach((visit) => {
    const key = visitTargetKey(visit);
    const entry = map.get(key) || {
      key,
      name: getVisitDisplayName(visit),
      city: visit.city,
      isProspect: !visit.client_request_id,
      plannedDates: [],
      visited: false,
      status: null,
      visitDate: null,
      hora_entrada: null,
      hora_salida: null,
      duracion_minutos: null,
      justification: null,
    };
    entry.plannedDates.push(day(visit.planned_date));
    if (visit.justification) entry.justification = visit.justification;
    const isVisited = visit.visit_status === "visited";
    // Se queda con la fila visitada; si ninguna lo esta, con el primer estado registrado.
    if ((isVisited && !entry.visited) || (!entry.visited && !entry.status && visit.visit_status)) {
      entry.visited = isVisited;
      entry.status = visit.visit_status;
      entry.visitDate = day(visit.visit_log_date) || null;
      entry.hora_entrada = visit.hora_entrada;
      entry.hora_salida = visit.hora_salida;
      entry.duracion_minutos = visit.duracion_minutos;
    }
    map.set(key, entry);
  });
  return [...map.values()].map((entry) => ({
    ...entry,
    plannedDates: [...new Set(entry.plannedDates)].sort(),
  }));
};

// Preferir el resumen del backend; si no viene (respuesta antigua) se calcula aqui.
export const resolveCoverage = (schedule) => {
  if (schedule?.coverage?.targets != null) return schedule.coverage;
  const visits = Array.isArray(schedule?.visits) ? schedule.visits : null;
  if (visits) {
    const targets = groupVisitsByTarget(visits);
    const visited = targets.filter((t) => t.visited).length;
    return { targets: targets.length, visited, pending: targets.length - visited, planned_rows: visits.length, ratio: targets.length ? visited / targets.length : null };
  }
  const targets = Number(schedule?.targets_count || 0);
  const visited = Number(schedule?.targets_visited || 0);
  return { targets, visited, pending: targets - visited, planned_rows: Number(schedule?.visits_count || 0), ratio: targets ? visited / targets : null };
};

// Ya visitado en otra fecha del mes: su repeticion no se pierde ni descuenta.
export const visitedOnOtherDay = (visit) =>
  visit?.visit_status === "visited" && visit?.visit_log_date && day(visit.visit_log_date) !== day(visit.planned_date);

const ringTone = (pct) => (pct >= 80 ? "#16A34A" : pct >= 50 ? "#2563EB" : pct > 0 ? "#D97706" : "#94A3B8");

export function CoverageRing({ ratio, size = 76, stroke = 8, label = "visitado" }) {
  const reduce = useReducedMotion();
  const pct = ratio == null ? 0 : Math.round(ratio * 100);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} aria-label={`${pct}% ${label}`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#E0F2FE" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={ringTone(pct)}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={reduce ? false : { strokeDashoffset: c }}
          animate={{ strokeDashoffset: c - (c * pct) / 100 }}
          transition={{ duration: 0.9, ease: "easeOut" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-base font-bold text-slate-800">{ratio == null ? "—" : `${pct}%`}</span>
        <span className="mt-0.5 text-[9px] uppercase tracking-wide text-slate-500">{label}</span>
      </div>
    </div>
  );
}

export function CoverageBar({ ratio, className = "" }) {
  const reduce = useReducedMotion();
  const pct = ratio == null ? 0 : Math.round(ratio * 100);
  return (
    <div className={`h-1.5 overflow-hidden rounded-full bg-sky-100 ${className}`}>
      <motion.div
        className="h-full rounded-full bg-gradient-to-r from-sky-400 to-blue-600"
        initial={reduce ? false : { width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.7, ease: "easeOut" }}
      />
    </div>
  );
}

const JOURNEY = [
  { key: "draft", label: "Planificación", icon: FiEdit3 },
  { key: "pending_approval", label: "En revisión", icon: FiSend },
  { key: "approved", label: "Aprobado", icon: FiCheckCircle },
  { key: "execution", label: "En ruta", icon: FiNavigation },
];

// Recorrido del cronograma: planificar → revisar → aprobar → ejecutar.
export function ScheduleJourney({ status, hasExecution }) {
  const reduce = useReducedMotion();
  const index = status === "approved" ? (hasExecution ? 3 : 2) : status === "pending_approval" ? 1 : 0;
  const rejected = status === "rejected";
  return (
    <ol className="flex items-center gap-1 overflow-x-auto">
      {JOURNEY.map((step, i) => {
        const done = i < index;
        const current = i === index;
        const Icon = done ? FiCheck : step.icon;
        return (
          <li key={step.key} className="flex items-center gap-1">
            <motion.span
              initial={reduce ? false : { opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: reduce ? 0 : i * 0.06 }}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                current && rejected
                  ? "bg-rose-50 text-rose-600 ring-1 ring-rose-200"
                  : current
                    ? "bg-blue-600 text-white shadow-sm"
                    : done
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-100 text-slate-400"
              }`}
            >
              <Icon size={12} />
              {current && rejected ? "Corregir y reenviar" : step.label}
            </motion.span>
            {i < JOURNEY.length - 1 && <span className={`h-px w-4 ${done ? "bg-emerald-300" : "bg-slate-200"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

// hora_entrada/hora_salida llegan como timestamp ISO o como "HH:MM": mostrar solo la hora local.
const clock = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 5);
  return date.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false });
};
export const timeRange = (start, end, sep = " a ") => (start && end ? `${clock(start)}${sep}${clock(end)}` : "");
