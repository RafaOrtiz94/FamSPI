import React, { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import "./christmas.css";

// Temporada navideña: del 25 de noviembre al 6 de enero (Reyes). Fuera de esas fechas no se pinta nada.
export const isChristmasSeason = (d = new Date()) => {
  const m = d.getMonth();
  const day = d.getDate();
  return (m === 10 && day >= 25) || m === 11 || (m === 0 && day <= 6);
};
export const greetingYear = (d = new Date()) => (d.getMonth() === 0 ? d.getFullYear() : d.getFullYear() + 1);

const SNOW_KEY = "spi_xmas_snow_off";
export function useSnowPreference() {
  const [off, setOff] = useState(() => {
    try { return localStorage.getItem(SNOW_KEY) === "1"; } catch { return false; }
  });
  const toggle = () => setOff((v) => {
    try { localStorage.setItem(SNOW_KEY, v ? "0" : "1"); } catch { /* sin almacenamiento */ }
    return !v;
  });
  return [off, toggle];
}

// Nieve en canvas: pocos copos, lentos, sin bloquear clics. Se detiene si la pestaña no está visible.
export function SnowLayer({ count = 40, color = "255,255,255", maxAlpha = 0.9, className = "" }) {
  const ref = useRef(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return undefined;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    let w = 0, h = 0, raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const flakes = Array.from({ length: count }, () => ({
      x: Math.random() * w, y: Math.random() * h, r: 0.8 + Math.random() * 2.2,
      vy: 0.25 + Math.random() * 0.6, phase: Math.random() * Math.PI * 2, a: 0.35 + Math.random() * (maxAlpha - 0.35),
    }));
    let t = 0;
    const tick = () => {
      t += 0.01;
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.vy;
        f.x += Math.sin(t + f.phase) * 0.3;
        if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
        // Copo difuminado (centro opaco, borde transparente): se lee como nieve y no como una mota.
        const R = f.r * 2.4;
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, R);
        g.addColorStop(0, `rgba(${color},${f.a})`);
        g.addColorStop(0.45, `rgba(${color},${f.a * 0.55})`);
        g.addColorStop(1, `rgba(${color},0)`);
        ctx.beginPath();
        ctx.arc(f.x, f.y, R, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    };
    const onVis = () => { cancelAnimationFrame(raf); if (!document.hidden) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVis);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", resize); document.removeEventListener("visibilitychange", onVis); };
  }, [count, color, maxAlpha, reduce]);
  if (reduce) return null;
  return <canvas ref={ref} aria-hidden="true" className={`pointer-events-none ${className}`} />;
}

const BULBS = ["#d4af37", "#b91c1c", "#d4af37", "#15803d", "#d4af37", "#b91c1c", "#d4af37", "#15803d"];

// Guirnalda de luces: cable dorado ondulado con focos que titilan suave.
export function LightsGarland({ className = "", bulbs = 16 }) {
  const pts = Array.from({ length: bulbs }, (_, i) => {
    const x = ((i + 0.5) / bulbs) * 1000;
    const y = 10 + Math.sin(((i + 0.5) / bulbs) * Math.PI * (bulbs / 2)) * 7 + 7;
    return { x, y, color: BULBS[i % BULBS.length], delay: (i % 5) * 0.45 };
  });
  const wave = Array.from({ length: 101 }, (_, i) => {
    const x = i * 10;
    const y = 10 + Math.sin((x / 1000) * Math.PI * (bulbs / 2)) * 7;
    return `${i ? "L" : "M"}${x},${y.toFixed(1)}`;
  }).join(" ");
  return (
    <svg viewBox="0 0 1000 34" preserveAspectRatio="none" className={`xmas-garland ${className}`} aria-hidden="true">
      <path d={wave} fill="none" stroke="#b8975a" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
      {pts.map((p) => (
        <g key={p.x} transform={`translate(${p.x},${p.y})`}>
          <rect x="-1.6" y="-3" width="3.2" height="3.4" rx="0.6" fill="#a8894f" />
          <ellipse className="xmas-bulb" style={{ animationDelay: `${p.delay}s`, "--glow": p.color }} cx="0" cy="5" rx="3.2" ry="5" fill={p.color} />
        </g>
      ))}
    </svg>
  );
}

// Rama de pino con dos esferas, para esquinas de tarjetas.
export function PineSprig({ className = "", flip = false }) {
  return (
    <svg viewBox="0 0 120 80" className={className} style={flip ? { transform: "scaleX(-1)" } : undefined} aria-hidden="true">
      <path d="M4 10 C40 14 70 26 112 58" stroke="#5b4636" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      {Array.from({ length: 13 }).map((_, i) => {
        const t = i / 12;
        const x = 6 + t * 102, y = 10 + t * t * 46 + t * 4;
        return (
          <g key={i} stroke={i % 2 ? "#1f6f50" : "#2f8a63"} strokeWidth="1.6" strokeLinecap="round">
            <path d={`M${x},${y} l${7 - t * 2},-${9 - t * 2}`} />
            <path d={`M${x},${y} l-${2 + t},-${10 - t * 3}`} />
            <path d={`M${x},${y} l${8 - t * 2},${4 + t * 2}`} />
          </g>
        );
      })}
      <line x1="64" y1="32" x2="64" y2="48" stroke="#b8975a" strokeWidth="1" />
      <circle cx="64" cy="54" r="7" fill="url(#xmasGold)" />
      <line x1="92" y1="46" x2="92" y2="58" stroke="#b8975a" strokeWidth="1" />
      <circle cx="92" cy="63" r="5.5" fill="url(#xmasRed)" />
      <defs>
        <radialGradient id="xmasGold" cx="35%" cy="35%"><stop offset="0" stopColor="#fff4c2" /><stop offset=".45" stopColor="#d4af37" /><stop offset="1" stopColor="#8a6d1f" /></radialGradient>
        <radialGradient id="xmasRed" cx="35%" cy="35%"><stop offset="0" stopColor="#fca5a5" /><stop offset=".5" stopColor="#b91c1c" /><stop offset="1" stopColor="#6b1111" /></radialGradient>
      </defs>
    </svg>
  );
}

// Franja superior del sistema: guirnalda + saludo + control de nieve.
export function ChristmasBand({ snowOff, onToggleSnow }) {
  return (
    <div className="relative z-[1] border-b border-amber-100 bg-gradient-to-r from-amber-50/80 via-white to-emerald-50/70">
      <LightsGarland className="absolute inset-x-0 top-0 h-6 w-full" bulbs={22} />
      <div className="relative flex items-center justify-between gap-3 px-4 pb-1.5 pt-6 sm:px-6 lg:px-8">
        <p className="xmas-script truncate text-xl text-amber-800">
          Felices fiestas <span className="hidden font-sans text-xs text-slate-600 sm:inline">· FamProject te desea una feliz Navidad y un próspero {greetingYear()}</span>
        </p>
        <button
          type="button"
          onClick={onToggleSnow}
          className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100/70 max-sm:min-h-[40px]"
        >
          {snowOff ? "Activar nieve" : "Pausar nieve"}
        </button>
      </div>
    </div>
  );
}
