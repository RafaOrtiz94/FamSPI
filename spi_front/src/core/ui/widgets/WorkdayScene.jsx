import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FiSunrise, FiBriefcase, FiCoffee, FiSunset, FiMoon } from "react-icons/fi";

/*
 * Escena del dia para la cabecera de asistencia: cielo claro, arco del sol que
 * avanza con la hora y una insignia con el paso actual. Todo en tonos claros.
 *   entry     -> amanecer, falta marcar la entrada
 *   morning   -> jornada en curso antes del almuerzo
 *   lunch     -> en almuerzo
 *   afternoon -> de vuelta del almuerzo, falta la salida
 *   done      -> jornada cerrada (luna y estrellas)
 */
const STAGES = {
  entry: { sky: "from-amber-50 via-rose-50 to-sky-100", Icon: FiSunrise, badge: "text-amber-600", sun: "#fbbf24", glow: "#fde68a" },
  morning: { sky: "from-sky-50 via-sky-100 to-blue-100", Icon: FiBriefcase, badge: "text-sky-600", sun: "#facc15", glow: "#fef08a" },
  lunch: { sky: "from-amber-50 via-orange-50 to-amber-100", Icon: FiCoffee, badge: "text-orange-600", sun: "#f59e0b", glow: "#fde68a" },
  afternoon: { sky: "from-orange-50 via-rose-50 to-indigo-100", Icon: FiSunset, badge: "text-rose-500", sun: "#fb923c", glow: "#fed7aa" },
  done: { sky: "from-indigo-50 via-violet-50 to-indigo-100", Icon: FiMoon, badge: "text-indigo-600", sun: null, glow: null },
};

// Arco: curva cuadratica de (8,50) a (72,50) con control en (40,-14).
const arcPoint = (t) => {
  const u = 1 - t;
  return { x: u * u * 8 + 2 * u * t * 40 + t * t * 72, y: u * u * 50 + 2 * u * t * -14 + t * t * 50 };
};

const dayFraction = (now) => {
  const d = now instanceof Date ? now : new Date();
  const hours = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "America/Guayaquil", hour: "2-digit", hourCycle: "h23" }).format(d),
  );
  const minutes = d.getMinutes();
  // 06:00 -> inicio del arco, 19:00 -> final.
  return Math.min(1, Math.max(0, (hours + minutes / 60 - 6) / 13));
};

export default function WorkdayScene({ stage = "morning", now = new Date(), className = "" }) {
  const reduce = useReducedMotion();
  const cfg = STAGES[stage] || STAGES.morning;
  const sun = arcPoint(dayFraction(now));
  const BadgeIcon = cfg.Icon;

  return (
    <div
      className={`relative h-[72px] w-[88px] shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br shadow-inner ring-1 ring-white/70 ${cfg.sky} ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 80 64" className="absolute inset-0 h-full w-full">
        {/* arco del dia */}
        <path d="M8 50 Q40 -14 72 50" fill="none" stroke="#94a3b8" strokeWidth="1.2" strokeDasharray="1.5 3" strokeLinecap="round" opacity="0.55" />
        {stage === "done" ? (
          <>
            <circle cx="56" cy="18" r="7" fill="#e0e7ff" />
            <circle cx="59" cy="15.5" r="6" fill="#eef2ff" />
            <circle cx="22" cy="14" r="1.2" fill="#a5b4fc" />
            <circle cx="34" cy="9" r="0.9" fill="#a5b4fc" />
            <circle cx="44" cy="22" r="1" fill="#c7d2fe" />
          </>
        ) : (
          <motion.g
            initial={false}
            animate={{ x: sun.x, y: sun.y }}
            transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 120, damping: 18 }}
          >
            <circle r="9" fill={cfg.glow} opacity="0.7" />
            <circle r="5.5" fill={cfg.sun} />
          </motion.g>
        )}
        {/* horizonte y oficina */}
        <path d="M0 53 Q20 47 40 52 T80 51 V64 H0 Z" fill="#ffffff" opacity="0.9" />
        <rect x="3" y="44" width="9" height="12" rx="1.2" fill="#cbd5e1" />
        <rect x="12" y="47.5" width="6" height="8.5" rx="1.2" fill="#e2e8f0" />
        <rect x="5" y="46.5" width="1.8" height="1.8" fill={stage === "done" ? "#fde68a" : "#f8fafc"} />
        <rect x="8.2" y="46.5" width="1.8" height="1.8" fill="#f8fafc" />
        <rect x="5" y="50" width="1.8" height="1.8" fill="#f8fafc" />
        <rect x="8.2" y="50" width="1.8" height="1.8" fill={stage === "done" ? "#fde68a" : "#f8fafc"} />
      </svg>
      <motion.span
        key={stage}
        initial={reduce ? false : { scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 360, damping: 18 }}
        className={`absolute bottom-1.5 right-1.5 flex h-7 w-7 ring-2 ring-white/60 items-center justify-center rounded-full bg-white shadow-md ${cfg.badge}`}
      >
        <BadgeIcon size={14} />
      </motion.span>
    </div>
  );
}
