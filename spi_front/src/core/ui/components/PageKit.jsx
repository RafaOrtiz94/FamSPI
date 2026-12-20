import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { FiArrowRight } from "react-icons/fi";
import IconIllustration from "./IconIllustration";

/*
 * Piezas visuales comunes de pagina (Talento Humano, Comercial...): cabecera ilustrada,
 * pestanas animadas, estado vacio y tarjeta de seccion. Paleta clara sky/blanco/indigo.
 */

export const fadeUp = (reduce, i = 0) => ({
  initial: reduce ? false : { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.32, delay: reduce ? 0 : i * 0.05 },
});

export function PageHero({ eyebrow, title, subtitle, icon, accents = [], actions, chips = [] }) {
  const reduce = useReducedMotion();
  return (
    <motion.section
      {...fadeUp(reduce)}
      className="relative overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 px-4 py-4 text-slate-800 sm:rounded-3xl sm:px-7 sm:py-5"
    >
      <div className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-sky-200/50 blur-3xl" aria-hidden="true" />
      <div className="pointer-events-none absolute -bottom-20 left-1/3 h-44 w-44 rounded-full bg-indigo-100/60 blur-3xl" aria-hidden="true" />
      <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        {icon && <IconIllustration icon={icon} accents={accents} tone="sky" size="md" className="hidden sm:block" />}
        <div className="min-w-0 flex-1">
          {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">{eyebrow}</p>}
          <h1 className="mt-1 text-xl font-semibold leading-tight text-slate-900 sm:text-2xl">{title}</h1>
          {subtitle && <p className="mt-1 max-w-2xl text-sm text-slate-600 line-clamp-3 sm:line-clamp-none">{subtitle}</p>}
          {chips.filter(Boolean).length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              {chips.filter(Boolean).map((chip) => (
                <span key={chip.label} className="inline-flex items-center gap-1 rounded-full border border-sky-100 bg-white px-2.5 py-1 text-slate-700 sm:px-3">
                  {chip.icon && <chip.icon size={12} aria-hidden="true" />} {chip.label}
                </span>
              ))}
            </div>
          )}
        </div>
        {actions && (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end [&>*]:w-full sm:[&>*]:w-auto [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1">
            {actions}
          </div>
        )}
      </div>
    </motion.section>
  );
}

// Boton para usar dentro de PageHero.actions
export function HeroButton({ icon: Icon, children, primary = false, ...props }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition active:scale-[0.97] disabled:opacity-60 sm:min-h-[36px] sm:px-4 ${
        primary ? "bg-blue-600 text-white hover:bg-blue-700" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
      }`}
    >
      {Icon && <Icon size={14} />} {children}
    </button>
  );
}

// tabs: [{ key, label, icon?, count?: number, badge?: string, disabled?: bool, title?: string }]
export function AnimatedTabs({ tabs, active, onChange, layoutId = "th-tabs", size = "md" }) {
  const pad = size === "lg" ? "px-4 py-3" : "px-3 py-2.5 sm:px-4 sm:py-2";
  return (
    <nav className="flex gap-1 overflow-x-auto rounded-2xl bg-slate-100 p-1" role="tablist">
      {tabs.map((t) => {
        const isActive = t.key === active;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={t.disabled}
            title={t.title}
            onClick={() => onChange(t.key)}
            className={`relative flex min-w-fit flex-1 items-center justify-center gap-2 rounded-xl ${pad} text-sm font-semibold text-slate-600 transition hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40`}
          >
            {isActive && (
              <motion.span layoutId={layoutId} className="absolute inset-0 rounded-xl bg-white shadow-sm" transition={{ type: "spring", stiffness: 400, damping: 32 }} />
            )}
            <span className={`relative flex items-center gap-2 whitespace-nowrap ${isActive ? "text-blue-700" : ""}`}>
              {t.icon && <t.icon size={15} />}
              {t.label}
              {typeof t.count === "number" && (
                <span className={`rounded-full px-1.5 text-[11px] ${t.count ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-500"}`}>{t.count}</span>
              )}
              {t.badge != null && (
                <span className={`rounded-full px-2 py-0.5 text-[11px] ${isActive ? "bg-blue-50 text-blue-700" : "bg-slate-200 text-slate-500"}`}>{t.badge}</span>
              )}
              {t.disabled && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] text-slate-600">Bloqueado</span>}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

// Tile de indicador que además filtra la lista (estado activo resaltado). Antes vivía en
// PurchasesWorkspace; se usa también en Correos de Gmail.
export function KpiTile({ icon: Icon, tone = "bg-sky-50 text-sky-600", label, value, hint, active = false, onClick, index = 0 }) {
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      {...fadeUp(reduce, index)}
      onClick={onClick}
      aria-pressed={active}
      className={`flex flex-col items-start gap-2 rounded-2xl border bg-white px-3 py-3 text-left transition hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] sm:flex-row sm:items-center sm:gap-3 sm:px-4 ${
        active ? "border-blue-300 ring-2 ring-blue-100" : "border-slate-200"
      }`}
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:h-11 sm:w-11 ${tone}`}>
        <Icon size={19} aria-hidden="true" />
      </span>
      <span className="min-w-0 max-w-full">
        <span className="block break-words text-xl font-semibold tabular-nums leading-tight text-slate-900 sm:text-2xl">{value}</span>
        <span className="block text-sm font-medium text-slate-700 sm:truncate sm:text-xs sm:text-slate-600">{label}</span>
        {hint && <span className="block text-xs text-slate-600 sm:truncate">{hint}</span>}
      </span>
    </motion.button>
  );
}

export function EmptyIllustrated({ icon, accents = [], tone = "slate", title, description, action }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <IconIllustration icon={icon} accents={accents} tone={tone} size="sm" />
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {description && <p className="max-w-sm text-xs text-slate-500">{description}</p>}
      {action}
    </div>
  );
}

export function SectionCard({ icon: Icon, tone = "bg-sky-50 text-sky-600", title, subtitle, actions, children, className = "", index = 0 }) {
  const reduce = useReducedMotion();
  return (
    <motion.section {...fadeUp(reduce, index)} className={`rounded-3xl border border-slate-200 bg-white ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 px-4 py-3 sm:px-5 sm:py-4">
          <div className="flex min-w-0 flex-1 basis-[14rem] items-center gap-3">
            {Icon && <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon size={18} aria-hidden="true" /></span>}
            <div className="min-w-0 flex-1">
              {title && <h2 className="text-base font-semibold leading-snug text-slate-900">{title}</h2>}
              {subtitle && <p className="text-xs text-slate-600">{subtitle}</p>}
            </div>
          </div>
          {actions}
        </header>
      )}
      {children}
    </motion.section>
  );
}

