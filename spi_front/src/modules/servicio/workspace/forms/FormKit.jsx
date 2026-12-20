import React from "react";
import { motion } from "framer-motion";
import { TONE_STYLE } from "../activityModel";
import { SuccessIllustration } from "./StepperFrame";

/** Campo con etiqueta: el control va como hijo (input, select, textarea). */
export const Field = ({ label, hint, required = false, span = false, children }) => (
  <label className={`block min-w-0 ${span ? "md:col-span-2" : ""}`}>
    <span className="mb-1 block text-xs font-semibold" style={{ color: "var(--st-text-muted)" }}>
      {label}
      {required ? <span style={{ color: "var(--st-danger)" }}> *</span> : null}
    </span>
    <span className="st-field block">{children}</span>
    {hint ? <span className="mt-1 block text-[11px]" style={{ color: "var(--st-text-faint)" }}>{hint}</span> : null}
  </label>
);

/** Bloque de formulario con icono, título y acción opcional. */
export const FormSection = ({ icon: Icon, title, description, action, tone = "accent", children, className = "" }) => {
  const t = TONE_STYLE[tone] || TONE_STYLE.accent;
  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`min-w-0 rounded-[var(--st-radius-lg)] border p-4 sm:p-5 ${className}`}
      style={{ borderColor: "var(--st-border)", background: "var(--st-surface)", boxShadow: "var(--st-shadow-card)" }}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {Icon ? (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: t.soft, color: t.color }}>
              <Icon size={18} />
            </span>
          ) : null}
          <div className="min-w-0">
            <h3 className="text-base font-semibold" style={{ color: "var(--st-text)" }}>{title}</h3>
            {description ? <p className="mt-0.5 text-sm" style={{ color: "var(--st-text-muted)" }}>{description}</p> : null}
          </div>
        </div>
        {action}
      </div>
      {children}
    </motion.section>
  );
};

/** Indicador pequeño: icono + etiqueta + valor. */
export const StatChip = ({ icon: Icon, label, value, tone = "neutral" }) => {
  const t = TONE_STYLE[tone] || TONE_STYLE.neutral;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: t.soft, color: t.color }}>
      {Icon ? <Icon size={12} /> : null}
      {label ? <span className="font-medium opacity-80">{label}</span> : null}
      {value}
    </span>
  );
};

/** Selector segmentado con icono (conforme / no conforme, etc.). */
export const Segmented = ({ value, onChange, options }) => (
  <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
    {options.map((opt) => {
      const active = opt.value === value;
      const t = TONE_STYLE[opt.tone] || TONE_STYLE.accent;
      return (
        <button
          key={String(opt.value)}
          type="button"
          onClick={() => onChange(opt.value)}
          aria-pressed={active}
          className="flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors"
          style={{ borderColor: active ? t.color : "var(--st-border)", background: active ? t.soft : "var(--st-surface)", color: active ? t.color : "var(--st-text-muted)" }}
        >
          {opt.Icon ? <opt.Icon size={16} /> : null}
          {opt.label}
        </button>
      );
    })}
  </div>
);

/** Aviso de éxito tras generar un documento. */
export const ResultBanner = ({ title, detail, link, linkLabel = "Abrir documento" }) => (
  <motion.div
    initial={{ opacity: 0, scale: 0.97 }}
    animate={{ opacity: 1, scale: 1 }}
    className="flex items-center gap-3 rounded-[var(--st-radius-lg)] border p-3"
    style={{ borderColor: "var(--st-success)", background: "var(--st-success-soft)" }}
  >
    <SuccessIllustration className="h-12 w-12 shrink-0" />
    <div className="min-w-0 flex-1">
      <p className="text-sm font-semibold" style={{ color: "var(--st-success)" }}>{title}</p>
      {detail ? <p className="text-xs" style={{ color: "var(--st-text-muted)" }}>{detail}</p> : null}
    </div>
    {link ? (
      <a href={link} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-semibold underline" style={{ color: "var(--st-success)" }}>{linkLabel}</a>
    ) : null}
  </motion.div>
);

export const driveLink = (fileId) => (fileId ? `https://drive.google.com/file/d/${fileId}/view` : null);

export const formatDateTime = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" });
};
