import React from "react";
import { motion, useReducedMotion } from "framer-motion";

// Ilustraciones del área de Servicio Técnico: SVG propio animado con framer-motion.
// Una sola idea por ilustración y movimiento lento; con "reducir movimiento" quedan estáticas.
// Los colores van en `style` (no en atributos fill/stroke): ahí sí resuelven las variables --st-*.

const C = {
  ink: "var(--st-text)",
  accent: "var(--st-accent)",
  soft: "var(--st-accent-soft)",
  ok: "var(--st-success)",
  okSoft: "var(--st-success-soft)",
  warn: "var(--st-warning)",
  line: "var(--st-border)",
  surface: "var(--st-surface)",
};
const paint = (fill = "none", stroke = "none", strokeWidth) => ({ style: { fill, stroke, strokeWidth } });
const loop = (reduce, animate, transition) => (reduce ? {} : { animate, transition: { repeat: Infinity, ...transition } });
// Escala/rotación desde el centro del propio elemento (fill-box): así framer-motion no desplaza la figura.
const center = () => ({ transformBox: "fill-box", transformOrigin: "center" });

/** Ruta del día: camioneta de servicio recorriendo paradas hasta el laboratorio. */
export const RouteIllustration = ({ className = "h-32 w-full" }) => {
  const reduce = useReducedMotion();
  const stops = [[20, 92], [150, 40], [262, 76]];
  return (
    <svg viewBox="0 0 320 120" className={className} role="img" aria-label="Ruta de visitas del día">
      <motion.path
        d="M20 92 C 80 92, 90 40, 150 40 S 210 76, 262 76"
        style={{ fill: "none", stroke: C.line, strokeWidth: 3, strokeLinecap: "round" }}
        strokeDasharray="6 8"
        {...loop(reduce, { strokeDashoffset: [0, -28] }, { duration: 2.4, ease: "linear" })}
      />
      {stops.map(([cx, cy], i) => (
        <g key={cx}>
          <motion.circle
            cx={cx}
            cy={cy}
            r="12"
            style={{ fill: i === 2 ? C.ok : C.accent, opacity: 0.18, ...center() }}
            {...loop(reduce, { scale: [0.7, 1.3, 0.7], opacity: [0.25, 0.04, 0.25] }, { duration: 2.2, delay: i * 0.5 })}
          />
          <circle cx={cx} cy={cy} r="5" {...paint(i === 2 ? C.ok : C.accent)} />
        </g>
      ))}
      {/* laboratorio */}
      <g transform="translate(268 34)">
        <rect x="0" y="14" width="44" height="30" rx="4" {...paint(C.surface, C.ink, 2)} />
        <path d="M-2 16 L22 1 L46 16" {...paint("none", C.ink, 2)} strokeLinejoin="round" />
        <rect x="17" y="28" width="10" height="16" rx="1" {...paint(C.soft, C.ink, 1.5)} />
        <rect x="5" y="22" width="8" height="7" rx="1" {...paint(C.soft)} />
        <rect x="31" y="22" width="8" height="7" rx="1" {...paint(C.soft)} />
      </g>
      {/* camioneta */}
      <motion.g
        initial={reduce ? false : { x: 2, y: 70 }}
        animate={reduce ? { x: 133, y: 18 } : { x: [2, 133, 226, 226], y: [70, 18, 54, 54] }}
        transition={reduce ? { duration: 0 } : { duration: 6, times: [0, 0.4, 0.85, 1], repeat: Infinity, ease: "easeInOut" }}
      >
        <rect x="0" y="0" width="34" height="16" rx="4" {...paint(C.accent)} />
        <rect x="22" y="3" width="9" height="6" rx="1.5" {...paint(C.surface)} />
        <circle cx="8" cy="17" r="3.5" {...paint(C.ink)} />
        <circle cx="27" cy="17" r="3.5" {...paint(C.ink)} />
      </motion.g>
    </svg>
  );
};

