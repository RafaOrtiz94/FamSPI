import React from "react";
import { motion, useReducedMotion } from "framer-motion";

/*
 * Ilustracion hecha con iconos: un icono principal sobre un circulo con degradado y
 * hasta tres iconos de acento flotando alrededor. Sin imagenes externas.
 */
const TONES = {
  sky: { ring: "from-sky-100 to-blue-200", main: "text-blue-600", accent: "bg-white text-sky-600" },
  amber: { ring: "from-amber-100 to-orange-200", main: "text-orange-600", accent: "bg-white text-amber-600" },
  emerald: { ring: "from-emerald-100 to-teal-200", main: "text-emerald-600", accent: "bg-white text-emerald-600" },
  slate: { ring: "from-slate-100 to-slate-200", main: "text-slate-600", accent: "bg-white text-slate-500" },
  rose: { ring: "from-rose-100 to-pink-200", main: "text-rose-600", accent: "bg-white text-rose-500" },
};

const SIZES = {
  xs: { box: "h-14 w-14", icon: 22, accent: "h-6 w-6", accentIcon: 11 },
  sm: { box: "h-20 w-20", icon: 30, accent: "h-7 w-7", accentIcon: 13 },
  md: { box: "h-28 w-28", icon: 42, accent: "h-9 w-9", accentIcon: 16 },
  lg: { box: "h-36 w-36", icon: 56, accent: "h-11 w-11", accentIcon: 19 },
};

const ACCENT_POSITIONS = [
  "-right-2 -top-1",
  "-left-3 bottom-2",
  "-right-3 bottom-0",
];

// still: sin flotacion continua (para cuando ya hay otra ilustracion animada en la vista).
export default function IconIllustration({ icon: Icon, accents = [], tone = "sky", size = "md", className = "", still = false }) {
  const reduce = useReducedMotion() || still;
  const t = TONES[tone] || TONES.sky;
  const s = SIZES[size] || SIZES.md;
  return (
    <div className={`relative shrink-0 ${s.box} ${className}`} aria-hidden="true">
      <motion.div
        className={`flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br shadow-inner ${t.ring}`}
        animate={reduce ? undefined : { y: [0, -6, 0] }}
        transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
      >
        <Icon size={s.icon} className={t.main} />
      </motion.div>
      {accents.slice(0, 3).map((AccentIcon, i) => (
        <motion.span
          key={i}
          className={`absolute flex items-center justify-center rounded-full shadow-md ${s.accent} ${t.accent} ${ACCENT_POSITIONS[i]}`}
          initial={reduce ? false : { scale: 0, opacity: 0 }}
          animate={reduce ? { opacity: 1 } : { scale: 1, opacity: 1, y: [0, i % 2 ? 4 : -4, 0] }}
          transition={{
            scale: { delay: 0.15 + i * 0.1, type: "spring", stiffness: 260, damping: 16 },
            opacity: { delay: 0.15 + i * 0.1 },
            y: { duration: 2.6 + i * 0.4, repeat: Infinity, ease: "easeInOut", delay: 0.6 + i * 0.2 },
          }}
        >
          <AccentIcon size={s.accentIcon} />
        </motion.span>
      ))}
    </div>
  );
}