// Tile de indicador del inicio de rol (clicable si recibe onClick).
export function StatTile({ icon: Icon, label, value, hint, tone = "bg-sky-50 text-sky-600", onClick, index = 0, loading }) {
  const reduce = useReducedMotion();
  const Tag = onClick ? motion.button : motion.div;
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      {...fadeUp(reduce, index)}
      whileHover={onClick && !reduce ? { y: -2 } : undefined}
      className={`flex flex-col items-start gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-left sm:flex-row sm:items-center sm:gap-3 sm:p-4 ${onClick ? "cursor-pointer transition-shadow hover:shadow-md hover:shadow-sky-100" : ""}`}
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:h-11 sm:w-11 ${tone}`}><Icon size={19} aria-hidden="true" /></span>
      <div className="min-w-0 max-w-full">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</p>
        {loading ? (
          <span className="mt-1 block h-6 w-12 animate-pulse rounded bg-slate-100" />
        ) : (
          <p className="break-words text-xl font-semibold leading-tight text-slate-800 sm:text-2xl">{value}</p>
        )}
        {hint && <p className="text-xs text-slate-600 sm:truncate">{hint}</p>}
      </div>
    </Tag>
  );
}

// links: [{ label, description, icon, path, tone }]
export function QuickLinks({ links, title = "Accesos rápidos" }) {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5">
      <h2 className="mb-4 text-base font-semibold text-slate-900">{title}</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {links.map((link, i) => (
          <motion.button
            key={link.path}
            type="button"
            onClick={() => navigate(link.path)}
            {...fadeUp(reduce, i)}
            whileHover={reduce ? undefined : { y: -3 }}
            whileTap={{ scale: 0.97 }}
            className="group flex items-center gap-3 rounded-2xl border border-slate-100 bg-gradient-to-br from-white to-sky-50/60 p-3 text-left transition-colors hover:border-sky-200"
          >
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${link.tone || "bg-sky-100 text-sky-700"}`}>
              <link.icon size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-slate-800">{link.label}</span>
              <span className="block truncate text-xs text-slate-600">{link.description}</span>
            </span>
            <FiArrowRight size={14} className="shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-blue-500" />
          </motion.button>
        ))}
      </div>
    </section>
  );
}
