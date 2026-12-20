import React from "react";
import { motion } from "framer-motion";

// Ilustraciones de linea del Control de Consumibles: mismo trazo, misma paleta (tokens de tailwind.config).
// Fondo suave azul + trazo pizarra + un acento action-blue. Decorativas: aria-hidden.
const INK = "#94A3B8";
const BLUE = "#2563EB";
const SKY = "#0EA5E9";
const TINT = "#EFF6FF";
const GREEN = "#16A34A";

const Frame = ({ children }) => (
  <svg viewBox="0 0 128 104" width="128" height="104" fill="none" aria-hidden="true" focusable="false">
    <ellipse cx="64" cy="54" rx="52" ry="44" fill={TINT} />
    <ellipse cx="64" cy="94" rx="34" ry="4" fill="#E2E8F0" />
    {children}
  </svg>
);

const ART = {
  // Bandeja vacia: caja abierta.
  inbox: (
    <Frame>
      <path d="M34 56h60v26a4 4 0 0 1-4 4H38a4 4 0 0 1-4-4V56Z" fill="#fff" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M34 56l10-18h40l10 18" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M34 56h18l4 8h16l4-8h18" stroke={BLUE} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M58 22v12M50 27l8 7 8-7" stroke={SKY} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Frame>
  ),
  // Elegir un expediente: tarjetas apiladas y cursor.
  select: (
    <Frame>
      <rect x="30" y="30" width="54" height="40" rx="6" fill="#fff" stroke={INK} strokeWidth="2.5" />
      <rect x="42" y="40" width="54" height="40" rx="6" fill="#fff" stroke={BLUE} strokeWidth="2.5" />
      <path d="M50 52h28M50 60h38M50 68h20" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M86 70l4 16 4-6 7 6 3-3-7-6 6-4-17-3Z" fill={BLUE} stroke={BLUE} strokeWidth="1.5" strokeLinejoin="round" />
    </Frame>
  ),
  // Pedidos: calendario con un mas.
  orders: (
    <Frame>
      <rect x="36" y="30" width="56" height="52" rx="7" fill="#fff" stroke={INK} strokeWidth="2.5" />
      <path d="M36 44h56" stroke={INK} strokeWidth="2.5" />
      <path d="M48 24v12M80 24v12" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="64" cy="63" r="11" fill={TINT} stroke={BLUE} strokeWidth="2.5" />
      <path d="M64 57v12M58 63h12" stroke={BLUE} strokeWidth="2.5" strokeLinecap="round" />
    </Frame>
  ),
  // Despachos: camion.
  dispatch: (
    <Frame>
      <rect x="24" y="40" width="48" height="32" rx="4" fill="#fff" stroke={INK} strokeWidth="2.5" />
      <path d="M72 50h16l10 12v10H72V50Z" fill="#fff" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx="40" cy="76" r="7" fill="#fff" stroke={BLUE} strokeWidth="2.5" />
      <circle cx="86" cy="76" r="7" fill="#fff" stroke={BLUE} strokeWidth="2.5" />
      <path d="M36 52h24M36 60h16" stroke={SKY} strokeWidth="2.5" strokeLinecap="round" />
    </Frame>
  ),
  // Trazabilidad: lupa sobre codigo de barras.
  search: (
    <Frame>
      <rect x="28" y="34" width="52" height="38" rx="5" fill="#fff" stroke={INK} strokeWidth="2.5" />
      <path d="M38 44v18M43 44v18M50 44v18M54 44v18M61 44v18M67 44v18" stroke={INK} strokeWidth="2" />
      <circle cx="80" cy="60" r="14" fill="#ffffffcc" stroke={BLUE} strokeWidth="3" />
      <path d="M90 70l10 10" stroke={BLUE} strokeWidth="4" strokeLinecap="round" />
    </Frame>
  ),
  // Bandeja de trabajo al dia: check con destellos.
  done: (
    <Frame>
      <circle cx="64" cy="56" r="24" fill="#fff" stroke={GREEN} strokeWidth="2.5" />
      <path d="M53 56l8 8 14-15" stroke={GREEN} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M30 32v8M26 36h8M98 26v6M95 29h6M100 70v6M97 73h6" stroke={SKY} strokeWidth="2.2" strokeLinecap="round" />
    </Frame>
  ),
};

/**
 * Estado vacio con ilustracion. compact = dentro de una tarjeta (sin borde propio).
 * Variantes: inbox, select, orders, dispatch, search, done.
 */
export const ConsumableEmptyState = ({ variant = "inbox", title, hint, action = null, compact = false }) => (
  <motion.div
    initial={{ opacity: 0, y: 6 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.25, ease: "easeOut" }}
    className={`flex flex-col items-center justify-center text-center ${compact ? "px-4 py-6" : "rounded-2xl border border-dashed border-soft-border bg-white px-6 py-10"}`}
  >
    <div className={compact ? "scale-75" : ""}>{ART[variant] || ART.inbox}</div>
    {title && <p className="mt-3 text-sm font-semibold text-ink-slate">{title}</p>}
    {hint && <p className="mt-1 max-w-xs text-xs leading-relaxed text-warm-ash">{hint}</p>}
    {action && <div className="mt-4">{action}</div>}
  </motion.div>
);

export default ConsumableEmptyState;
