import React from "react";
import { motion } from "framer-motion";
import { FiChevronRight, FiSearch } from "react-icons/fi";
import { TONE_STYLE, relativeDay, formatDayShort } from "./activityModel";
import { WorkingIllustration } from "./ServiceIllustrations";

export const SectionHeader = ({ eyebrow, title, action, count }) => (
  <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
    <div className="min-w-0">
      {eyebrow ? (
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: "var(--st-text-faint)" }}>{eyebrow}</p>
      ) : null}
      <h2 className="flex items-center gap-2 text-base font-semibold" style={{ color: "var(--st-text)" }}>
        {title}
        {Number.isFinite(count) ? (
          <span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: "var(--st-surface-sunken)", color: "var(--st-text-muted)" }}>
            {count}
          </span>
        ) : null}
      </h2>
    </div>
    {action}
  </div>
);

export const Panel = ({ children, className = "", style }) => (
  <section
    className={`min-w-0 rounded-[var(--st-radius-lg)] border p-4 sm:p-5 ${className}`}
    style={{ borderColor: "var(--st-border)", background: "var(--st-surface)", boxShadow: "var(--st-shadow-card)", ...style }}
  >
    {children}
  </section>
);

export const IconChip = ({ meta, size = 36 }) => {
  const tone = TONE_STYLE[meta?.tone] || TONE_STYLE.neutral;
  const Icon = meta?.Icon;
  return (
    <span className="flex shrink-0 items-center justify-center rounded-xl" style={{ width: size, height: size, background: tone.soft, color: tone.color }}>
      {Icon ? <Icon size={Math.round(size * 0.45)} /> : null}
    </span>
  );
};

/** Tarjeta de actividad (evento del cronograma o ítem de la cola). Toda la tarjeta abre el modal. */
export const ActivityCard = ({ meta, title, subtitle, date, badge, urgent = false, onOpen, index = 0, compact = false, accent = null }) => (
  <motion.button
    type="button"
    onClick={onOpen}
    initial={{ opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ delay: Math.min(index, 8) * 0.04 }}
    whileHover={{ y: -2 }}
    whileTap={{ scale: 0.985 }}
    className={`group flex w-full items-center gap-3 rounded-[var(--st-radius-md)] border text-left transition-colors ${compact ? "px-3 py-2" : "px-3.5 py-3"}`}
    style={{ borderColor: urgent ? "var(--st-danger)" : (accent?.color || "var(--st-border)"), background: "var(--st-surface)" }}
  >
    {accent ? <span className="flex shrink-0 items-center justify-center rounded-xl" style={{ width: compact ? 30 : 38, height: compact ? 30 : 38, background: accent.soft, color: accent.color }}><meta.Icon size={Math.round((compact ? 30 : 38) * 0.45)} /></span> : <IconChip meta={meta} size={compact ? 30 : 38} />}
    <span className="min-w-0 flex-1">
      <span className="line-clamp-2 block text-sm font-medium leading-snug" style={{ color: "var(--st-text)" }}>{title}</span>
      {subtitle || date ? (
        <span className="mt-0.5 block truncate text-xs" style={{ color: "var(--st-text-muted)" }}>
          {[date ? `${relativeDay(date)} · ${formatDayShort(date)}` : null, subtitle].filter(Boolean).join(" · ")}
        </span>
      ) : null}
    </span>
    {badge ? (
      <span className="hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline" style={{ background: urgent ? "var(--st-danger-soft)" : "var(--st-surface-sunken)", color: urgent ? "var(--st-danger)" : "var(--st-text-muted)" }}>
        {badge}
      </span>
    ) : null}
    <FiChevronRight className="shrink-0 transition-transform group-hover:translate-x-0.5" style={{ color: "var(--st-text-faint)" }} />
  </motion.button>
);

export const EmptyState = ({ illustration, title, text, action }) => (
  <div className="flex flex-col items-center px-4 py-8 text-center">
    {illustration}
    <p className="mt-3 text-sm font-semibold" style={{ color: "var(--st-text)" }}>{title}</p>
    {text ? <p className="mt-1 max-w-sm text-xs" style={{ color: "var(--st-text-muted)" }}>{text}</p> : null}
    {action ? <div className="mt-3">{action}</div> : null}
  </div>
);

export const LoadingState = ({ label = "Cargando…" }) => (
  <div className="st-scope flex flex-col items-center justify-center py-16" role="status">
    <WorkingIllustration />
    <p className="mt-2 text-sm" style={{ color: "var(--st-text-muted)" }}>{label}</p>
  </div>
);

/** Interruptor de disponibilidad (alimenta la coordinación diaria del jefe). */
export const AvailabilitySwitch = ({ available, onToggle, busy }) => (
  <button
    type="button"
    role="switch"
    aria-checked={available}
    disabled={busy}
    onClick={onToggle}
    className="inline-flex items-center gap-3 rounded-full border py-1.5 pl-1.5 pr-4 text-sm font-semibold transition-colors disabled:opacity-60"
    style={{
      borderColor: available ? "var(--st-success)" : "var(--st-border)",
      background: available ? "var(--st-success-soft)" : "var(--st-surface)",
      color: available ? "var(--st-success)" : "var(--st-text-muted)",
    }}
  >
    <span className="relative flex h-6 w-11 items-center rounded-full" style={{ background: available ? "var(--st-success)" : "var(--st-fog)" }}>
      <motion.span layout transition={{ type: "spring", stiffness: 500, damping: 30 }} className="absolute h-5 w-5 rounded-full bg-white shadow" style={{ left: available ? 22 : 2 }} />
    </span>
    {available ? "Disponible" : "No disponible"}
  </button>
);

/** Encabezado de página del área: eyebrow, título, descripción, acciones e ilustración a la derecha. */
export const PageHero = ({ eyebrow, title, description, actions, illustration, children }) => (
  <Panel className="overflow-hidden">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0 flex-1">
        {eyebrow ? (
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: "var(--st-accent)" }}>{eyebrow}</p>
        ) : null}
        <h1 className="mt-1 text-2xl font-semibold sm:text-3xl" style={{ color: "var(--st-text)" }}>{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-sm" style={{ color: "var(--st-text-muted)" }}>{description}</p> : null}
        {actions ? <div className="mt-4 flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {illustration ? <div className="hidden shrink-0 sm:block">{illustration}</div> : null}
    </div>
    {children ? <div className="mt-4">{children}</div> : null}
  </Panel>
);

/** Píldora de filtro con contador (selección única). */
export const FilterPill = ({ active, onClick, children, count, tone = "accent" }) => {
  const style = TONE_STYLE[tone] || TONE_STYLE.accent;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors"
      style={{ borderColor: active ? style.color : "var(--st-border)", background: active ? style.soft : "transparent", color: active ? style.color : "var(--st-text-muted)" }}
    >
      {children}
      {Number.isFinite(count) ? <span className="opacity-80">{count}</span> : null}
    </button>
  );
};

/** Buscador redondo de las páginas del área. */
export const SearchField = ({ value, onChange, placeholder }) => (
  <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-full border px-3 py-1.5 sm:max-w-sm" style={{ borderColor: "var(--st-border)" }}>
    <FiSearch size={14} style={{ color: "var(--st-text-faint)" }} />
    <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="w-full bg-transparent text-sm outline-none" style={{ color: "var(--st-text)" }} />
  </label>
);