/** Día despejado: portapapeles con check que se dibuja. */
export const ClearDayIllustration = ({ className = "h-28 w-28" }) => {
  const reduce = useReducedMotion();
  return (
    <svg viewBox="0 0 120 120" className={className} role="img" aria-label="Sin pendientes">
      <motion.circle cx="60" cy="62" r="46" style={{ fill: C.okSoft, ...center() }} {...loop(reduce, { scale: [1, 1.05, 1] }, { duration: 3 })} />
      <rect x="34" y="26" width="52" height="66" rx="8" {...paint(C.surface, C.ink, 2.5)} />
      <rect x="47" y="20" width="26" height="12" rx="4" {...paint(C.ink)} />
      <line x1="44" y1="48" x2="76" y2="48" {...paint("none", C.line, 3)} strokeLinecap="round" />
      <line x1="44" y1="58" x2="68" y2="58" {...paint("none", C.line, 3)} strokeLinecap="round" />
      <motion.path
        d="M46 74 L56 83 L76 64"
        style={{ fill: "none", stroke: C.ok, strokeWidth: 5, strokeLinecap: "round", strokeLinejoin: "round" }}
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.9, delay: 0.3, ease: "easeOut" }}
      />
    </svg>
  );
};

/** Coordinación: tablero de calendario con pines que caen en su día. */
export const CoordinationIllustration = ({ className = "h-28 w-40" }) => {
  const reduce = useReducedMotion();
  const pins = [[39, 51, C.accent], [95, 69, C.warn], [67, 87, C.ok]];
  return (
    <svg viewBox="0 0 144 110" className={className} role="img" aria-label="Coordinación del equipo">
      <rect x="10" y="20" width="124" height="82" rx="10" {...paint(C.surface, C.ink, 2.5)} />
      <path d="M10 30 a10 10 0 0 1 10 -10 h104 a10 10 0 0 1 10 10 v8 h-124 z" {...paint(C.ink)} />
      <rect x="34" y="12" width="5" height="14" rx="2.5" {...paint(C.ink)} />
      <rect x="105" y="12" width="5" height="14" rx="2.5" {...paint(C.ink)} />
      {[0, 1, 2].map((row) =>
        [0, 1, 2, 3].map((col) => <rect key={`${row}-${col}`} x={22 + col * 28} y={46 + row * 18} width="20" height="10" rx="3" {...paint(C.line)} />),
      )}
      {pins.map(([x, y, color], i) => (
        <motion.g
          key={x}
          initial={reduce ? false : { y: -40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.25 + i * 0.25, type: "spring", stiffness: 260, damping: 14 }}
        >
          <circle cx={x} cy={y} r="7" {...paint(color)} />
          <circle cx={x} cy={y} r="2.5" {...paint(C.surface)} />
        </motion.g>
      ))}
    </svg>
  );
};

/** Solicitudes entrantes: hojas que llegan desde Comercial y caen en la bandeja de Servicio. */
export const IncomingRequestsIllustration = ({ className = "h-28 w-40" }) => {
  const reduce = useReducedMotion();
  const sheets = [
    { x: 34, color: C.accent, delay: 0 },
    { x: 62, color: C.warn, delay: 0.9 },
    { x: 90, color: C.ok, delay: 1.8 },
  ];
  return (
    <svg viewBox="0 0 150 110" className={className} role="img" aria-label="Solicitudes que llegan desde Comercial">
      {sheets.map(({ x, color, delay }) => (
        <motion.g
          key={x}
          initial={reduce ? false : { y: -34, opacity: 0 }}
          animate={reduce ? { y: 0, opacity: 1 } : { y: [-34, 18, 18], opacity: [0, 1, 0] }}
          transition={reduce ? { duration: 0 } : { duration: 2.7, delay, times: [0, 0.55, 1], repeat: Infinity, repeatDelay: 0.3, ease: "easeIn" }}
        >
          <rect x={x} y="20" width="26" height="32" rx="3" {...paint(C.surface, C.ink, 2)} />
          <rect x={x + 5} y="27" width="16" height="3" rx="1.5" {...paint(color)} />
          <rect x={x + 5} y="34" width="12" height="2.5" rx="1.25" {...paint(C.line)} />
          <rect x={x + 5} y="40" width="14" height="2.5" rx="1.25" {...paint(C.line)} />
        </motion.g>
      ))}
      {/* bandeja */}
      <path d="M18 70 L36 70 L44 82 L106 82 L114 70 L132 70 L132 100 L18 100 Z" {...paint(C.surface, C.ink, 2.5)} strokeLinejoin="round" />
      <path d="M18 70 L36 70 L44 82 L106 82 L114 70 L132 70" {...paint(C.soft, "none")} />
      <motion.circle
        cx="124"
        cy="64"
        r="9"
        style={{ fill: C.warn, ...center() }}
        {...loop(reduce, { scale: [1, 1.18, 1] }, { duration: 1.6 })}
      />
      <text x="124" y="68" textAnchor="middle" style={{ fill: "#fff", fontSize: 10, fontWeight: 700 }}>!</text>
    </svg>
  );
};

/** Formularios de campo: portapapeles con un lápiz que va escribiendo renglones. */
export const FieldFormsIllustration = ({ className = "h-28 w-36" }) => {
  const reduce = useReducedMotion();
  const lines = [44, 56, 68];
  return (
    <svg viewBox="0 0 140 110" className={className} role="img" aria-label="Formularios de campo">
      <rect x="28" y="16" width="62" height="84" rx="8" {...paint(C.surface, C.ink, 2.5)} />
      <rect x="44" y="10" width="30" height="13" rx="4" {...paint(C.ink)} />
      <rect x="38" y="30" width="20" height="5" rx="2.5" {...paint(C.accent)} />
      {lines.map((y, i) => (
        <motion.line
          key={y}
          x1="38"
          y1={y}
          x2="80"
          y2={y}
          style={{ fill: "none", stroke: C.line, strokeWidth: 3, strokeLinecap: "round" }}
          initial={reduce ? false : { pathLength: 0 }}
          animate={reduce ? { pathLength: 1 } : { pathLength: [0, 1, 1, 0] }}
          transition={reduce ? { duration: 0 } : { duration: 4.5, times: [0, 0.25, 0.85, 1], delay: i * 0.55, repeat: Infinity, ease: "easeInOut" }}
        />
      ))}
      <motion.path
        d="M44 84 L50 90 L62 78"
        style={{ fill: "none", stroke: C.ok, strokeWidth: 4, strokeLinecap: "round", strokeLinejoin: "round" }}
        initial={reduce ? false : { pathLength: 0 }}
        animate={reduce ? { pathLength: 1 } : { pathLength: [0, 0, 1, 1] }}
        transition={reduce ? { duration: 0 } : { duration: 4.5, times: [0, 0.6, 0.75, 1], repeat: Infinity }}
      />
      {/* lápiz */}
      <motion.g
        initial={reduce ? false : { x: 0, y: 0 }}
        animate={reduce ? { x: 0, y: 0 } : { x: [0, 30, 0, 30, 0, 30, 0], y: [0, 0, 12, 12, 24, 24, 0] }}
        transition={reduce ? { duration: 0 } : { duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
      >
        <g transform="translate(86 26) rotate(35)">
          <rect x="0" y="0" width="8" height="34" rx="2" {...paint(C.warn, C.ink, 1.5)} />
          <path d="M0 34 L4 42 L8 34 Z" {...paint(C.surface, C.ink, 1.5)} strokeLinejoin="round" />
        </g>
      </motion.g>
    </svg>
  );
};

/** Capacitación: pizarra de presentación con un puntero que recorre la gráfica. */
export const TrainingIllustration = ({ className = "h-28 w-40" }) => {
  const reduce = useReducedMotion();
  return (
    <svg viewBox="0 0 150 110" className={className} role="img" aria-label="Capacitación del equipo">
      <rect x="22" y="12" width="106" height="66" rx="6" {...paint(C.surface, C.ink, 2.5)} />
      <line x1="75" y1="78" x2="62" y2="102" {...paint("none", C.ink, 2.5)} strokeLinecap="round" />
      <line x1="75" y1="78" x2="88" y2="102" {...paint("none", C.ink, 2.5)} strokeLinecap="round" />
      {[[36, 52, 14, C.soft], [56, 42, 24, C.accent], [76, 34, 32, C.ok], [96, 46, 20, C.soft]].map(([x, y, h, color], i) => (
        <motion.rect
          key={x}
          x={x}
          y={y}
          width="12"
          height={h}
          rx="2"
          style={{ fill: color, transformBox: "fill-box", transformOrigin: "bottom" }}
          initial={reduce ? false : { scaleY: 0 }}
          animate={{ scaleY: 1 }}
          transition={{ delay: 0.2 + i * 0.15, type: "spring", stiffness: 200, damping: 14 }}
        />
      ))}
      {/* puntero */}
      <motion.g
        initial={reduce ? false : { x: 0 }}
        animate={reduce ? { x: 0 } : { x: [0, 20, 40, 60, 0] }}
        transition={reduce ? { duration: 0 } : { duration: 5, repeat: Infinity, ease: "easeInOut" }}
      >
        <circle cx="42" cy="28" r="5" style={{ fill: C.warn, opacity: 0.85 }} />
      </motion.g>
    </svg>
  );
};

/** Equipos: analizador de laboratorio con su luz de estado y un barrido de lectura. */
export const EquipmentIllustration = ({ className = "h-28 w-40" }) => {
  const reduce = useReducedMotion();
  return (
    <svg viewBox="0 0 150 110" className={className} role="img" aria-label="Equipos de servicio">
      <rect x="20" y="28" width="110" height="64" rx="8" {...paint(C.surface, C.ink, 2.5)} />
      <rect x="20" y="28" width="110" height="16" rx="8" {...paint(C.ink)} />
      <rect x="32" y="54" width="46" height="28" rx="4" {...paint(C.soft, C.ink, 1.5)} />
      <motion.line
        x1="34"
        x2="76"
        y1="57"
        y2="57"
        style={{ fill: "none", stroke: C.accent, strokeWidth: 2.5, strokeLinecap: "round" }}
        initial={reduce ? false : { y: 0 }}
        animate={reduce ? { y: 0 } : { y: [0, 22, 0] }}
        transition={reduce ? { duration: 0 } : { duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
      />
      {[90, 104, 118].map((x, i) => (
        <rect key={x} x={x - 4} y="56" width="8" height="24" rx="2" {...paint(i === 1 ? C.okSoft : C.line)} />
      ))}
      <motion.circle
        cx="116"
        cy="36"
        r="4"
        style={{ fill: C.ok, ...center() }}
        {...loop(reduce, { opacity: [1, 0.25, 1] }, { duration: 1.6 })}
      />
      <rect x="30" y="92" width="10" height="6" rx="1.5" {...paint(C.ink)} />
      <rect x="110" y="92" width="10" height="6" rx="1.5" {...paint(C.ink)} />
    </svg>
  );
};

/** Mantenimiento: manómetro con la aguja en movimiento y una llave que aprieta la tuerca. */
export const MaintenanceIllustration = ({ className = "h-28 w-40" }) => {
  const reduce = useReducedMotion();
  return (
    <svg viewBox="0 0 150 110" className={className} role="img" aria-label="Mantenimiento de equipos">
      {/* manómetro */}
      <circle cx="56" cy="56" r="38" {...paint(C.surface, C.ink, 2.5)} />
      <path d="M28 64 A30 30 0 0 1 84 64" {...paint("none", C.line, 6)} strokeLinecap="round" />
      <path d="M66 32 A30 30 0 0 1 84 64" {...paint("none", C.okSoft, 6)} strokeLinecap="round" />
      <motion.g
        style={center()}
        initial={reduce ? false : { rotate: -60 }}
        animate={reduce ? { rotate: 20 } : { rotate: [-60, 35, 10, 30, -60] }}
        transition={reduce ? { duration: 0 } : { duration: 5, repeat: Infinity, ease: "easeInOut" }}
      >
        <line x1="56" y1="62" x2="56" y2="34" {...paint("none", C.warn, 3)} strokeLinecap="round" />
        {/* contrapeso invisible: centra la caja del grupo en el eje de la aguja */}
        <line x1="56" y1="62" x2="56" y2="90" {...paint("none", "none")} />
      </motion.g>
      <circle cx="56" cy="62" r="5" {...paint(C.ink)} />
      {/* tuerca + llave */}
      <polygon points="118,70 126,75 126,85 118,90 110,85 110,75" {...paint(C.soft, C.ink, 2)} strokeLinejoin="round" />
      <motion.g
        style={center()}
        initial={reduce ? false : { rotate: 0 }}
        animate={reduce ? { rotate: 0 } : { rotate: [0, -35, 0] }}
        transition={reduce ? { duration: 0 } : { duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
      >
        <path d="M118 80 L100 100" {...paint("none", C.accent, 7)} strokeLinecap="round" />
        <path d="M112 70 a10 10 0 1 0 12 0" {...paint("none", C.accent, 5)} strokeLinecap="round" />
        {/* círculo invisible centrado en la tuerca: la llave gira sobre ella */}
        <circle cx="118" cy="80" r="26" {...paint("none", "none")} />
      </motion.g>
    </svg>
  );
};

/** Integraciones: el SPI al centro conectado con 4 proveedores; paquetes de datos viajan por cada enlace. */
export const NetworkIllustration = ({ className = "h-28 w-40" }) => {
  const reduce = useReducedMotion();
  const hub = [75, 55];
  const nodes = [[22, 22, C.accent], [128, 22, C.ok], [22, 90, C.warn], [128, 90, C.accent]];
  return (
    <svg viewBox="0 0 150 110" className={className} role="img" aria-label="Integraciones con proveedores">
      {nodes.map(([x, y]) => (
        <line key={`l-${x}-${y}`} x1={hub[0]} y1={hub[1]} x2={x} y2={y} {...paint("none", C.line, 2.5)} strokeDasharray="4 5" />
      ))}
      {nodes.map(([x, y, color], i) => (
        <motion.circle
          key={`p-${x}-${y}`}
          cx={hub[0]}
          cy={hub[1]}
          r="3.5"
          style={{ fill: color }}
          initial={reduce ? false : { x: 0, y: 0, opacity: 0 }}
          animate={reduce ? { opacity: 0 } : { x: [0, x - hub[0]], y: [0, y - hub[1]], opacity: [0, 1, 0] }}
          transition={reduce ? { duration: 0 } : { duration: 1.8, delay: i * 0.45, repeat: Infinity, repeatDelay: 0.6, ease: "easeInOut" }}
        />
      ))}
      {nodes.map(([x, y, color]) => (
        <g key={`n-${x}-${y}`}>
          <rect x={x - 12} y={y - 10} width="24" height="20" rx="6" {...paint(C.surface, C.ink, 2)} />
          <circle cx={x} cy={y} r="4" {...paint(color)} />
        </g>
      ))}
      <motion.circle cx={hub[0]} cy={hub[1]} r="20" style={{ fill: C.soft, ...center() }} {...loop(reduce, { scale: [1, 1.12, 1] }, { duration: 2.4 })} />
      <circle cx={hub[0]} cy={hub[1]} r="14" {...paint(C.ink)} />
      <text x={hub[0]} y={hub[1] + 3.5} textAnchor="middle" style={{ fill: "#fff", fontSize: 9, fontWeight: 700 }}>SPI</text>
    </svg>
  );
};

/** Herramienta trabajando: engranaje que gira (cargas). */
export const WorkingIllustration = ({ className = "h-16 w-16" }) => {
  const reduce = useReducedMotion();
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="Cargando">
      <motion.g style={center()} {...loop(reduce, { rotate: 360 }, { duration: 6, ease: "linear" })}>
        {Array.from({ length: 8 }).map((_, i) => (
          <rect key={i} x="29" y="8" width="6" height="10" rx="2" transform={`rotate(${i * 45} 32 32)`} {...paint(C.line)} />
        ))}
        <circle cx="32" cy="32" r="15" {...paint("none", C.line, 6)} />
      </motion.g>
      <motion.circle cx="32" cy="32" r="5" style={{ fill: C.accent, ...center() }} {...loop(reduce, { scale: [1, 1.3, 1] }, { duration: 1.4 })} />
    </svg>
  );
};
